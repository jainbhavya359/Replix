import { Dexie } from "dexie";
import { ReplixError, TransactionError, failure } from "@replix/core";
import type {
  Storage,
  Schema,
  Document,
  Store,
  Connection,
} from "@replix/core";

const meta = "_replix";
const tableName = (key: string) => "records_" + key;
const mismatch = () =>
  new ReplixError(
    "SCHEMA",
    "Incompatible local schema. Use the original schema or migrate explicitly.",
  );

// Open without requesting a version increase. Only a new database gets a layout.
function initialize(name: string, schema: Schema, signature: string) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore(meta).add(signature, "schema");
      for (const [key, def] of Object.entries(schema)) {
        const table = db.createObjectStore(tableName(key), { keyPath: "id" });
        for (const field of def.indexes ?? []) table.createIndex(field, field);
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.close();
      if (db.version !== 1) reject(mismatch());
      else resolve();
    };
  });
}
function translate(error: unknown) {
  if (error instanceof Error) {
    if (error.name === "ConstraintError")
      return new ReplixError("DUPLICATE", "Document ID already exists", error);
    if (
      [
        "PrematureCommitError",
        "TransactionInactiveError",
        "AbortError",
      ].includes(error.name)
    )
      return new TransactionError(
        "Transaction ended. Read back before retrying.",
        error,
      );
  }
  return failure(error);
}
function outside() {
  if (Dexie.currentTransaction)
    throw new TransactionError(
      "Use the supplied scope. Nested transactions are unsupported.",
    );
}
function connect(db: Dexie): Connection {
  return {
    engine: "Dexie / IndexedDB",
    version: db.backendDB().version,
    isOpen: () => db.isOpen(),
    close() {
      outside();
      db.close();
    },
    async destroy(blocked) {
      outside();
      db.close();
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase(db.name);
        request.onblocked = blocked;
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve();
      });
    },
    async run(names, mode, work) {
      outside();
      try {
        return await db.transaction(mode, names.map(tableName), async (tx) => {
          return work((key): Store => {
            if (!tx.active || Dexie.currentTransaction !== tx)
              throw new TransactionError("Transaction scope inactive");
            const table = tx.table<Document, string>(tableName(key));
            return {
              async add(row) {
                try {
                  await table.add(row);
                } catch (e) {
                  throw translate(e);
                }
              },
              get: (id) => table.get(id),
              read: (lookup) =>
                lookup
                  ? table.where(lookup.field).equals(lookup.key).toArray()
                  : table.toArray(),
              async put(row) {
                await table.put(row);
              },
              remove: (id) => table.delete(id),
              count: () => table.count(),
            };
          });
        });
      } catch (error) {
        throw translate(error);
      }
    },
  };
}
export function indexedDBStorage(): Storage {
  return {
    async open(name, schema, signature) {
      outside();
      const physical = "replix:" + name;
      await initialize(physical, schema, signature);
      const db = new Dexie(physical, { autoOpen: false });
      db.on("versionchange", () => {
        db.close();
        return false;
      });
      try {
        await db.open();
        if (
          db.backendDB().version !== 1 ||
          db.tables.length !== Object.keys(schema).length + 1 ||
          !db.tables.some((t) => t.name === meta) ||
          (await db.table(meta).get("schema")) !== signature
        )
          throw mismatch();
        for (const [key, def] of Object.entries(schema)) {
          const layout = db.tables.find(
            (t) => t.name === tableName(key),
          )?.schema;
          if (
            !layout ||
            layout.primKey.keyPath !== "id" ||
            layout.primKey.auto ||
            layout.indexes.length !== (def.indexes?.length ?? 0) ||
            layout.indexes.some(
              (i) =>
                i.unique ||
                i.multi ||
                i.keyPath !== i.name ||
                !def.indexes?.includes(i.name),
            )
          )
            throw mismatch();
        }
        return connect(db);
      } catch (error) {
        db.close();
        throw translate(error);
      }
    },
  };
}
