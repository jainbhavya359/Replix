import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, ReplixError } from "@replix/core";
import type { Database, Storage, Diagnostic, Row, Schema } from "@replix/core";

const schema = {
  customers: {
    fields: {
      name: "nonempty",
      city: { optional: { nullable: "string" } },
      vip: "boolean",
      address: {
        optional: { object: { zip: "uint", tags: { array: "string" } } },
      },
    },
    indexes: ["city"],
  },
  products: { fields: { stock: "uint", ratio: "number" }, indexes: ["stock"] },
} as const;
const a = {
  id: "a",
  name: "A",
  city: "Delhi",
  vip: true,
  address: { zip: 1, tags: ["x"] },
};
const p = { id: "p", stock: 0, ratio: 1.5 };
type Customer = Row<typeof schema.customers>;
const unsafe = <T>(value: unknown) => value as T;
export function contract(title: string, storage: Storage) {
  describe(title, () => {
    let db: Database<typeof schema>;
    const events: Diagnostic[] = [];
    const open = (name: string) =>
      createDatabase({
        name,
        schema,
        storage,
        onDiagnostic: (e) => {
          events.push(e);
          throw Error("ignored");
        },
      });
    beforeEach(async () => {
      events.length = 0;
      db = await open(crypto.randomUUID());
    });
    afterEach(async () => {
      if (db.isOpen()) await db.deleteDatabase();
    });
    const customers = () => db.collection("customers");
    const products = () => db.collection("products");
    it("returns the same ordered results with and without a city index", async () => {
      const paths: Diagnostic[] = [];
      const plain = await createDatabase({
        name: crypto.randomUUID(),
        storage,
        schema: { customers: { fields: schema.customers.fields } },
        onDiagnostic: (event) => paths.push(event),
      });
      try {
        const rows = [{ ...a, id: "z" }, { ...a, id: "x", vip: false }, a];
        const scan = plain.collection("customers");
        await scan.insertMany(rows);
        await customers().insertMany(rows);
        const filter = { city: "Delhi", vip: true };
        const actual = await customers().find(filter);
        expect(actual).toEqual(await scan.find(filter));
        expect(actual.map((row) => row.id)).toEqual(["a", "z"]);
        expect(events.at(-1)?.path).toBe("index");
        expect(paths.at(-1)?.path).toBe("scan");
      } finally {
        await plain.deleteDatabase();
      }
    });
    it("distinguishes a handled application error from a failed SDK request", async () => {
      await db.transaction(["customers"], async (tx) => {
        await tx.collection("customers").insert(a);
        try {
          throw Error("optional step");
        } catch {
          return;
        }
      });
      expect(await customers().get("a")).toEqual(a);
    });
    it("rejects bad names and malformed schemas", async () => {
      for (const name of ["", "a b", "../x"])
        await expect(open(name)).rejects.toMatchObject({ code: "VALIDATION" });
      for (const bad of [
        {},
        { a: { fields: { id: "number" } } },
        { a: { fields: { x: "date" } } },
        { a: { fields: {}, indexes: ["x"] } },
        { a: { fields: { x: "boolean" }, indexes: ["x"] } },
        { "bad,name": { fields: {} } },
      ])
        await expect(
          createDatabase({
            name: db.name,
            storage,
            schema: unsafe<Schema>(bad),
          }),
        ).rejects.toMatchObject({ code: "SCHEMA" });
      expect(() => db.collection(unsafe<"customers">("missing"))).toThrowError(
        expect.objectContaining({ code: "COLLECTION" }),
      );
    });
    it("shares by name, isolates other names, closes, reopens and deletes", async () => {
      const other = await open(crypto.randomUUID());
      const second = await open(db.name);
      const old = customers();
      await old.insert(a);
      expect(await other.collection("customers").count()).toBe(0);
      await other.deleteDatabase();
      expect(await second.collection("customers").get("a")).toEqual(a);
      db.close();
      db.close();
      await expect(old.count()).rejects.toMatchObject({ code: "CLOSED" });
      await expect(db.deleteDatabase()).rejects.toMatchObject({
        code: "CLOSED",
      });
      second.close();
      db = await open(db.name);
      expect(await customers().count()).toBe(1);
      await db.deleteDatabase();
      db = await open(db.name);
      expect(await customers().count()).toBe(0);
    });
    it("checks validators and index definitions without losing rows", async () => {
      await customers().insert(a);
      for (const def of [
        { ...schema.customers, indexes: [] },
        {
          ...schema.customers,
          fields: { ...schema.customers.fields, name: "string" as const },
        },
      ]) {
        await expect(
          createDatabase({
            storage,
            name: db.name,
            schema: { ...schema, customers: def },
          }),
        ).rejects.toMatchObject({ code: "SCHEMA" });
      }
      const peer = await createDatabase({
        storage,
        name: db.name,
        schema: { products: schema.products, customers: schema.customers },
      });
      expect(await peer.collection("customers").get("a")).toEqual(a);
      peer.close();
    });
    it("snapshots inputs, detaches outputs and replaces nested fields", async () => {
      const original = structuredClone(a);
      const promise = customers().insert(original);
      original.address.tags.push("late");
      const row = await promise;
      expect(row).toEqual(a);
      row.address!.tags.pop();
      const [first] = await customers().findAll();
      first!.address!.zip = 9;
      expect(await customers().get("a")).toEqual(a);
      const patch = { address: { zip: 2, tags: [] } };
      expect(await customers().update("a", patch)).toEqual({ ...a, ...patch });
      for (const value of [
        { address: { zip: 3 } },
        { name: "" },
        { id: "a" },
        { vip: 1 },
        { city: undefined },
        { extra: 2 },
      ])
        await expect(
          customers().update("a", unsafe(value)),
        ).rejects.toMatchObject({ code: "VALIDATION" });
      expect(await customers().get("a")).toEqual({ ...a, ...patch });
      expect(await customers().delete("a")).toBe(true);
      expect(await customers().delete("a")).toBe(false);
      expect(await customers().get("a")).toBeUndefined();
      await expect(customers().update("a", {})).rejects.toMatchObject({
        code: "MISSING",
      });
    });
    it("rejects lossy, special and malformed input", async () => {
      const cycle: Record<string, unknown> = {};
      cycle.self = cycle;
      const getter = Object.defineProperty({ ...a }, "extra", {
        get() {
          throw Error("unexpected");
        },
        enumerable: true,
      });
      for (const value of [
        null,
        [],
        {},
        getter,
        { ...a, id: " " },
        { ...a, [Symbol()]: 1 },
        { ...a, name: new Date() },
        { ...a, address: cycle },
        ...[new Array(2), [undefined], [1n], new Map(), () => 1].map(
          (tags) => ({ ...a, address: { zip: 1, tags } }),
        ),
      ]) {
        await expect(customers().insert(unsafe(value))).rejects.toMatchObject({
          code: "VALIDATION",
        });
      }
      for (const ratio of [NaN, Infinity, -0, Number.MAX_SAFE_INTEGER + 1])
        await expect(products().insert({ ...p, ratio })).rejects.toMatchObject({
          code: "VALIDATION",
        });
      expect(await customers().count()).toBe(0);
    });
    it("rolls back batches, including duplicates within the batch", async () => {
      expect(await customers().insertMany([])).toEqual([]);
      for (const last of [a, { ...a, id: "x", name: "" }])
        await expect(customers().insertMany([a, last])).rejects.toBeInstanceOf(
          ReplixError,
        );
      expect(await customers().count()).toBe(0);
      await customers().insert(a);
      await expect(
        customers().insertMany([{ ...a, id: "x" }, a]),
      ).rejects.toMatchObject({ code: "DUPLICATE", cause: expect.anything() });
      expect(await customers().findAll()).toEqual([a]);
    });
    it("compares index and scan, null, missing, AND, ID and zero keys", async () => {
      const rows: Customer[] = [
        a,
        { ...a, id: "b", vip: false },
        { ...a, id: "c", city: null },
        { id: "d", name: "D", vip: false },
      ];
      expect(await customers().insertMany(rows)).toEqual(rows);
      expect(await customers().find({})).toEqual(rows);
      expect(events.at(-1)?.path).toBe("scan");
      const scan = await customers().find({ vip: true });
      expect(events.at(-1)?.path).toBe("scan");
      expect(await customers().find({ city: "Delhi", vip: true })).toEqual(
        scan.filter((row) => row.city === "Delhi"),
      );
      expect(events.at(-1)?.path).toBe("index");
      expect(await customers().find({ city: null })).toEqual([rows[2]]);
      expect(events.at(-1)?.path).toBe("scan");
      expect(await customers().find({ id: "b" })).toEqual([rows[1]]);
      await products().insert(p);
      expect(await products().find({ stock: 0 })).toEqual([p]);
      expect(events.at(-1)?.path).toBe("index");
      for (const filter of [
        null,
        [],
        { vip: 0 },
        { city: undefined },
        { address: null },
        { name: { $eq: "A" } },
        { unknown: "x" },
      ])
        await expect(customers().find(unsafe(filter))).rejects.toMatchObject({
          code: "VALIDATION",
        });
    });
    it("commits a group and reports provisional results without payloads", async () => {
      const n = await db.transaction(["customers", "products"], async (tx) => {
        await tx.collection("customers").insert(a);
        await tx.collection("products").insert(p);
        return tx.collection("customers").count();
      });
      expect(n).toBe(1);
      expect(events.map((e) => e.outcome)).toEqual([
        "provisional",
        "provisional",
        "provisional",
        "committed",
      ]);
      expect(JSON.stringify(events)).not.toContain("Delhi");
      expect(await products().get("p")).toEqual(p);
    });
    for (const multi of [false, true])
      for (const kind of ["DUPLICATE", "VALIDATION", "TRANSACTION"]) {
        it("aborts " + kind + " multi=" + multi, async () => {
          await products().insert(p);
          await expect(
            db.transaction(
              multi ? ["customers", "products"] : ["customers"],
              async (tx) => {
                await tx.collection("customers").insert(a);
                if (multi)
                  await tx.collection("products").update("p", { stock: 2 });
                if (kind === "TRANSACTION") throw Error("business rule");
                if (kind === "VALIDATION")
                  await tx.collection("customers").update("a", { name: "" });
                else if (multi) await tx.collection("products").insert(p);
                else await tx.collection("customers").insert(a);
              },
            ),
          ).rejects.toMatchObject({ code: kind });
          expect(await customers().count()).toBe(0);
          expect(await products().get("p")).toEqual(p);
        });
      }
    it("fails even if callback catches a scoped request error", async () => {
      await expect(
        db.transaction(["customers"], async (tx) => {
          const c = tx.collection("customers");
          await c.insert(a);
          await c.insert(a).catch(() => {});
        }),
      ).rejects.toMatchObject({ code: "DUPLICATE" });
      expect(await customers().count()).toBe(0);
    });
    it("guards scope, nesting and expired handles", async () => {
      const expired = await db.transaction(["customers"], async (tx) =>
        tx.collection("customers"),
      );
      await expect(expired.count()).rejects.toMatchObject({
        code: "TRANSACTION",
      });
      for (const work of [
        () => db.transaction(["customers"], async () => {}),
        () => customers().count(),
      ]) {
        await expect(
          db.transaction(["customers"], async (tx) => {
            await tx.collection("customers").insert(a);
            await work();
          }),
        ).rejects.toMatchObject({ code: "TRANSACTION" });
      }
      await expect(
        db.transaction(["customers"], async (tx) =>
          tx.collection(unsafe<"customers">("products")).count(),
        ),
      ).rejects.toMatchObject({ code: "TRANSACTION" });
      expect(await customers().count()).toBe(0);
    });
    it("serializes overlapping read-modify-write groups across handles", async () => {
      await products().insert(p);
      const peer = await open(db.name);
      await Promise.all(
        [db, peer, db, peer].map((handle) =>
          handle.transaction(["products"], async (tx) => {
            const table = tx.collection("products");
            const row = await table.get("p");
            await table.update("p", { stock: row!.stock + 1 });
          }),
        ),
      );
      peer.close();
      expect((await products().get("p"))?.stock).toBe(4);
    });
  });
}
