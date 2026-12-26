import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createDatabase } from "@replix/core";
import type { Database, Storage, TransactionOptions } from "@replix/core";

const schema = {
  customers: { fields: { name: "nonempty" } },
  products: { fields: { name: "nonempty" } },
} as const;
const a = { id: "a", name: "Asha" };
const b = { id: "b", name: "Mira" };

export function outboxContract(storage: Storage) {
  describe("local outbox", () => {
    let db: Database<typeof schema>;
    const open = (name: string) => createDatabase({ name, schema, storage });
    async function reopen() {
      db.close();
      db = await open(db.name);
    }
    beforeEach(async () => {
      db = await open(crypto.randomUUID());
    });
    afterEach(async () => {
      if (db.isOpen()) await db.deleteDatabase();
    });
    it("snapshots ordered mutations, local bases and same-key dependencies across reopen", async () => {
      const c = db.collection("customers");
      const inserted = await c.insert(a);
      inserted.name = "caller change";
      await c.update(a.id, { name: "New" });
      await c.delete(a.id);
      await c.insert(a);
      const groups = await db.outbox.list();
      expect(groups).toHaveLength(4);
      expect(groups.map((g) => g.dependsOn)).toEqual([
        [],
        [groups[0]!.id],
        [groups[1]!.id],
        [groups[2]!.id],
      ]);
      const mutations = groups.flatMap((g) => g.mutations);
      expect(mutations.map((m) => m.operation)).toEqual([
        "insert",
        "update",
        "delete",
        "insert",
      ]);
      expect(mutations.map((m) => m.value)).toEqual([
        a,
        { ...a, name: "New" },
        null,
        a,
      ]);
      expect(mutations.map((m) => m.localBaseVersion)).toEqual([0, 1, 2, 3]);
      expect(mutations.every((m) => m.serverBaseVersion === null)).toBe(true);
      expect(new Set(mutations.map((m) => m.id)).size).toBe(4);
      expect(new Set(groups.map((g) => g.id)).size).toBe(4);
      const detached = await db.outbox.get(groups[0]!.id);
      detached!.mutations[0]!.value!.name = "changed";
      const old = db.outbox;
      await reopen();
      await expect(old.list()).rejects.toMatchObject({ code: "CLOSED" });
      expect(await db.outbox.list()).toEqual(groups);
      expect(await db.outbox.get(groups[0]!.id)).toEqual(groups[0]);
      expect(await db.outbox.get("missing")).toBeUndefined();
    });
    it("keeps reads, missing deletes, empty batches and read-only scopes out of the queue", async () => {
      const c = db.collection("customers");
      await c.insertMany([]);
      await c.delete("missing");
      await c.get("missing");
      await c.findAll();
      await db.transaction(["customers"], async (tx) =>
        tx.collection("customers").count(),
      );
      expect(await db.outbox.list()).toEqual([]);
    });
    it("groups batches and parallel scoped operations in call order without self-edges", async () => {
      await db.collection("customers").insertMany([b, a]);
      const first = (await db.outbox.list())[0]!;
      expect(first.mutations.map((m) => m.documentId)).toEqual(["b", "a"]);
      const id = await db.transaction(["customers", "products"], async (tx) => {
        await Promise.all([
          tx.collection("customers").update("a", { name: "One" }),
          tx.collection("products").insert(a),
          tx.collection("customers").update("a", { name: "Two" }),
          tx.collection("customers").delete("b"),
        ]);
        return tx.groupId;
      });
      const next = await db.outbox.get(id);
      expect(next?.dependsOn).toEqual([first.id]);
      expect(
        next?.mutations.map((m) => [m.collection, m.localBaseVersion]),
      ).toEqual([
        ["customers", 1],
        ["products", 0],
        ["customers", 2],
        ["customers", 1],
      ]);
      expect((await db.collection("customers").get("a"))?.name).toBe("Two");
      expect(next!.sequence).toBeGreaterThan(first.sequence);
      await reopen();
      expect(await db.outbox.list()).toEqual([first, next]);
    });
    it("validates explicit dependencies before work and combines distinct automatic parents", async () => {
      await db.collection("customers").insert(a);
      await db.collection("products").insert(b);
      const [one, two] = await db.outbox.list();
      expect(two!.dependsOn).toEqual([]);
      const id = await db.transaction(
        ["products", "customers"],
        async (tx) => {
          await tx.collection("products").delete("b");
          await tx.collection("customers").insert(b);
          return tx.groupId;
        },
        { dependsOn: [one!.id, one!.id] },
      );
      expect((await db.outbox.get(id))?.dependsOn).toEqual([one!.id, two!.id]);
      const other = await open(crypto.randomUUID());
      try {
        let called = false;
        await expect(
          other.transaction(
            ["products"],
            async () => {
              called = true;
            },
            { dependsOn: [id] },
          ),
        ).rejects.toMatchObject({ code: "DEPENDENCY" });
        expect(called).toBe(false);
        expect(await other.outbox.list()).toEqual([]);
      } finally {
        await other.deleteDatabase();
      }
      for (const bad of [
        null,
        { dependsOn: 1 },
        { dependsOn: [" "] },
        { dependsOn: [null] },
        { typo: [] },
      ]) {
        await expect(
          db.transaction(
            ["products"],
            async () => {},
            bad as TransactionOptions,
          ),
        ).rejects.toMatchObject({ code: "VALIDATION" });
      }
      expect(await db.outbox.list()).toHaveLength(3);
    });
    it("rolls back already appended entries on later business errors", async () => {
      await db.collection("customers").insert(a);
      const original = await db.outbox.list();
      await expect(
        db.collection("customers").insertMany([b, a]),
      ).rejects.toMatchObject({ code: "DUPLICATE" });
      await expect(
        db.transaction(["customers", "products"], async (tx) => {
          await tx.collection("customers").delete("a");
          await tx.collection("products").insert(b);
          throw Error("abort");
        }),
      ).rejects.toMatchObject({ code: "TRANSACTION" });
      await reopen();
      expect(await db.outbox.list()).toEqual(original);
      expect(await db.collection("customers").findAll()).toEqual([a]);
      expect(await db.collection("products").count()).toBe(0);
    });
    it("serializes two handles and gives each edit its actual predecessor", async () => {
      await db.collection("customers").insert(a);
      const peer = await open(db.name);
      try {
        await Promise.all(
          [db, peer, db, peer].map((handle, i) =>
            handle.collection("customers").update("a", { name: String(i) }),
          ),
        );
        const groups = await peer.outbox.list();
        expect(groups).toHaveLength(5);
        for (const [index, group] of groups.entries()) {
          expect(group.mutations[0]?.localBaseVersion).toBe(index);
          if (index) {
            expect(group.dependsOn).toEqual([groups[index - 1]!.id]);
            expect(group.sequence).toBeGreaterThan(groups[index - 1]!.sequence);
          }
        }
        expect(groups.at(-1)?.mutations[0]?.value).toEqual(
          await db.collection("customers").get("a"),
        );
      } finally {
        peer.close();
      }
    });
  });
}
