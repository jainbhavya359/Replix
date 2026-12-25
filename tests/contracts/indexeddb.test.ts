import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import { createDatabase } from "@replix/core";
import { contract } from "./suite.js";
const storage = indexedDBStorage();
contract("IndexedDB", storage);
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
