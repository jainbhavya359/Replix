import { ReplixError, ValidationError } from "./errors.js";
import type { StoredEntry, Journal, SyncJournal } from "./outbox.js";
import { document, record, type Definition, type Document } from "./schema.js";
import type { Store } from "./storage.js";

type Identity = { collection: string; documentId: string };
export function key(row: Identity) {
  // JSON tuples keep identifiers containing separators distinct.
  return "revision:" + JSON.stringify([row.collection, row.documentId]);
}
export function reviewKey(row: Identity) {
  return "review:" + key(row);
}

export interface Conflict extends Identity {
  id: string;
  groupId: string;
  mutationId: string;
  pendingIds: string[];
  version: number;
  kind: "fields" | "remoteDelete" | "localDelete" | "duplicate";
  fields: string[];
  base: Document | null;
  local: Document | null;
  remote: Document | null;
  /** For a chain, remote may also include earlier pending edits. */
  server: Document | null;
}
export type Resolution =
  | "discardKey"
  | "confirmDelete"
  | { fields: Record<string, "local" | "remote"> };

// Keep a separate draft for delivery. Original captured values remain inspectable.
interface Draft {
  base: Document | null;
  intent: Document | null;
  value: Document | null;
}
export async function draft(
  log: SyncJournal,
  row: { id: string; before?: Document; value: Document | null },
): Promise<Draft> {
  return (
    (await log.read<Draft>("draft:" + row.id)) ?? {
      base: row.before ?? null,
      intent: row.value,
      value: row.value,
    }
  );
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(
      (k) => Object.hasOwn(right, k) && equal(left[k], right[k]),
    )
  );
}

// Absence differs from null. Nested objects and ordered arrays each occupy one field.
function merge(
  base: Document,
  local: Document,
  remote: Document,
  choice?: Resolution,
) {
  const result = { ...remote };
  const disputed: string[] = [];
  for (const name of new Set([
    ...Object.keys(base),
    ...Object.keys(local),
    ...Object.keys(remote),
  ])) {
    if (equal(local[name], base[name]) || equal(local[name], remote[name]))
      continue;
    if (!equal(remote[name], base[name])) {
      disputed.push(name);
      if (typeof choice !== "object" || choice?.fields?.[name] !== "local")
        continue;
    }
    if (Object.hasOwn(local, name)) result[name] = local[name];
    else delete result[name];
  }
  if (choice !== undefined) {
    record(choice);
    record(choice.fields);
    const picks = choice.fields;
    if (
      Object.keys(choice).length !== 1 ||
      Object.keys(picks).length !== disputed.length ||
      !disputed.every(
        (name) => picks[name] === "local" || picks[name] === "remote",
      )
    )
      throw new ValidationError("Choose one side for every disputed field");
  }
  return { result, disputed };
}

export async function reviews(log: SyncJournal, pending: StoredEntry[]) {
  const found: Conflict[] = [];
  for (const name of new Set(pending.map(reviewKey))) {
    const issue = await log.read<Conflict>(name);
    if (issue) found.push(issue);
  }
  return found;
}

async function show(store: Store, id: string, value: Document | null) {
  if (value === null) await store.remove(id);
  else await store.put(value);
}

// Replay each edit on the new value in queue order. Once one needs review, later
// edits keep their original bases until that earlier decision is settled.
export async function rebase(
  log: Journal,
  store: Store,
  def: Definition,
  rows: StoredEntry[],
  version: number,
  server: Document | null,
  decision?: { issue: Conflict; choice: Resolution },
) {
  const first = rows[0]!;
  let remote = server;
  for (const row of rows) {
    const { base, intent: local } = await draft(log, row);
    const choice =
      decision?.issue.mutationId === row.id ? decision.choice : undefined;
    let value: Document | null = null;
    let kind: Conflict["kind"] | undefined;
    let fields: string[] = [];
    if (!remote) kind = "remoteDelete";
    else if (row.operation === "insert") kind = "duplicate";
    else if (row.operation === "delete") {
      if (choice !== undefined && choice !== "confirmDelete")
        throw new ValidationError("Confirm the deletion explicitly");
      if (choice === undefined) kind = "localDelete";
    } else {
      if (!base || !local)
        throw new ReplixError("SYNC_BASE", "Missing edit history");
      const merged = merge(base, local, remote, choice);
      fields = merged.disputed;
      if (fields.length && choice === undefined) kind = "fields";
      else value = document(merged.result, def);
    }
    if (kind) {
      if (choice !== undefined)
        throw new ValidationError(
          "This conflict cannot restore or replace the server record",
        );
      const issue: Conflict = {
        id: log.newId(),
        groupId: row.groupId,
        mutationId: row.id,
        pendingIds: rows.map((item) => item.id),
        collection: row.collection,
        documentId: row.documentId,
        version,
        kind,
        fields,
        base,
        local,
        remote,
        server,
      };
      await log.save(reviewKey(row), issue);
      // Hide a remotely deleted row immediately. Its local candidate stays in review.
      if (server === null) await store.remove(row.documentId);
      return;
    }
    // An intermediate server value can coincidentally equal our edit. Keep its
    // original intent across further pages until an explicit decision changes it.
    const proposed: Draft =
      choice === undefined
        ? { base, intent: local, value }
        : { base: remote, intent: value, value };
    await log.save("draft:" + row.id, proposed);
    remote = value;
  }
  await show(store, first.documentId, remote);
  await log.save(reviewKey(first), null);
}

export async function resolveReview(
  log: Journal,
  store: Store,
  def: Definition,
  pending: StoredEntry[],
  issue: Conflict,
  choice: Resolution,
) {
  const rows = pending.filter((row) => key(row) === key(issue));
  if (choice === "discardKey") {
    // Never split a transaction or pretend a cancelled parent has a receipt.
    const groups = new Set(rows.map((row) => row.groupId));
    for (const row of pending) {
      if (
        key(row) !== key(issue) &&
        (groups.has(row.groupId) || row.dependsOn.some((id) => groups.has(id)))
      )
        throw new ReplixError(
          "DEPENDENCY",
          "Cannot discard part of a group or a required parent",
        );
    }
    for (const id of groups) await log.cancel(id);
    await show(store, issue.documentId, issue.server);
    await log.save(reviewKey(issue), null);
  } else {
    await rebase(log, store, def, rows, issue.version, issue.server, {
      issue,
      choice,
    });
  }
  await log.save("decision:" + issue.id, { issue, choice });
}
