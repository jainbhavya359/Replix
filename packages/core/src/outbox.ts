import { ReplixError, ValidationError, failure } from "./errors.js";
import { record, snapshot, validId } from "./schema.js";
import { key, reviewKey } from "./conflicts.js";
import type { Document, Definition } from "./schema.js";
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
  /** Before-image of an edit in a collection with a field policy. */
  readonly before?: Document;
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
export type StoredEntry = Entry & {
  sequence: number;
  accepted?: true;
  cancelled?: true;
};
export interface SyncJournal {
  pending(): Promise<StoredEntry[]>;
  cancel(groupId: string): Promise<void>;
  accept(groupId: string): Promise<void>;
  read<T>(key: string): Promise<T | undefined>;
  save(key: string, value: unknown): Promise<void>;
}
export interface Journal extends SyncJournal {
  newId(): string;
  hasGroup(id: string, includeCancelled?: boolean): Promise<boolean>;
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
  function track(
    collection: string,
    store: Store,
    policy: Definition["policy"],
  ): Store {
    async function guard(documentId: string, insert: boolean) {
      if (!policy) return;
      if (!insert && policy === "appendOnly")
        throw new ReplixError("APPEND_ONLY", "Only new records are allowed");
      const identity = { collection, documentId };
      if (await journal.read(reviewKey(identity)))
        throw new ReplixError("REVIEW", "Resolve the existing dispute first");
      if (insert) {
        const revision = await journal.read<{ deleted: boolean }>(
          key(identity),
        );
        const last = await journal.last(collection, documentId);
        if (
          revision?.deleted ||
          (last?.operation === "delete" && !last.cancelled)
        )
          throw new ReplixError("DELETED", "Deleted IDs cannot be reused");
      }
    }
    async function capture(
      documentId: string,
      change:
        | { operation: "insert" | "update"; value: Document }
        | { operation: "delete"; value: null },
      before?: Document,
    ) {
      try {
        // Reusing a group ID would silently merge independent transactions when
        // reading the log. All writers hold the same lock during this check.
        if (first && (await journal.hasGroup(groupId, true))) {
          throw new Error("Group ID already exists");
        }
        const previous = await journal.last(collection, documentId);
        // Save explicit edges once. Each new key can add a different automatic edge.
        const edges = new Set(first ? dependsOn : []);
        if (previous && !previous.cancelled && previous.groupId !== groupId)
          edges.add(previous.groupId);
        await journal.append({
          id: journal.newId(),
          groupId,
          collection,
          documentId,
          ...change,
          ...(before ? { before } : {}),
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
        await guard(row.id, true);
        await store.add(row);
        await capture(row.id, { operation: "insert", value: row });
      },
      async put(row) {
        await guard(row.id, false);
        const before = policy ? await store.get(row.id) : undefined;
        await store.put(row);
        await capture(row.id, { operation: "update", value: row }, before);
      },
      async remove(id) {
        await guard(id, false);
        const before = policy ? await store.get(id) : undefined;
        await store.remove(id);
        await capture(id, { operation: "delete", value: null }, before);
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
