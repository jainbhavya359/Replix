import { ReplixError } from "@replix/core";
import type { Schema } from "@replix/core";

const version = 2;
const meta = "_replix";
export const outbox = "_outbox";
export const tableName = (key: string) => "records_" + key;
export const mismatch = () =>
  new ReplixError(
    "SCHEMA",
    "Incompatible local schema. Use the original schema or migrate explicitly.",
  );

// A matching signature alone cannot prove that every physical index is present.
function verifyLayout(tx: IDBTransaction, schema: Schema, withOutbox: boolean) {
  const expected = Object.keys(schema).length + (withOutbox ? 2 : 1);
  if (tx.db.objectStoreNames.length !== expected) throw mismatch();
  const metadata = tx.objectStore(meta);
  if (
    metadata.keyPath !== null ||
    metadata.autoIncrement ||
    metadata.indexNames.length
  )
    throw mismatch();
  for (const [name, def] of Object.entries(schema)) {
    const store = tx.objectStore(tableName(name));
    const fields = def.indexes ?? [];
    if (
      store.keyPath !== "id" ||
      store.autoIncrement ||
      store.indexNames.length !== fields.length
    )
      throw mismatch();
    for (const key of fields) {
      const index = store.index(key);
      if (index.keyPath !== key || index.multiEntry || index.unique)
        throw mismatch();
    }
  }
  if (withOutbox) {
    const store = tx.objectStore(outbox);
    if (
      store.keyPath !== "sequence" ||
      !store.autoIncrement ||
      store.indexNames.length !== 3
    )
      throw mismatch();
    for (const [name, key] of Object.entries(outboxIndexes)) {
      const index = store.index(name);
      if (
        JSON.stringify(index.keyPath) !== JSON.stringify(key) ||
        index.unique !== (name === "id") ||
        index.multiEntry
      )
        throw mismatch();
    }
  }
}

export const byRecord = "[collection+documentId]";
const outboxIndexes = {
  id: "id",
  groupId: "groupId",
  [byRecord]: ["collection", "documentId"],
};
function createOutbox(db: IDBDatabase) {
  // The browser allocates an ordered key under the same write lock as the records.
  const store = db.createObjectStore(outbox, {
    keyPath: "sequence",
    autoIncrement: true,
  });
  for (const [name, key] of Object.entries(outboxIndexes))
    store.createIndex(name, key, { unique: name === "id" });
}

export function initialize(
  name: string,
  schema: Schema,
  signature: string,
  blocked: () => void,
) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(name, version);
    let incompatible = false;
    request.onblocked = blocked;
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction!;
      function refuse() {
        incompatible = true;
        tx.abort();
      }
      if (event.oldVersion === 0) {
        db.createObjectStore(meta).add(signature, "schema");
        for (const [name, def] of Object.entries(schema)) {
          const store = db.createObjectStore(tableName(name), {
            keyPath: "id",
          });
          for (const field of def.indexes ?? [])
            store.createIndex(field, field);
        }
        createOutbox(db);
        return;
      }
      // A v1 database already has records. Check its original layout and signature
      // inside the upgrade transaction. Aborting also rolls back the version bump.
      try {
        verifyLayout(tx, schema, false);
        const old = tx.objectStore(meta).get("schema");
        old.onsuccess = () => {
          if (old.result !== signature) refuse();
          else createOutbox(db); // Historical rows have no known upload intent.
        };
      } catch {
        refuse();
      }
    };
    request.onerror = () =>
      reject(
        incompatible || request.error?.name === "VersionError"
          ? mismatch()
          : request.error,
      );
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
}

export function verifyDatabase(db: IDBDatabase, schema: Schema) {
  try {
    if (db.version !== version) throw mismatch();
    verifyLayout(db.transaction([...db.objectStoreNames]), schema, true);
  } catch {
    throw mismatch();
  }
}
export { meta };
