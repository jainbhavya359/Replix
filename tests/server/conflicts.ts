import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import { createHandler, type Backend } from "@replix/server";
import { httpTransport } from "@replix/sync";
import {
  openCounter,
  counterSchema,
} from "../../docs/api/conflicts-example.js";

export function conflictContract(
  label: string,
  connect: () => Promise<Backend>,
) {
  it("conflict demo merges, replays, reviews, protects tombstones and reconciles movements", async () => {
    const backend = await connect();
    const tenant = crypto.randomUUID();
    const token = crypto.randomUUID();
    const subject = "clerk";
    const handle = createHandler({
      backend,
      schema: counterSchema,
      authenticate: async (bearer) =>
        bearer === token
          ? {
              tenant,
              subject,
              grants: {
                customers: ["read", "insert", "update", "delete"],
                // Deliberately over-grant. The service must enforce append-only independently.
                movements: ["read", "insert", "update", "delete"],
              },
            }
          : null,
      accept: () => true,
    });
    let drop = false;
    const sent: string[] = [];
    const account = {
      tenant,
      subject,
      baseUrl: "https://demo.invalid",
      token: () => token,
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        const response = await handle(request);
        if (response.ok && request.url.endsWith("/commit")) {
          sent.push(String(init?.body));
          if (drop) {
            drop = false;
            throw Error("Lost reply after rebase");
          }
        }
        return response;
      },
    };
    const name = crypto.randomUUID();
    let a = await openCounter(name, account);
    const b = await openCounter(crypto.randomUUID(), account);
    const customer = { id: "c", name: "Asha", city: "Delhi" };
    try {
      await a.customers.insert(customer);
      await a.client.sync();
      await b.client.pull();

      // Both start from version one. The second commit must carry both edits.
      await a.customers.update("c", { name: "Mira" });
      await b.customers.update("c", { city: "Pune" });
      await b.client.sync();
      drop = true;
      await expect(a.client.sync()).rejects.toMatchObject({ code: "NETWORK" });
      expect((await a.client.status()).prepared).toBeTruthy();
      a.db.close();
      a = await openCounter(name, account);
      await a.client.sync();
      expect(sent.at(-1)).toBe(sent.at(-2));
      expect(
        await backend.events(tenant, ["customers"], null, 20),
      ).toHaveLength(3);
      await b.client.pull();
      const merged = { id: "c", name: "Mira", city: "Pune" };
      expect(await a.customers.get("c")).toEqual(merged);
      expect(await b.customers.get("c")).toEqual(merged);

      await a.customers.update("c", { name: "Local" });
      await b.customers.update("c", { name: "Remote", city: "Surat" });
      await b.client.sync();
      await expect(a.client.sync()).rejects.toMatchObject({ code: "REVIEW" });
      const issue = (await a.client.conflicts())[0]!;
      expect(issue).toMatchObject({
        kind: "fields",
        fields: ["name"],
        base: merged,
        local: { name: "Local" },
        remote: { name: "Remote" },
      });
      a.db.close();
      a = await openCounter(name, account);
      expect(await a.client.conflicts()).toEqual([issue]);
      await a.client.resolve(issue.id, { fields: { name: "local" } });
      await a.client.sync();
      await b.client.pull();
      expect(await b.customers.get("c")).toEqual({
        id: "c",
        name: "Local",
        city: "Surat",
      });

      await a.customers.delete("c");
      await b.customers.update("c", { city: "Jaipur" });
      await b.client.sync();
      await expect(a.client.sync()).rejects.toMatchObject({ code: "REVIEW" });
      const deletion = (await a.client.conflicts())[0]!;
      expect(deletion.kind).toBe("localDelete");
      await a.client.resolve(deletion.id, "confirmDelete");
      await b.customers.update("c", { name: "Late" });
      await a.client.sync();
      await expect(b.client.sync()).rejects.toMatchObject({ code: "REVIEW" });
      const stale = (await b.client.conflicts())[0]!;
      expect(stale).toMatchObject({
        kind: "remoteDelete",
        local: { name: "Late" },
        remote: null,
      });
      expect(await b.customers.get("c")).toBeUndefined();
      await expect(
        b.client.resolve(stale.id, "confirmDelete"),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      await b.client.resolve(stale.id, "discardKey");
      await expect(b.customers.insert(customer)).rejects.toMatchObject({
        code: "DELETED",
      });
      await b.client.sync();
      expect(
        (await backend.events(tenant, ["customers"], null, 20)).at(-1)
          ?.changes[0]?.operation,
      ).toBe("delete");
      console.info(
        label,
        "conflict demo • independent fields merged • lost reply replayed once • name reviewed • stale edit stayed deleted",
      );

      const sale = { id: "sale-a", productId: "pen", delta: -3 };
      await a.movements.insertMany([
        sale,
        { id: "book-a", productId: "book", delta: -8 },
      ]);
      await b.movements.insertMany([
        { ...sale, id: "sale-b", delta: -4 },
        { id: "book-b", productId: "book", delta: -8 },
      ]);
      await Promise.all([a.client.push(), b.client.push()]);
      await Promise.all([a.client.pull(), b.client.pull()]);
      for (const branch of [a, b]) {
        expect(await branch.stock("pen", 10)).toEqual({
          quantity: 3,
          shortage: 0,
          count: 2,
        });
        expect(await branch.stock("book", 10)).toEqual({
          quantity: -6,
          shortage: 6,
          count: 2,
        });
      }
      const transport = httpTransport(account);
      for (const operation of ["update", "delete"] as const) {
        const identity = {
          id: "alter",
          documentId: sale.id,
          collection: "movements",
          baseVersion: 1,
        };
        await expect(
          transport.commit({
            protocol: 1,
            groupId: "alter",
            dependsOn: [],
            mutations: [
              operation === "delete"
                ? { ...identity, operation, value: null }
                : { ...identity, operation, value: { ...sale, delta: 99 } },
            ],
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      // A different device already owns this business ID. Preserve both claims for review.
      const collision = { id: "same-sale", productId: "ink", delta: -2 };
      await a.movements.insert(collision);
      await b.movements.insert({ ...collision, delta: -3 });
      await a.client.sync();
      await expect(b.client.sync()).rejects.toMatchObject({ code: "REVIEW" });
      const duplicate = (await b.client.conflicts())[0]!;
      expect(duplicate).toMatchObject({
        kind: "duplicate",
        local: { delta: -3 },
        remote: { delta: -2 },
      });
      await b.client.resolve(duplicate.id, "discardKey");
      await b.client.sync();
      expect(await b.stock("ink", 10)).toEqual({
        quantity: 8,
        shortage: 0,
        count: 1,
      });
      expect(await a.client.status()).toEqual(await b.client.status());
      expect((await b.client.status()).pending).toEqual([]);
      console.info(
        label,
        "stock • 10 - 3 - 4 = 3 • 10 - 8 - 8 = -6, shortage 6 • duplicate ID counted once",
      );
    } finally {
      await a.db.deleteDatabase();
      await b.db.deleteDatabase();
    }
  }, 60000);
}
