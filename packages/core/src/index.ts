import {
  ReplixError,
  TransactionError,
  ValidationError,
  failure,
} from "./errors.js";
import {
  document,
  inspectSchema,
  query,
  record,
  snapshot,
  validId,
} from "./schema.js";
import type { Definition, Filter, Row, Schema } from "./schema.js";
import type { Storage, Store } from "./storage.js";
import { dependencies, inspectOutbox, startGroup } from "./outbox.js";
import type { Outbox, TransactionOptions } from "./outbox.js";
import { replication, type Replication } from "./replication.js";
export type * from "./replication.js";
export type * from "./outbox.js";
export type { Conflict, Resolution } from "./conflicts.js";
export { stockMovements, reconcileStock, type StockMovement } from "./stock.js";
export * from "./errors.js";
export type * from "./schema.js";
export type * from "./storage.js";

/** Share the same runtime rules with trusted backend code without opening local storage. */
export function createDocumentValidator(schema: Schema) {
  const checked = inspectSchema(schema).schema;
  return (collection: string, value: unknown) => {
    if (!Object.hasOwn(checked, collection))
      throw new ValidationError("Unknown collection");
    return document(snapshot(value), checked[collection]!);
  };
}

export interface Collection<T> {
  insert(row: T): Promise<T>;
  insertMany(rows: readonly T[]): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  find(filter: Filter<T>): Promise<T[]>;
  findAll(): Promise<T[]>;
  update(
    id: string,
    patch: Partial<Omit<T, "id">> & { id?: never },
  ): Promise<T>;
  delete(id: string): Promise<boolean>;
  count(): Promise<number>;
}
type Name<S> = Extract<keyof S, string>;
type Scope<S extends Schema, N extends Name<S>> = {
  collection<K extends N>(name: K): Collection<Row<S[K]>>;
};
export interface Database<S extends Schema> extends Scope<S, Name<S>> {
  readonly name: string;
  readonly outbox: Outbox;
  readonly replication: Replication;
  readonly engine: string;
  readonly version: number;
  isOpen(): boolean;
  close(): void;
  deleteDatabase(): Promise<void>;
  transaction<K extends Name<S>, T>(
    names: readonly K[],
    work: (tx: Scope<S, K> & { readonly groupId: string }) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T>;
}
export type Diagnostic = {
  operation: string;
  collection?: string;
  elapsedMs: number;
  path?: "index" | "scan";
  outcome: "completed" | "committed" | "provisional" | "failed" | "blocked";
  code?: ReplixError["code"];
};
type Options<S extends Schema> = {
  name: string;
  storage: Storage;
  schema: S;
  onDiagnostic?: (event: Diagnostic) => void;
};
type Session = {
  store: (name: string) => Store;
  active: boolean;
  tail: Promise<void>;
  error?: ReplixError;
};

export async function createDatabase<const S extends Schema>({
  name,
  storage,
  schema: input,
  onDiagnostic,
}: Options<S>): Promise<Database<S>> {
  if (
    typeof name !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(name)
  )
    throw new ValidationError("Invalid database name");
  const { schema, signature } = inspectSchema(input);
  const opening = Date.now();
  const connection = await storage
    .open(name, schema, signature, () =>
      emit({
        operation: "open",
        elapsedMs: Date.now() - opening,
        outcome: "blocked",
      }),
    )
    .catch((e) => {
      throw failure(e);
    });
  function ensureOpen() {
    if (!connection.isOpen())
      throw new ReplixError("CLOSED", "Database is closed");
  }
  function definition(key: string): Definition {
    if (typeof key !== "string" || !Object.hasOwn(schema, key))
      throw new ReplixError("COLLECTION", "Unknown collection");
    return schema[key]!;
  }
  function emit(event: Diagnostic) {
    try {
      if (onDiagnostic)
        void Promise.resolve(onDiagnostic(event)).catch(() => {});
    } catch {
      /* Observers never participate in writes. */
    }
  }
  function collection<K extends Name<S>>(
    key: K,
    session?: Session,
  ): Collection<Row<S[K]>> {
    const def = definition(key);
    type T = Row<S[K]>;
    async function run<R>(
      operation: string,
      mode: "r" | "rw",
      input: unknown,
      work: (store: Store, value: unknown, event: Diagnostic) => Promise<R>,
    ): Promise<R> {
      const start = Date.now();
      const event: Diagnostic = {
        operation,
        collection: key,
        elapsedMs: 0,
        outcome: "failed",
      };
      try {
        if (session && !session.active)
          throw new TransactionError("Expired scope");
        ensureOpen();
        const value = snapshot(input);
        let result: R;
        if (session) {
          // Preserve call order even if the caller starts several scoped requests
          // with Promise.all. A later write must see the earlier mutation's revision.
          const request = session.tail.then(() => {
            if (session.error) throw session.error;
            return work(session.store(key), value, event);
          });
          session.tail = request.then(
            () => {},
            (error) => {
              session.error ??= failure(error);
            },
          );
          result = await request;
        } else {
          result = await connection.run([key], mode, async (store, journal) => {
            if (mode === "r") return work(store(key), value, event);
            if (!journal)
              throw new TransactionError("Write scope requires an outbox");
            const group = await startGroup(journal, []);
            return work(
              group.track(key, store(key), schema[key]!.policy),
              value,
              event,
            );
          });
        }
        event.outcome = session
          ? "provisional"
          : mode === "r"
            ? "completed"
            : "committed";
        return result;
      } catch (cause) {
        const error = failure(cause);
        if (session) session.error ??= error;
        event.code = error.code;
        throw error;
      } finally {
        event.elapsedMs = Date.now() - start;
        emit(event);
      }
    }
    function find(filter: unknown, operation: string) {
      return run(operation, "r", filter, async (store, value, event) => {
        const lookup = query(value, def);
        event.path = lookup ? "index" : "scan";
        const predicates = Object.entries(value as object);
        const rows = await store.read(lookup);
        return rows
          .filter((row) => predicates.every(([field, v]) => row[field] === v))
          .map((row) => document(row, def) as T);
      });
    }
    return {
      insert: (row) =>
        run("insert", "rw", row, async (store, value) => {
          const item = document(value, def);
          await store.add(item);
          return item as T;
        }),
      insertMany: (rows) =>
        run("insertMany", "rw", rows, async (store, value) => {
          if (!Array.isArray(value)) throw new ValidationError();
          const items = value.map((row) => document(row, def));
          for (const item of items) await store.add(item);
          return items as T[];
        }),
      get: (id) =>
        run("get", "r", id, async (store, value) => {
          validId(value);
          const row = await store.get(value);
          return row === undefined ? undefined : (document(row, def) as T);
        }),
      find: (filter) => find(filter, "find"),
      findAll: () => find({}, "findAll"),
      update: (id, patch) =>
        run("update", "rw", [id, patch], async (store, value) => {
          const [key, changes] = value as unknown[];
          validId(key);
          record(changes);
          if ("id" in changes) throw new ValidationError("Cannot patch id");
          const old = await store.get(key);
          if (old === undefined)
            throw new ReplixError("MISSING", "Document does not exist");
          // A patch may omit required fields. Validate the merged row and queue
          // the same complete value that will be read back from the database.
          const next = document({ ...old, ...changes }, def);
          await store.put(next);
          return next as T;
        }),
      delete: (id) =>
        run("delete", "rw", id, async (store, value) => {
          validId(value);
          if ((await store.get(value)) === undefined) return false;
          await store.remove(value);
          return true;
        }),
      count: () => run("count", "r", null, (store) => store.count()),
    };
  }
  return {
    name,
    outbox: inspectOutbox(connection, ensureOpen),
    replication: replication(connection, schema, ensureOpen),
    engine: connection.engine,
    version: connection.version,
    isOpen: () => connection.isOpen(),
    close: () => connection.close(),
    collection: (key) => collection(key),
    async deleteDatabase() {
      ensureOpen();
      const start = Date.now();
      await connection
        .destroy(() =>
          emit({
            operation: "deleteDatabase",
            elapsedMs: Date.now() - start,
            outcome: "blocked",
          }),
        )
        .catch((e) => {
          throw failure(e);
        });
    },
    async transaction(names, work, options = {}) {
      const start = Date.now();
      const event: Diagnostic = {
        operation: "transaction",
        elapsedMs: 0,
        outcome: "failed",
      };
      try {
        ensureOpen();
        if (
          !Array.isArray(names) ||
          !names.length ||
          new Set(names).size !== names.length
        )
          throw new TransactionError("Invalid scope");
        const scope = new Set<string>(names);
        scope.forEach(definition);
        const parents = dependencies(options);
        const result = await connection.run(
          [...scope],
          "rw",
          async (store, journal) => {
            if (!journal)
              throw new TransactionError("Write scope requires an outbox");
            const group = await startGroup(journal, parents);
            // Every collection in this callback shares the same group ID.
            const session: Session = {
              store: (key) => group.track(key, store(key), schema[key]!.policy),
              active: true,
              tail: Promise.resolve(),
            };
            try {
              const result = await work({
                groupId: group.groupId,
                collection: (key) => {
                  if (!session.active || !scope.has(key)) {
                    const error = new TransactionError(
                      "Expired or undeclared scope",
                    );
                    session.error ??= error;
                    throw error;
                  }
                  return collection(key, session);
                },
              });
              await session.tail;
              if (session.error) throw session.error;
              return result;
            } catch (error) {
              throw error instanceof ReplixError
                ? error
                : new TransactionError("Callback failed", error);
            } finally {
              session.active = false;
            }
          },
        );
        event.outcome = "committed";
        return result;
      } catch (cause) {
        const error = failure(cause);
        event.code = error.code;
        throw error;
      } finally {
        event.elapsedMs = Date.now() - start;
        emit(event);
      }
    },
  };
}
