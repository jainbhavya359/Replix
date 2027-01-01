import "fake-indexeddb/auto";
import { it, expect, vi } from "vitest";
import { createDatabase } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import {
  createSyncClient,
  httpTransport,
  type SyncTransport,
} from "@replix/sync";
import type { Commit, Page } from "@replix/protocol";

const open = (name = crypto.randomUUID()) =>
  createDatabase({
    name,
    schema: { customers: { fields: { name: "nonempty" } } },
    storage: indexedDBStorage(),
  });
const customer = { id: "a", name: "Asha" };
function page(...ids: string[]): Page {
  return {
    protocol: 1,
    next: "page-one",
    hasMore: false,
    groups: [
      {
        groupId: "remote",
        changes: ids.map((id) => ({
          id: "add-" + id,
          operation: "insert",
          collection: "customers",
          documentId: id,
          version: 1,
          value: { ...customer, id },
        })),
      },
    ],
  };
}
function receipt(request: Commit) {
  return {
    protocol: 1 as const,
    groupId: request.groupId,
    results: request.mutations.map((row) => ({
      id: row.id,
      version: (row.baseVersion ?? 0) + 1,
    })),
  };
}
function transport(overrides: Partial<SyncTransport> = {}): SyncTransport {
  return {
    scope: "shop",
    commit: async (request) => receipt(request),
    changes: async ({ after }) => ({
      protocol: 1,
      next: after,
      groups: [],
      hasMore: false,
    }),
    ...overrides,
  };
}

it("keeps edits during upload for the next pass and uses the confirmed revision", async () => {
  const database = await open();
  const rows = database.collection("customers");
  await database.transaction(["customers"], async (tx) => {
    await tx.collection("customers").insert(customer);
    await tx.collection("customers").update("a", { name: "Mira" });
  });
  const requests: Commit[] = [];
  const client = createSyncClient({
    database,
    transport: transport({
      async commit(request) {
        requests.push(request);
        if (requests.length === 1) await rows.update("a", { name: "Diya" });
        return receipt(request);
      },
    }),
  });
  expect(await client.push()).toBe(1);
  expect(requests[0]?.mutations.map((m) => m.baseVersion)).toEqual([null, 1]);
  expect(await database.outbox.get(requests[0]!.groupId)).toBeUndefined();
  expect((await client.status()).pending).toHaveLength(1);
  await database.replication.apply("shop", null, page("a"), 1);
  expect((await rows.get("a"))?.name).toBe("Diya");
  await client.push();
  expect(requests[1]?.mutations[0]?.baseVersion).toBe(2);
  expect(requests[1]?.dependsOn).toEqual([requests[0]?.groupId]);
  await database.deleteDatabase();
});

it("keeps the prepared request through invalid receipts and reopening", async () => {
  const name = crypto.randomUUID();
  let database = await open(name);
  await database
    .collection("customers")
    .insertMany([customer, { ...customer, id: "b" }]);
  const original = await database.outbox.list();
  const first = original[0]!.id;
  database.close();
  database = await open(name);
  const request = await database.replication.prepare("shop", first);
  const valid = receipt(request);
  for (const bad of [
    { ...valid, groupId: "wrong" },
    { ...valid, results: [] },
    { ...valid, results: [...valid.results].reverse() },
    {
      ...valid,
      results: [valid.results[0]!, { ...valid.results[1]!, version: 2 }],
    },
  ]) {
    await expect(
      database.replication.acknowledge("shop", bad),
    ).rejects.toMatchObject({ code: "SYNC_RESPONSE" });
  }
  database.close();
  database = await open(name);
  expect(await database.outbox.list()).toEqual(original);
  expect(await database.replication.prepare("shop", first)).toEqual(request);
  await expect(database.replication.status("another")).rejects.toMatchObject({
    code: "SYNC_SCOPE",
  });
  await database.replication.acknowledge("shop", valid);
  expect(await database.outbox.list()).toEqual([]);
  await database.deleteDatabase();
});

it("retries an accepted group if clearing the prepared upload fails", async () => {
  const database = await open();
  await database.collection("customers").insert(customer);
  const local = database.replication;
  const id = (await local.status("shop")).pending[0]!;
  const request = await local.prepare("shop", id);
  const put = IDBObjectStore.prototype.put;
  // This is the last write, after archiving and saving the receipt.
  const spy = vi
    .spyOn(IDBObjectStore.prototype, "put")
    .mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === "sync:prepared" && value === null)
        throw Error("Injected failure");
      return put.call(this, value, key);
    });
  try {
    await expect(
      local.acknowledge("shop", receipt(request)),
    ).rejects.toMatchObject({ code: "STORAGE" });
  } finally {
    spy.mockRestore();
  }
  expect(await local.status("shop")).toMatchObject({
    pending: [id],
    prepared: id,
  });
  expect(await local.prepare("shop", id)).toEqual(request);
  await local.acknowledge("shop", receipt(request));
  expect(await local.status("shop")).toMatchObject({
    pending: [],
    prepared: null,
  });
  await database.deleteDatabase();
});

it("keeps deletion revisions across reopen, skips echoes and rejects a version gap", async () => {
  const name = crypto.randomUUID();
  let database = await open(name);
  const first = page("a");
  const change = first.groups[0]!.changes[0]!;
  first.groups.push({
    groupId: "delete",
    changes: [
      { ...change, id: "remove", operation: "delete", version: 2, value: null },
    ],
  });
  await database.replication.apply("shop", null, first, 2);
  database.close();
  database = await open(name);
  await database.replication.apply(
    "shop",
    "page-one",
    { ...page("a"), next: "page-two" },
    1,
  );
  expect(await database.collection("customers").count()).toBe(0);
  const gap = page("b");
  gap.groups[0]!.changes[0]!.operation = "update";
  gap.groups[0]!.changes[0]!.version = 3;
  await expect(
    database.replication.apply("shop", "page-two", gap, 1),
  ).rejects.toMatchObject({ code: "SYNC_RESPONSE" });
  expect(await database.replication.status("shop")).toEqual({
    pending: [],
    prepared: null,
    checkpoint: "page-two",
  });
  await database.deleteDatabase();
});

it("rolls back every downloaded row and revision when the checkpoint write fails", async () => {
  const database = await open();
  const rows = database.collection("customers");
  const client = createSyncClient({
    database,
    transport: transport({ changes: async () => page("a", "b") }),
  });
  const put = IDBObjectStore.prototype.put;
  const spy = vi
    .spyOn(IDBObjectStore.prototype, "put")
    .mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === "sync:checkpoint") throw Error("Injected checkpoint failure");
      return put.call(this, value, key);
    });
  try {
    await expect(client.pull()).rejects.toMatchObject({ code: "STORAGE" });
  } finally {
    spy.mockRestore();
  }
  expect(await rows.count()).toBe(0);
  expect((await client.status()).checkpoint).toBeNull();
  await client.pull();
  expect(await rows.count()).toBe(2);
  expect(await client.status()).toEqual({
    pending: [],
    prepared: null,
    checkpoint: "page-one",
  });
  await expect(
    database.replication.apply("shop", null, page("a"), 1),
  ).rejects.toMatchObject({ code: "SYNC_STALE" });
  await database.deleteDatabase();
});

it("preserves pending local work and rejects invalid pages without advancing", async () => {
  const database = await open();
  const rows = database.collection("customers");
  await rows.insert({ ...customer, name: "Local" });
  const apply = (value: Page) =>
    database.replication.apply("shop", null, value, 1);
  await expect(apply(page("b", "a"))).rejects.toMatchObject({
    code: "SYNC_PENDING",
  });
  const invalid = page("b");
  invalid.groups[0]!.changes[0]!.value = { id: "b", name: "" };
  for (const bad of [
    invalid,
    { ...page("b"), next: null },
    page("b", "b"),
    { ...page("b"), groups: [], hasMore: true },
  ]) {
    await expect(apply(bad)).rejects.toMatchObject({ code: "SYNC_RESPONSE" });
  }
  expect(await rows.findAll()).toEqual([{ ...customer, name: "Local" }]);
  expect((await database.replication.status("shop")).checkpoint).toBeNull();
  expect(await database.outbox.list()).toHaveLength(1);
  await database.deleteDatabase();
});

it("bounds catch-up and resumes from the last committed page", async () => {
  const database = await open();
  const client = createSyncClient({
    database,
    pageSize: 1,
    maxPages: 1,
    transport: transport({
      changes: async ({ after }) =>
        after === null
          ? { ...page("a"), hasMore: true }
          : {
              ...page("b"),
              next: "page-two",
              groups: [{ ...page("b").groups[0]!, groupId: "second" }],
            },
    }),
  });
  await expect(client.pull()).rejects.toMatchObject({ code: "PAGE_LIMIT" });
  expect((await client.status()).checkpoint).toBe("page-one");
  expect((await client.pull()).checkpoint).toBe("page-two");
  await database.deleteDatabase();
});

it("rejects overlapping runs, reconnects explicitly and detaches", async () => {
  const database = await open();
  const changes = vi.fn(transport().changes);
  const client = createSyncClient({
    database,
    transport: transport({ changes }),
  });
  const target = new EventTarget();
  const success = vi.fn();
  const stop = client.listenForReconnect(target, vi.fn(), success);
  target.dispatchEvent(new Event("online"));
  await expect(client.push()).rejects.toMatchObject({ code: "BUSY" });
  await vi.waitFor(() => expect(success).toHaveBeenCalledOnce());
  stop();
  target.dispatchEvent(new Event("online"));
  await client.sync();
  expect(changes).toHaveBeenCalledTimes(2);
  await database.deleteDatabase();
});

it("rotates credentials and hides arbitrary errors", async () => {
  const token = vi.fn().mockReturnValueOnce("first").mockReturnValue("second");
  const headers: string[] = [];
  const options = {
    baseUrl: "https://demo.invalid",
    tenant: "shop",
    subject: "owner",
    token,
    fetch: async (_: RequestInfo | URL, init?: RequestInit) => {
      headers.push(new Headers(init?.headers).get("authorization")!);
      return Response.json(
        { protocol: 1, error: "sensitive text" },
        { status: 500 },
      );
    },
  };
  const remote = httpTransport(options);
  expect(() =>
    httpTransport({ ...options, baseUrl: "http://demo.invalid" }),
  ).toThrow();
  for (let i = 0; i < 2; i++)
    await expect(
      remote.changes({ protocol: 1, limit: 1, after: null }),
    ).rejects.toMatchObject({ code: "RESPONSE" });
  expect(headers).toEqual(["Bearer first", "Bearer second"]);
});
