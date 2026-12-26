import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import { createDatabase } from "@replix/core";
import { contract } from "./suite.js";
const storage = indexedDBStorage();
import { outboxContract } from "./outbox.js";
contract("IndexedDB", storage);
outboxContract(storage);
const options = { storage, schema: { rows: { fields: {} } }, name: "control" };
it("cooperates on deletion and reports an uncooperative external connection", async () => {
  const db = await createDatabase({
    ...options,
    onDiagnostic: (e) => {
      if (e.outcome === "blocked") {
        blocked = true;
        raw.close();
      }
    },
  });
  let blocked = false;
  const peer = await createDatabase(options);
  const raw = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open("replix:control");
    req.onsuccess = () => resolve(req.result);
  });
  await db.deleteDatabase();
  expect(blocked).toBe(true);
  expect(peer.isOpen()).toBe(false);
});
it("reports premature commit after an unrelated task without claiming rollback", async () => {
  const db = await createDatabase(options);
  await expect(
    db.transaction(["rows"], async (tx) => {
      await tx.collection("rows").insert({ id: "early" });
      await new Promise((resolve) => setTimeout(resolve, 40));
    }),
  ).rejects.toMatchObject({ code: "TRANSACTION" });
  expect(await db.collection("rows").get("early")).toEqual({ id: "early" });
  expect((await db.outbox.list())[0]?.mutations[0]?.documentId).toBe("early");
  await db.deleteDatabase();
});
it("aborts a genuine outbox unique-index violation after writing the business row", async () => {
  let db = await createDatabase(options);
  await db.collection("rows").insert({ id: "keep" });
  const before = await db.outbox.list();
  // Reuse only the mutation ID. The browser must reject the second outbox add.
  const existing = before[0]!.mutations[0]!.id as ReturnType<
    typeof crypto.randomUUID
  >;
  const group = crypto.randomUUID();
  const mock = vi
    .spyOn(crypto, "randomUUID")
    .mockReturnValueOnce(group)
    .mockReturnValueOnce(existing);
  try {
    await expect(
      db.transaction(["rows"], async (tx) => {
        await tx
          .collection("rows")
          .insert({ id: "must-abort" })
          .catch(() => {});
      }),
    ).rejects.toMatchObject({
      code: "OUTBOX",
      cause: { name: "ConstraintError" },
    });
  } finally {
    mock.mockRestore();
  }
  db.close();
  db = await createDatabase(options);
  expect(await db.collection("rows").findAll()).toEqual([{ id: "keep" }]);
  expect(await db.outbox.list()).toEqual(before);
  await db.deleteDatabase();
});
it("rejects a reused group ID instead of merging two transactions", async () => {
  const db = await createDatabase(options);
  const rows = db.collection("rows");
  await rows.insert({ id: "first" });
  const original = await db.outbox.list();
  const mock = vi
    .spyOn(crypto, "randomUUID")
    .mockReturnValueOnce(
      original[0]!.id as ReturnType<typeof crypto.randomUUID>,
    );
  try {
    await expect(rows.insert({ id: "second" })).rejects.toMatchObject({
      code: "OUTBOX",
    });
  } finally {
    mock.mockRestore();
  }
  expect(await rows.count()).toBe(1);
  expect(await db.outbox.list()).toEqual(original);
  await db.deleteDatabase();
});
it("preserves a permission failure as a cause", async () => {
  const cause = new DOMException("Denied", "SecurityError");
  const mock = vi.spyOn(indexedDB, "open").mockImplementation(() => {
    throw cause;
  });
  try {
    await expect(createDatabase(options)).rejects.toMatchObject({
      code: "STORAGE",
      cause,
    });
  } finally {
    mock.mockRestore();
  }
});
