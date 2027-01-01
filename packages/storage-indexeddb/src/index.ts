import { Dexie } from "dexie";
import { ReplixError, TransactionError, failure } from "@replix/core";
import type {
  Storage,
  Document,
  Store,
  Connection,
  Journal,
  StoredEntry,
} from "@replix/core";
import {
  byRecord,
  initialize,
  meta,
  mismatch,
  outbox,
  tableName,
  verifyDatabase,
} from "./layout.js";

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
    async entries(groupId) {
      outside();
      const table = db.table<StoredEntry, number>(outbox);
      const entries =
        groupId === undefined
          ? table.toCollection()
          : table.where("groupId").equals(groupId);
      return entries.filter((row) => !row.accepted && !row.cancelled).toArray();
    },
    async run(names, mode, work) {
      outside();
      const tables = names.map(tableName);
      // Native scopes cannot grow after a transaction starts. All writers share
      // this store, so concurrent tabs also share one mutation order.
      if (mode === "rw") tables.push(outbox, meta);
      let aborted: ReplixError | undefined;
      try {
        return await db.transaction(mode, tables, async (tx) => {
          function resolve(key: string): Store {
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
          }
          if (mode === "r") return work(resolve);
          // Use the transaction's own table. Opening another connection here
          // would allow a business row to commit without its mutation.
          const log = tx.table<
            StoredEntry,
            number,
            Omit<StoredEntry, "sequence">
          >(outbox);
          // Metadata, the outbox and participating records share the transaction.
          // Prefix sync keys so the schema signature cannot be overwritten.
          const metadata = tx.table<unknown, string>(meta);
          const journal: Journal = {
            pending: () =>
              log.filter((row) => !row.accepted && !row.cancelled).toArray(),
            async cancel(groupId) {
              await log
                .where("groupId")
                .equals(groupId)
                .modify({ cancelled: true });
            },
            async accept(groupId) {
              await log
                .where("groupId")
                .equals(groupId)
                .modify({ accepted: true });
            },
            async read<T>(key: string) {
              return (await metadata.get("sync:" + key)) as T | undefined;
            },
            async save(key, value) {
              await metadata.put(value, "sync:" + key);
            },
            newId: () => crypto.randomUUID(),
            hasGroup: async (id, includeCancelled = false) =>
              (await log
                .where("groupId")
                .equals(id)
                .filter((row) => includeCancelled || !row.cancelled)
                .count()) > 0,
            // Equal compound keys tie on native sequence, so last() also finds
            // deletions after the corresponding business row has disappeared.
            last: (collection, id) =>
              log.where(byRecord).equals([collection, id]).last(),
            async append(entry) {
              await log.add(entry);
            },
            abort(error) {
              aborted = error;
              tx.abort();
            },
          };
          return work(resolve, journal);
        });
      } catch (error) {
        throw aborted ?? translate(error);
      }
    },
  };
}
export function indexedDBStorage(): Storage {
  return {
    async open(name, schema, signature, blocked) {
      outside();
      const physical = "replix:" + name;
      await initialize(physical, schema, signature, blocked);
      const db = new Dexie(physical, { autoOpen: false });
      db.on("versionchange", () => {
        db.close();
        return false;
      });
      try {
        await db.open();
        verifyDatabase(db.backendDB(), schema);
        if ((await db.table(meta).get("schema")) !== signature)
          throw mismatch();
        return connect(db);
      } catch (error) {
        db.close();
        throw translate(error);
      }
    },
  };
}
