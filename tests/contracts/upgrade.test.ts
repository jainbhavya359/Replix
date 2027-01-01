import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import { createDatabase } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";

const schema = {
  customers: { fields: { city: "string" }, indexes: ["city"] },
} as const;
const row = { id: "legacy", city: "Delhi" };
function native(
  name: string,
  version?: number,
  setup?: (db: IDBDatabase) => void,
) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("replix:" + name, version);
    req.onupgradeneeded = () => setup?.(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function legacy(name: string, missing = false) {
  return native(name, 1, (db) => {
    const rows = db.createObjectStore("records_customers", { keyPath: "id" });
    if (!missing) rows.createIndex("city", "city");
    rows.add(row);
    db.createObjectStore("_replix").add(JSON.stringify(schema), "schema");
  });
}
it("waits for an old handle, upgrades v1 in place and never invents historic mutations", async () => {
  const name = crypto.randomUUID();
  const old = await legacy(name);
  let blocked = false;
  const db = await createDatabase({
    name,
    schema,
    storage: indexedDBStorage(),
    onDiagnostic: (event) => {
      if (event.operation === "open" && event.outcome === "blocked") {
        blocked = true;
        old.close();
      }
    },
  });
  expect(blocked).toBe(true);
  expect(db.version).toBe(2);
  expect(await db.collection("customers").find({ city: "Delhi" })).toEqual([
    row,
  ]);
  expect(await db.outbox.list()).toEqual([]);
  await expect(
    db.replication.apply(
      "shop",
      null,
      {
        protocol: 1,
        next: "new",
        hasMore: false,
        groups: [
          {
            groupId: "group",
            changes: [
              {
                id: "operation",
                collection: "customers",
                documentId: row.id,
                operation: "insert",
                version: 1,
                value: { ...row, city: "Mumbai" },
              },
            ],
          },
        ],
      },
      1,
    ),
  ).rejects.toMatchObject({ code: "SYNC_PENDING" });
  expect(await db.collection("customers").get(row.id)).toEqual(row);
  await db.collection("customers").update(row.id, { city: "Pune" });
  const group = (await db.outbox.list())[0]!;
  await expect(db.replication.prepare("shop", group.id)).rejects.toMatchObject({
    code: "SYNC_BASE",
  });
  expect((await db.outbox.list())[0]?.mutations[0]).toMatchObject({
    localBaseVersion: 0,
    operation: "update",
  });
  await db.deleteDatabase();
});
for (const invalid of ["validator", "layout", "newer"]) {
  it(
    "preserves data and original version after incompatible " + invalid,
    async () => {
      const name = crypto.randomUUID();
      const version = invalid === "newer" ? 3 : 1;
      const old = await legacy(name, invalid === "layout");
      old.close();
      if (version === 3) (await native(name, 3)).close();
      const requested =
        invalid === "validator"
          ? ({
              customers: { fields: { city: "nonempty" }, indexes: ["city"] },
            } as const)
          : schema;
      await expect(
        createDatabase({
          name,
          schema: requested,
          storage: indexedDBStorage(),
        }),
      ).rejects.toMatchObject({ code: "SCHEMA" });
      const raw = await native(name);
      expect(raw.version).toBe(version);
      expect(raw.objectStoreNames.contains("_outbox")).toBe(false);
      const get = raw
        .transaction("records_customers")
        .objectStore("records_customers")
        .get(row.id);
      expect(
        await new Promise((resolve) => {
          get.onsuccess = () => resolve(get.result);
        }),
      ).toEqual(row);
      raw.close();
      indexedDB.deleteDatabase(raw.name);
    },
  );
}
