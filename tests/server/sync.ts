import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import type { Backend } from "@replix/server";
import { createDatabase } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import { createSyncClient, httpTransport } from "@replix/sync";
import { shop } from "../../docs/api/server-example.js";

export function demoSession(backend: Backend) {
  const token = crypto.randomUUID();
  const tenant = crypto.randomUUID();
  const subject = "clerk";
  const handle = shop(backend, async (bearer) =>
    bearer === token
      ? {
          tenant,
          subject,
          grants: {
            customers: ["read", "insert", "update", "delete"],
            products: ["read", "insert", "update", "delete"],
          },
        }
      : null,
  );
  return { token, tenant, subject, handle };
}

export function syncContract(label: string, connect: () => Promise<Backend>) {
  it("sync demo recovers a lost acknowledgement and interrupted download", async () => {
    const backend = await connect();
    const { token, tenant, subject, handle } = demoSession(backend);
    const uploads: string[] = [];
    let lost = false;
    let interrupt = false;
    const options = {
      baseUrl: "https://demo.invalid",
      tenant,
      subject,
      token: () => token,
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        const response = await handle(request);
        // Drop only completed, successful responses. The service has already committed.
        if (response.ok && request.url.endsWith("/commit")) {
          uploads.push(String(init?.body));
          if (!lost) {
            lost = true;
            throw Error("Dropped receipt");
          }
        }
        if (
          interrupt &&
          request.url.endsWith("/changes") &&
          JSON.parse(String(init?.body)).after !== null
        ) {
          interrupt = false;
          throw Error("Interrupted download");
        }
        return response;
      },
    };
    const transport = httpTransport(options);
    const open = async (name = crypto.randomUUID()) => {
      const db = await createDatabase({
        name,
        storage: indexedDBStorage(),
        schema: {
          customers: { fields: { name: "nonempty" } },
          products: { fields: { stock: "uint" } },
        },
      });
      return {
        db,
        name,
        customers: db.collection("customers"),
        products: db.collection("products"),
        client: createSyncClient({ database: db, transport, pageSize: 1 }),
      };
    };
    let a = await open();
    let b = await open();
    try {
      const first = await a.db.transaction(
        ["customers", "products"],
        async (tx) => {
          await tx.collection("customers").insert({ id: "a", name: "Asha" });
          await tx.collection("products").insert({ id: "pen", stock: 4 });
          return tx.groupId;
        },
      );
      await a.db.transaction(
        ["customers"],
        async (tx) => {
          await tx.collection("customers").insert({ id: "b", name: "Mira" });
        },
        { dependsOn: [first] },
      );
      await a.products.update("pen", { stock: 3 });
      await expect(a.client.sync()).rejects.toMatchObject({ code: "NETWORK" });
      expect((await a.client.status()).prepared).toBe(first);
      expect(
        await backend.events(tenant, ["customers", "products"], null, 10),
      ).toHaveLength(1);
      a.db.close();
      a = await open(a.name);
      expect(await a.client.sync()).toMatchObject({ sent: 3, received: 3 });
      expect(uploads[0]).toBe(uploads[1]);
      const events = await backend.events(
        tenant,
        ["customers", "products"],
        null,
        10,
      );
      expect(events).toHaveLength(3);
      expect(events[0]?.changes).toHaveLength(2);

      interrupt = true;
      await expect(b.client.pull()).rejects.toMatchObject({ code: "NETWORK" });
      expect((await b.client.status()).checkpoint).toBe(events[0]?.cursor);
      expect(await b.customers.count()).toBe(1);
      expect((await b.products.get("pen"))?.stock).toBe(4);
      b.db.close();
      b = await open(b.name);
      expect(await b.client.pull()).toEqual({
        received: 2,
        checkpoint: events[2]?.cursor,
      });
      expect((await b.products.get("pen"))?.stock).toBe(3);
      await b.customers.update("a", { name: "Diya" });
      await b.customers.delete("b");
      expect((await b.client.sync()).sent).toBe(2);
      expect((await a.client.sync()).received).toBe(2);
      expect(await a.customers.findAll()).toEqual([{ id: "a", name: "Diya" }]);
      expect(await a.customers.findAll()).toEqual(await b.customers.findAll());
      expect(await a.products.findAll()).toEqual(await b.products.findAll());
      expect(await a.client.status()).toEqual(await b.client.status());
      expect((await b.client.status()).pending).toEqual([]);
      console.info(
        label,
        "sync demo • replay produced one effect • resumed 2 pages • both clients agree on 1 customer, stock 3, 0 pending",
      );

      const wrong = httpTransport({ ...options, subject: "other" });
      await expect(
        wrong.changes({ protocol: 1, after: null, limit: 1 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await a.customers.update("a", { name: "Local" });
      await b.customers.update("a", { name: "Remote" });
      await b.client.sync();
      await expect(a.client.push()).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(a.client.pull()).rejects.toMatchObject({
        code: "SYNC_PENDING",
      });
      expect((await a.customers.get("a"))?.name).toBe("Local");
      expect((await a.client.status()).pending).toHaveLength(1);
    } finally {
      await a.db.deleteDatabase();
      await b.db.deleteDatabase();
    }
  }, 30000);
}
