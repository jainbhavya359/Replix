import { ReplixError, ValidationError, failure } from "./errors.js";
import { record, snapshot, validId } from "./schema.js";
import type { Document } from "./schema.js";
import type { Connection, Store } from "./storage.js";

export type TransactionOptions = { readonly dependsOn?: readonly string[] };
export type Mutation = {
  readonly id: string;
  readonly collection: string;
  readonly documentId: string;
  /** Number of prior local mutations of this key, including deletes. */
  readonly localBaseVersion: number;
  /** Captured locally. The prepared request resolves the authoritative base separately. */
  readonly serverBaseVersion: null;
} & (
  | { readonly operation: "insert" | "update"; readonly value: Document }
  | { readonly operation: "delete"; readonly value: null }
);

export interface MutationGroup {
  readonly id: string;
  readonly sequence: number;
  readonly dependsOn: readonly string[];
  readonly mutations: readonly Mutation[];
}
export interface Outbox {
  list(): Promise<readonly MutationGroup[]>;
  get(groupId: string): Promise<MutationGroup | undefined>;
}

// One physical row per operation keeps a batch append linear in its payload size.
// The first sequence in a group is its sort key. It need not be consecutive.
export type Entry = Mutation & { groupId: string; dependsOn: string[] };
export type StoredEntry = Entry & { sequence: number; accepted?: true };
export interface SyncJournal {
  pending(): Promise<StoredEntry[]>;
  accept(groupId: string): Promise<void>;
  read<T>(key: string): Promise<T | undefined>;
  save(key: string, value: unknown): Promise<void>;
}
export interface Journal extends SyncJournal {
  newId(): string;
  hasGroup(id: string): Promise<boolean>;
  last(
    collection: string,
    documentId: string,
  ): Promise<StoredEntry | undefined>;
  append(entry: Entry): Promise<void>;
  abort(error: ReplixError): void;
}

export function dependencies(options: TransactionOptions) {
  const input = snapshot(options);
  record(input);
  if (Object.keys(input).some((key) => key !== "dependsOn"))
    throw new ValidationError("Unknown transaction option");
  if (!Object.hasOwn(input, "dependsOn")) return [];
  const ids = input.dependsOn;
  if (!Array.isArray(ids)) throw new ValidationError("Expected dependency IDs");
  for (const id of ids) validId(id);
  return [...new Set<string>(ids)];
}

export async function startGroup(journal: Journal, dependsOn: string[]) {
  // Only earlier groups can be parents. This rules out cycles without a graph traversal.
  for (const id of dependsOn) {
    if (!(await journal.hasGroup(id)))
      throw new ReplixError("DEPENDENCY", "Unknown local dependency");
  }
  const groupId = journal.newId();
  let first = true;
  function track(collection: string, store: Store): Store {
    async function capture(
      documentId: string,
      change:
        | { operation: "insert" | "update"; value: Document }
        | { operation: "delete"; value: null },
    ) {
      try {
        // Reusing a group ID would silently merge independent transactions when
        // reading the log. All writers hold the same lock during this check.
        if (first && (await journal.hasGroup(groupId))) {
          throw new Error("Group ID already exists");
        }
        const previous = await journal.last(collection, documentId);
        // Save explicit edges once. Each new key can add a different automatic edge.
        const edges = new Set(first ? dependsOn : []);
        if (previous && previous.groupId !== groupId)
          edges.add(previous.groupId);
        await journal.append({
          id: journal.newId(),
          groupId,
          collection,
          documentId,
          ...change,
          localBaseVersion: previous ? previous.localBaseVersion + 1 : 0,
          serverBaseVersion: null,
          dependsOn: [...edges],
        });
        first = false;
      } catch (cause) {
        // The business request already ran. Abort immediately, even if user code
        // catches this error and waits long enough for IndexedDB to auto-commit.
        const error = new ReplixError(
          "OUTBOX",
          "Failed to record local mutation",
          cause,
        );
        journal.abort(error);
        throw error;
      }
    }
    return {
      get: (id) => store.get(id),
      read: (key) => store.read(key),
      count: () => store.count(),
      async add(row) {
        await store.add(row);
        await capture(row.id, { operation: "insert", value: row });
      },
      async put(row) {
        await store.put(row);
        await capture(row.id, { operation: "update", value: row });
      },
      async remove(id) {
        await store.remove(id);
        await capture(id, { operation: "delete", value: null });
      },
    };
  }
  return { groupId, track };
}

export function inspectOutbox(
  connection: Connection,
  ensureOpen: () => void,
): Outbox {
  async function read(id?: string) {
    ensureOpen();
    const entries = await connection.entries(id).catch((cause) => {
      throw failure(cause);
    });
    return groupEntries(entries);
  }
  return {
    list: () => read(),
    async get(id) {
      validId(id);
      return (await read(id))[0];
    },
  };
}
export function groupEntries(entries: StoredEntry[]): MutationGroup[] {
  // The adapter returns detached entries in sequence order. Map preserves first appearance.
  const groups = new Map<
    string,
    {
      id: string;
      sequence: number;
      parents: Set<string>;
      mutations: Mutation[];
    }
  >();
  for (const { groupId, sequence, dependsOn, ...mutation } of entries) {
    let group = groups.get(groupId);
    if (!group) {
      group = { id: groupId, sequence, parents: new Set(), mutations: [] };
      groups.set(groupId, group);
    }
    for (const parent of dependsOn) group.parents.add(parent);
    group.mutations.push(mutation);
  }
  return Array.from(groups.values(), ({ parents, ...group }) => ({
    ...group,
    dependsOn: [...parents],
  }));
}
