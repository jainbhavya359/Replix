import type { Commit, Receipt, Write, Page, Change } from "@replix/protocol";
import { ReplixError, failure } from "./errors.js";
import {
  groupEntries,
  type SyncJournal,
  type Journal,
  type StoredEntry,
  type MutationGroup,
} from "./outbox.js";
import {
  draft,
  key,
  rebase,
  resolveReview,
  reviews,
  reviewKey,
  type Conflict,
  type Resolution,
} from "./conflicts.js";
import { document, snapshot, type Schema, type Definition } from "./schema.js";
import type { Connection, Store } from "./storage.js";

export interface SyncStatus {
  checkpoint: string | null;
  pending: string[];
  prepared: string | null;
}

/** Trusted local half of synchronization. Each call is one short transaction. */
export interface Replication {
  status(scope: string): Promise<SyncStatus>;
  conflicts(scope: string): Promise<Conflict[]>;
  resolve(scope: string, id: string, choice: Resolution): Promise<void>;
  rejected(scope: string, request: Commit): Promise<boolean>;
  prepare(scope: string, groupId: string): Promise<Commit>;
  acknowledge(scope: string, receipt: Receipt): Promise<void>;
  apply(
    scope: string,
    after: string | null,
    page: Page,
    limit: number,
  ): Promise<{ checkpoint: string | null; received: number; hasMore: boolean }>;
}

type Revision = { version: number; deleted: boolean };

async function buildRequest(
  log: SyncJournal,
  group: MutationGroup,
): Promise<Commit> {
  for (const parent of group.dependsOn) {
    if (!(await log.read("receipt:" + parent)))
      throw new ReplixError("DEPENDENCY", "Parent has no receipt");
  }
  const mutations: Write[] = [];
  // Within a transaction a customer can be inserted and edited before any reply.
  // Predict only the next base inside this group. Persist revisions on receipt.
  const prior = new Map<string, Revision>();
  for (const row of group.mutations) {
    if (await log.read(reviewKey(row)))
      throw new ReplixError(
        "REVIEW",
        "Resolve pending conflicts before uploading",
      );
    const { id, collection, documentId, operation, value } = row;
    const identity = { id, collection, documentId };
    const current = prior.get(key(row)) ?? (await log.read<Revision>(key(row)));
    if (operation === "insert") {
      mutations.push({ ...identity, operation, baseVersion: null, value });
      prior.set(key(row), { version: 1, deleted: false });
    } else {
      if (!current || current.deleted)
        throw new ReplixError(
          "SYNC_BASE",
          "No live server revision for this edit",
        );
      const baseVersion = current.version;
      const proposed = (await draft(log, row)).value;
      if (operation === "update" && !proposed)
        throw new ReplixError("SYNC_BASE", "Missing proposed update");
      mutations.push(
        operation === "delete"
          ? { ...identity, operation, baseVersion, value: null }
          : { ...identity, operation, baseVersion, value: proposed! },
      );
      prior.set(key(row), {
        version: baseVersion + 1,
        deleted: operation === "delete",
      });
    }
  }
  return {
    protocol: 1,
    groupId: group.id,
    dependsOn: [...group.dependsOn],
    mutations,
  };
}

function check(ok: unknown): asserts ok {
  if (!ok)
    throw new ReplixError("SYNC_RESPONSE", "Invalid synchronization response");
}
function identifier(value: unknown) {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 128 &&
    !/[\uD800-\uDFFF]/u.test(value) &&
    !value.includes(String.fromCharCode(0))
  );
}
function fields(input: unknown, names: string[]) {
  check(
    input &&
      typeof input === "object" &&
      !Array.isArray(input) &&
      Object.keys(input).length === names.length &&
      names.every((name) => Object.hasOwn(input, name)),
  );
}

// TypeScript cannot check incoming JSON. Detach it before the first async wait.
function decode<T>(input: T, validate: (value: T) => void): T {
  try {
    const copy = snapshot(input) as T;
    validate(copy);
    return copy;
  } catch {
    throw new ReplixError("SYNC_RESPONSE", "Invalid synchronization response");
  }
}

function validatePage(
  page: Page,
  schema: Schema,
  after: string | null,
  limit: number,
) {
  fields(page, ["protocol", "next", "groups", "hasMore"]);
  check(
    page.protocol === 1 &&
      Array.isArray(page.groups) &&
      typeof page.hasMore === "boolean",
  );
  check(
    Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 100 &&
      page.groups.length <= limit,
  );
  if (!page.groups.length) check(!page.hasMore && page.next === after);
  else
    check(
      identifier(page.next) &&
        page.next !== after &&
        (!page.hasMore || page.groups.length === limit),
    );
  const groups = new Set<string>();
  for (const group of page.groups) {
    fields(group, ["groupId", "changes"]);
    check(identifier(group.groupId) && !groups.has(group.groupId));
    groups.add(group.groupId);
    check(
      Array.isArray(group.changes) &&
        group.changes.length > 0 &&
        group.changes.length <= 100,
    );
    const ids = new Set<string>();
    for (const change of group.changes) {
      fields(change, [
        "id",
        "collection",
        "documentId",
        "version",
        "operation",
        "value",
      ]);
      const { id, collection, documentId, version, operation, value } = change;
      check(
        identifier(id) &&
          !ids.has(id) &&
          identifier(documentId) &&
          identifier(collection) &&
          Object.hasOwn(schema, collection),
      );
      ids.add(id);
      check(
        Number.isSafeInteger(version) &&
          version > 0 &&
          (version === 1) === (operation === "insert"),
      );
      if (operation === "delete") check(value === null);
      else {
        check(operation === "insert" || operation === "update");
        check(document(value, schema[collection]!).id === documentId);
      }
    }
  }
}

async function applyChange(
  log: Journal,
  store: Store,
  pending: Map<string, StoredEntry[]>,
  prepared: Set<string>,
  def: Definition,
  change: Change,
) {
  const name = key(change);
  const current = await log.read<Revision>(name);
  // A receipt may put this key ahead of the feed, even with a newer local edit.
  if (current && current.version >= change.version) return;
  const rows = pending.get(name);
  // A missing reply can mean the server already accepted this exact attempt.
  // A pull cannot rewrite it until a receipt or definitive rejection arrives.
  if (
    prepared.has(name) ||
    (rows && !def.policy) ||
    (!rows && !current && (await store.get(change.documentId)))
  ) {
    throw new ReplixError("SYNC_PENDING", "Remote change overlaps local work");
  }
  check(!current?.deleted && change.version === (current?.version ?? 0) + 1);
  check(def.policy !== "appendOnly" || change.operation === "insert");
  // Raw stores bypass startGroup, so remote writes cannot echo into the outbox.
  if (rows) await rebase(log, store, def, rows, change.version, change.value);
  else if (change.value === null) await store.remove(change.documentId);
  else await store.put(change.value);
  await log.save(name, {
    version: change.version,
    deleted: change.operation === "delete",
    ...(def.policy ? { value: change.value } : {}),
  });
}

export function replication(
  connection: Connection,
  schema: Schema,
  ensureOpen: () => void,
): Replication {
  async function run<T>(
    scope: string,
    names: string[],
    work: (log: Journal, store: (name: string) => Store) => Promise<T>,
  ) {
    ensureOpen();
    return connection
      .run(names, "rw", async (store, log) => {
        if (!log) throw new ReplixError("OUTBOX", "Missing journal");
        const binding = await log.read<string>("scope");
        if (
          typeof scope !== "string" ||
          !scope.trim() ||
          (binding !== undefined && binding !== scope)
        )
          throw new ReplixError(
            "SYNC_SCOPE",
            "Database belongs to another sync scope",
          );
        if (binding === undefined) await log.save("scope", scope);
        return work(log, store);
      })
      .catch((error) => {
        throw failure(error);
      });
  }
  async function checkpoint(log: SyncJournal) {
    return (await log.read<string>("checkpoint")) ?? null;
  }
  return {
    status: (scope) =>
      run(scope, [], async (log) => ({
        checkpoint: await checkpoint(log),
        pending: [
          ...new Set((await log.pending()).map((entry) => entry.groupId)),
        ],
        prepared: (await log.read<Commit>("prepared"))?.groupId ?? null,
      })),
    conflicts: (scope) =>
      run(scope, [], async (log) => reviews(log, await log.pending())),
    async resolve(scope, id, input) {
      const choice = snapshot(input) as Resolution;
      await run(scope, Object.keys(schema), async (log, store) => {
        const pending = await log.pending();
        const issue = (await reviews(log, pending)).find(
          (item) => item.id === id,
        );
        if (!issue) throw new ReplixError("SYNC_STALE", "Review has changed");
        await resolveReview(
          log,
          store(issue.collection),
          schema[issue.collection]!,
          pending,
          issue,
          choice,
        );
      });
    },
    rejected: (scope, request) =>
      run(scope, [], async (log) => {
        const saved = await log.read<Commit>("prepared");
        if (!saved || JSON.stringify(saved) !== JSON.stringify(request))
          throw new ReplixError("SYNC_STALE", "Prepared upload changed");
        if (!saved.mutations.some((row) => schema[row.collection]?.policy))
          return false;
        // No receipt exists for a rejected group. The original entries remain pending.
        await log.save("prepared", null);
        return true;
      }),
    prepare: (scope, groupId) =>
      run(scope, [], async (log) => {
        const saved = await log.read<Commit>("prepared");
        if (saved?.groupId === groupId) return saved;
        const group = groupEntries(await log.pending())[0];
        if (saved || !group || group.id !== groupId)
          throw new ReplixError("SYNC_STALE", "Pending group changed");
        const request = await buildRequest(log, group);
        await log.save("prepared", request);
        return request;
      }),
    async acknowledge(scope, response) {
      const receipt = decode(response, (value) => {
        fields(value, ["protocol", "groupId", "results"]);
        check(value.protocol === 1 && Array.isArray(value.results));
      });
      await run(scope, [], async (log) => {
        const request = await log.read<Commit>("prepared");
        if (!request) throw new ReplixError("SYNC_STALE", "No prepared upload");
        check(
          receipt.groupId === request.groupId &&
            receipt.results.length === request.mutations.length,
        );
        for (const [i, row] of request.mutations.entries()) {
          const result = receipt.results[i]!;
          fields(result, ["id", "version"]);
          check(
            result.id === row.id &&
              result.version === (row.baseVersion ?? 0) + 1,
          );
          await log.save(key(row), {
            version: result.version,
            deleted: row.operation === "delete",
            ...(schema[row.collection]?.policy ? { value: row.value } : {}),
          });
        }
        await log.save("receipt:" + receipt.groupId, receipt);
        await log.accept(receipt.groupId);
        await log.save("prepared", null);
      });
    },
    async apply(scope, after, response, limit) {
      const page = decode(response, (value) =>
        validatePage(value, schema, after, limit),
      );
      return run(scope, Object.keys(schema), async (log, store) => {
        if ((await checkpoint(log)) !== after)
          throw new ReplixError(
            "SYNC_STALE",
            "Checkpoint changed during download",
          );
        const pending = new Map<string, StoredEntry[]>();
        for (const row of await log.pending()) {
          const name = key(row);
          const list = pending.get(name) ?? [];
          list.push(row);
          pending.set(name, list);
        }
        const prepared = new Set(
          (await log.read<Commit>("prepared"))?.mutations.map(key),
        );
        for (const group of page.groups) {
          for (const change of group.changes)
            await applyChange(
              log,
              store(change.collection),
              pending,
              prepared,
              schema[change.collection]!,
              change,
            );
        }
        // This last write commits or rolls back together with every record above.
        if (page.groups.length) await log.save("checkpoint", page.next);
        return {
          checkpoint: page.next,
          received: page.groups.length,
          hasMore: page.hasMore,
        };
      });
    },
  };
}
