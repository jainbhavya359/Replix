import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import {
  createDatabase,
  reconcileStock,
  stockMovements,
  type Document,
} from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import { createSyncClient, SyncError, type SyncTransport } from "@replix/sync";
import type { Page } from "@replix/protocol";

const schema = {
  customers: {
    policy: "fields",
    fields: {
      name: "nonempty",
      city: "string",
      note: { optional: { nullable: "string" } },
      tags: { array: "string" },
      address: { object: { street: "string", pin: "string" } },
    },
  },
  movements: stockMovements,
} as const;
const original = {
  id: "c",
  name: "Asha",
  city: "Delhi",
  tags: ["retail"],
  address: { street: "Lake", pin: "1" },
};
function page(version: number, value: Document | null): Page {
  return {
    protocol: 1,
    hasMore: false,
    next: String(version),
    groups: [
      {
        groupId: "g" + version,
        changes: [
          {
            id: "m" + version,
            collection: "customers",
            documentId: "c",
            version,
            value,
            operation: version === 1 ? "insert" : value ? "update" : "delete",
          },
        ],
      },
    ],
  };
}
async function open(name = crypto.randomUUID()) {
  const db = await createDatabase({
    name,
    schema,
    storage: indexedDBStorage(),
  });
  const port = db.replication;
  const apply = (version: number, value: Document | null) =>
    port.apply(
      "shop",
      version === 1 ? null : String(version - 1),
      page(version, value),
      5,
    );
  if (!(await port.status("shop")).checkpoint) await apply(1, original);
  return {
    db,
    apply,
    port,
    rows: db.collection("customers"),
    reviews: () => port.conflicts("shop"),
  };
}

it("rebases a chain without changing captured rows, losing null or confusing object order", async () => {
  const { db, rows, port, apply, reviews } = await open();
  await rows.update("c", { name: "Mira", note: null });
  await rows.update("c", { tags: ["new"] });
  const pending = await db.outbox.list();
  await apply(2, {
    ...original,
    address: { pin: "1", street: "Lake" },
    name: "Mira",
    city: "Pune",
  });
  expect(await reviews()).toEqual([]);
  expect(await rows.get("c")).toEqual({
    ...original,
    name: "Mira",
    note: null,
    tags: ["new"],
    city: "Pune",
  });
  expect(await db.outbox.list()).toEqual(pending);
  const upload = await port.prepare("shop", pending[0]!.id);
  expect(upload.mutations[0]).toMatchObject({
    baseVersion: 2,
    value: { city: "Pune", note: null, name: "Mira" },
  });
  await expect(apply(3, { ...original, name: "Other" })).rejects.toMatchObject({
    code: "SYNC_PENDING",
  });
  expect(await port.prepare("shop", pending[0]!.id)).toEqual(upload);
  await db.deleteDatabase();
});

it("treats nested objects and arrays as units and requires exact field choices", async () => {
  const { db, rows, port, apply, reviews } = await open();
  await rows.update("c", {
    tags: ["red"],
    address: { street: "Oak", pin: "1" },
    note: null,
  });
  await apply(2, {
    ...original,
    city: "Pune",
    note: "ok",
    tags: ["blue"],
    address: { street: "Lake", pin: "2" },
  });
  const issue = (await reviews())[0]!;
  expect(issue.fields.sort()).toEqual(["address", "note", "tags"]);
  await expect(
    port.resolve("shop", issue.id, { fields: { tags: "local" } }),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(
    port.resolve("shop", issue.id, {
      fields: {
        tags: "local",
        address: "local",
        note: "remote",
        other: "local",
      },
    }),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  await port.resolve("shop", issue.id, {
    fields: { tags: "local", address: "remote", note: "local" },
  });
  expect(await rows.get("c")).toMatchObject({
    city: "Pune",
    tags: ["red"],
    address: { street: "Lake", pin: "2" },
    note: null,
  });
  expect(await reviews()).toEqual([]);
  await db.deleteDatabase();
});

it("invalidates stale reviews across pages and protects the original edit", async () => {
  const { db, rows, port, apply, reviews } = await open();
  await rows.update("c", { name: "Local" });
  await apply(2, { ...original, name: "Local" });
  await apply(3, { ...original, name: "One" });
  const first = (await reviews())[0]!;
  expect(first).toMatchObject({
    base: original,
    local: { name: "Local" },
    remote: { name: "One" },
  });
  await expect(rows.update("c", { city: "Pune" })).rejects.toMatchObject({
    code: "REVIEW",
  });
  await apply(4, { ...original, name: "Two" });
  await expect(
    port.resolve("shop", first.id, { fields: { name: "local" } }),
  ).rejects.toMatchObject({ code: "SYNC_STALE" });
  const next = (await reviews())[0]!;
  expect(next.remote?.name).toBe("Two");
  await port.resolve("shop", next.id, { fields: { name: "remote" } });
  expect((await rows.get("c"))?.name).toBe("Two");
  await db.deleteDatabase();
});

it("rolls back a proposed merge, review and cursor together", async () => {
  const { db, rows, port, apply, reviews } = await open();
  await rows.update("c", { name: "Local" });
  const combined = page(2, { ...original, city: "Pune" });
  combined.groups.push(
    ...page(3, { ...original, name: "Other", city: "Pune" }).groups,
  );
  combined.next = "3";
  const put = IDBObjectStore.prototype.put;
  const spy = vi
    .spyOn(IDBObjectStore.prototype, "put")
    .mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === "sync:checkpoint") throw Error("Interrupted");
      return put.call(this, value, key);
    });
  try {
    await expect(port.apply("shop", "1", combined, 5)).rejects.toMatchObject({
      code: "STORAGE",
    });
  } finally {
    spy.mockRestore();
  }
  expect((await port.status("shop")).checkpoint).toBe("1");
  expect(await reviews()).toEqual([]);
  expect(await rows.get("c")).toEqual({ ...original, name: "Local" });
  await apply(2, { ...original, city: "Pune" });
  expect((await rows.get("c"))?.city).toBe("Pune");
  await db.deleteDatabase();
});

for (const mode of ["mixed group", "dependent group"]) {
  it("refuses to split a " + mode + " on remote deletion", async () => {
    const { db, port, apply, reviews } = await open();
    const parent = await db.transaction(["customers"], async (tx) => {
      await tx.collection("customers").update("c", { name: "Local" });
      if (mode === "mixed group")
        await tx.collection("customers").insert({ ...original, id: "b" });
      return tx.groupId;
    });
    if (mode === "dependent group")
      await db.transaction(
        ["customers"],
        (tx) => tx.collection("customers").insert({ ...original, id: "b" }),
        { dependsOn: [parent] },
      );
    const before = await db.outbox.list();
    await apply(2, null);
    const issue = (await reviews())[0]!;
    await expect(
      port.resolve("shop", issue.id, "discardKey"),
    ).rejects.toMatchObject({ code: "DEPENDENCY" });
    expect(await db.outbox.list()).toEqual(before);
    expect(await reviews()).toEqual([issue]);
    await db.deleteDatabase();
  });
}

it("preserves data when an existing database is opened with a different policy", async () => {
  const name = crypto.randomUUID();
  const { db, rows } = await open(name);
  await rows.update("c", { name: "Held" });
  const before = await db.outbox.list();
  db.close();
  await expect(
    createDatabase({
      name,
      storage: indexedDBStorage(),
      schema: { ...schema, customers: { fields: schema.customers.fields } },
    }),
  ).rejects.toMatchObject({ code: "SCHEMA" });
  const reopened = await open(name);
  expect(await reopened.db.outbox.list()).toEqual(before);
  expect((await reopened.rows.get("c"))?.name).toBe("Held");
  await reopened.db.deleteDatabase();
});

it("cancels only explicitly discarded work and never invents a dependency receipt", async () => {
  const { db, port, apply, reviews, rows } = await open();
  await rows.delete("c");
  const group = (await db.outbox.list())[0]!;
  await apply(2, { ...original, name: "Remote" });
  const issue = (await reviews())[0]!;
  await port.resolve("shop", issue.id, "discardKey");
  expect(await rows.get("c")).toEqual({ ...original, name: "Remote" });
  expect(await db.outbox.list()).toEqual([]);
  await expect(
    db.transaction(
      ["customers"],
      async (tx) => tx.collection("customers").update("c", { name: "Blocked" }),
      { dependsOn: [group.id] },
    ),
  ).rejects.toMatchObject({ code: "DEPENDENCY" });
  await rows.update("c", { city: "Pune" });
  const next = (await db.outbox.list())[0]!;
  expect(next.dependsOn).toEqual([]);
  expect((await port.prepare("shop", next.id)).mutations[0]).toMatchObject({
    baseVersion: 2,
    value: { city: "Pune", name: "Remote" },
  });
  await db.deleteDatabase();
});

it("resolves consecutive disputes on the same key in capture order", async () => {
  const { db, rows, port, apply, reviews } = await open();
  await rows.update("c", { name: "First" });
  await rows.update("c", { city: "Local city" });
  await apply(2, { ...original, name: "Remote", city: "Remote city" });
  const first = (await reviews())[0]!;
  expect(first.fields).toEqual(["name"]);
  await port.resolve("shop", first.id, { fields: { name: "remote" } });
  const second = (await reviews())[0]!;
  expect(second.fields).toEqual(["city"]);
  await port.resolve("shop", second.id, { fields: { city: "local" } });
  expect(await rows.get("c")).toMatchObject({
    name: "Remote",
    city: "Local city",
  });
  expect(await reviews()).toEqual([]);
  await db.deleteDatabase();
});

it("bounds conflict retries when another writer keeps winning", async () => {
  const { db, rows } = await open();
  await rows.update("c", { name: "Local" });
  const commit = vi.fn(async () => {
    throw new SyncError("CONFLICT");
  });
  const transport: SyncTransport = {
    scope: "shop",
    commit,
    changes: async () => page(2, { ...original, city: "Pune" }),
  };
  const client = createSyncClient({ database: db, transport });
  await expect(client.sync()).rejects.toMatchObject({ code: "CONFLICT" });
  expect(commit).toHaveBeenCalledTimes(2);
  expect((await client.status()).pending).toHaveLength(1);
  await db.deleteDatabase();
});

it("validates and deduplicates signed stock movements and reports shortages", async () => {
  const { db } = await open();
  const moves = db.collection("movements");
  const a = { id: "sale1", productId: "pen", delta: -8 };
  const b = { ...a, id: "sale2" };
  expect(
    reconcileStock("pen", 10, [a, b, a, { ...b, id: "x", productId: "paper" }]),
  ).toEqual({ quantity: -6, shortage: 6, count: 2 });
  expect(() => reconcileStock("pen", 10, [a, { ...a, delta: -4 }])).toThrow();
  expect(() =>
    reconcileStock("pen", Number.MAX_SAFE_INTEGER, [{ ...a, delta: 1 }]),
  ).toThrow();
  for (const delta of [0, 1.5, Number.MAX_SAFE_INTEGER + 1])
    await expect(moves.insert({ ...a, delta })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  await moves.insert(a);
  await expect(moves.update(a.id, { delta: 4 })).rejects.toMatchObject({
    code: "APPEND_ONLY",
  });
  await expect(moves.delete(a.id)).rejects.toMatchObject({
    code: "APPEND_ONLY",
  });
  expect(await moves.findAll()).toEqual([a]);
  await db.deleteDatabase();
});
