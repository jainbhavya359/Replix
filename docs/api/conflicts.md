# Conflict policies and deletion

[Run the demo](../../README.md) · [Working example](conflicts-example.ts) · [Walkthrough](../../learn/05-conflicts/README.md) · [Decision record](../decisions/phase-05.md)

## Opt in through the schema

```ts
import { stockMovements } from "@replix/core";

const counterSchema = {
  customers: {
    policy: "fields",
    fields: { name: "nonempty", city: "nonempty" },
  },
  movements: stockMovements,
} as const;
```

Use this definition with both `createDatabase` and `createHandler`. Keep the same signed-in account, read access and complete managed feed. Unspecified collections retain the strict Phase 4 overlap check. A policy participates in the schema signature. Existing unmodified schemas still open without migration. Changing a policy on an existing name fails with SCHEMA. Preserve that database and any pending work. For a new demo use a fresh name. There is no automatic migration of earlier records, receipts or queued writes.

| Policy       | Local behavior                                                         | Server behavior                                                           |
| ------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Omitted      | An overlapping pull fails with SYNC_PENDING                            | Conditional commits and reserved deleted IDs                              |
| `fields`     | Three-way comparison, pending drafts and durable review                | Same conditional commits, authorization and business rules                |
| `appendOnly` | Insert only. Repeated local IDs fail. Remote collisions require review | Effective grants exclude update and delete even when the host grants them |

## Understand a merge

The client stores the complete row before each field edit. For each top-level field it compares that base with the local intended value and incoming candidate. If the local field is unchanged, take the remote value. If both writers agree, keep the shared value. If only the local field changed, keep it. Otherwise preserve the disagreement. Missing and null are distinct. Arrays are ordered. Object property order is irrelevant. A nested object or array is a single choice. Replix validates the proposed document against the schema. The host must still enforce cross-field business rules.

Pending operations on a key are replayed in order. The outbox retains original values and IDs. Separate delivery drafts hold proposed values. The first dispute on each key stops replay for that key. Resolving it may expose another. The business row stays at the local value until review finishes, except that a server tombstone immediately hides it. Both the original operation and its conflict evidence remain inspectable. Other records in the page, evidence, revisions and cursor commit together. Strict overlaps and unconfirmed prepared requests still abort the page.

## Synchronize and review

```ts
// branch comes from openCounter in the executable example.
const { client } = branch;
try {
  await client.sync();
} catch (error) {
  if (!(error instanceof ReplixError && error.code === "REVIEW")) throw error;
}
const issues = await client.conflicts();
```

Import `ReplixError` from `@replix/core`. Also check `conflicts()` after a direct pull. An applied page can create reviews without failing. Review data contains business values. Restrict it to authorized users and keep it out of diagnostic logs.

- `await client.conflicts()` returns detached, active `Conflict` values for this scope. Each includes `id`, `kind`, `collection`, `documentId`, `groupId`, `mutationId`, `pendingIds` for this key, server `version`, `fields`, `base`, `local`, `remote` and `server`. The remote candidate can incorporate preceding pending edits. The server field holds the actual downloaded row or null.
- `await client.resolve(issue.id, {fields: {name: "local", city: "remote"}})` requires exactly one side per disputed field in a `fields` issue. Independent changes remain. A remote choice can still produce a conditional update and new version because the original group must earn its receipt.
- `await client.resolve(issue.id, "confirmDelete")` permits a reviewed `localDelete` against the current live server version. A later competing change creates a new review.
- `await client.resolve(issue.id, "discardKey")` explicitly retires **all pending operations on that key** and adopts its server value, including absence after deletion. Inspect `pendingIds` first. This is the only available choice for `remoteDelete` and `duplicate`. A mixed group or another pending key depending on a cancelled group fails with DEPENDENCY. Those disputes stay available for future recovery. Cancelled entries retain their history, cannot satisfy dependencies and have no fabricated receipts.
- Decisions apply locally. Read the review list again, then call `sync()` to deliver any remaining work. A changed or already used review ID fails with SYNC_STALE. Invalid choices fail with VALIDATION. REVIEW blocks edits to a disputed key and uploads touching it. DELETED prevents policy collections from reusing known deleted keys. APPEND_ONLY rejects changes to existing immutable rows.

A direct `push()` still reports CONFLICT. On an exact server rejection of a policy-enabled group the client releases that prepared attempt while retaining the original entries. Follow with `pull()` and review. A combined `sync()` performs one catch-up pull and one retry per such group. Counts include catch-up pages. A second race ends that pass. Unknown delivery outcomes retain the exact request for replay. A custom transport must only throw `new SyncError("CONFLICT")` for a definite conditional rejection. Newer changes to a prepared key cannot be consumed until the outcome is known.

## Stock movements

`stockMovements` defines an append-only collection indexed by `productId` with a nonblank product ID and `delta` of type `nonzeroInt`. This scalar accepts signed nonzero safe integers. Use a stable business ID for each movement. Corrections are additional movements. Two distinct IDs for one physical sale would count twice.

```ts
await branch.movements.insert({ id: "sale-101", productId: "pen", delta: -3 });
const stock = await branch.stock("pen", 10);
```

The [example](conflicts-example.ts) calls `reconcileStock(productId, opening, entries)`. Use a shared nonnegative safe integer opening balance and only movements after that opening. Identical duplicate IDs count once. Inconsistent IDs or unsafe totals throw VALIDATION. The return value includes signed `quantity`, nonnegative `shortage` and unique matching `count`. Local projections include unconfirmed work. Check pending groups and reviews before treating a balance as reconciled. The SDK does not reserve stock, prevent offline overselling, establish an opening balance or authorize a sale.

The extension reuses native v2 stores. Custom adapters must support journal cancellation, filter cancelled entries from pending reads and exclude them from valid parents. Keep policy-capable builds together. Captured before-images, decisions, drafts, accepted rows and tombstones grow with history. No automatic purge is included.
