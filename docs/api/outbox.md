# Local outbox API

A pending mutation is a stored description of a business write. The SDK records it automatically. With the optional [sync client](sync.md), a matching server receipt moves a group out of pending results. Local-only users keep every group pending. [Run the example](outbox-example.ts) with `pnpm exec vitest run tests/contracts/outbox-example.test.ts`.

## Public surface

- `await db.outbox.list()` reads all pending groups in increasing sequence order. `await db.outbox.get(id)` reads one group by its ID, or returns undefined. Supply a nonblank string. Both return detached snapshots, require an open handle and run outside transaction callbacks. The outbox is read-only. The trusted replication interface handles acknowledgements.
- `db.transaction(names, work, { dependsOn: [parentId] })` accepts optional explicit parent group IDs. Existing two-argument calls work. Empty options and an empty dependency list are valid. IDs are deduplicated. Wrong types, blank IDs or unknown options fail with VALIDATION. A well-formed ID absent from this database fails with DEPENDENCY before invoking work.
- `tx.groupId` is reserved for this transaction. Return it from a writing callback to obtain it after commit. A read-only callback can return its unused ID, but the ID has no stored group and cannot satisfy dependencies. Standalone CRUD retains its original return types.
- Each group exposes `id`, `sequence`, `dependsOn` and an ordered `mutations` array. The sequence is the native key of the first operation. An eight-row first batch can give the next group sequence 9. Use the stable UUID as the group's identity. Playground labels such as Group 2 are display positions.

| Mutation field             | Meaning                                                                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | Stable operation UUID generated locally. Distinct from the business key                                                                                                 |
| `collection`, `documentId` | Together identify one business record in this database                                                                                                                  |
| `operation`, `value`       | Insert or update carries the full saved document. Delete carries null and retains the record ID                                                                         |
| `localBaseVersion`         | Number of previous mutations for this record in the local log. Zero on first capture, including a first edit to a legacy row. Increments across deletion and recreation |
| `serverBaseVersion`        | Always null on the captured mutation. The prepared wire request resolves its base from separate revision metadata                                                       |

Use a browser supporting `crypto.randomUUID()` such as the tested Chromium on localhost. No environment variables, credentials or network requests are required for capture.

For a [field policy](conflicts.md) an edit or delete also carries a detached `before` document. The original captured value can differ from the delivery draft after a merge. Inspect pending reviews through `client.conflicts()`. Explicit cancellation hides all retired entries from pending reads while retaining history. Cancelled groups cannot be dependency parents.

## What enters the log?

| Operation                                                                       | Pending work after commit                                                                                                                   |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Standalone insert, update or successful delete                                  | One group with one mutation. An update that repeats the same values still expresses a write                                                 |
| Nonempty insertMany                                                             | One group with one insert per row in input order                                                                                            |
| Explicit transaction                                                            | One group across all writes, including batches. Scoped calls execute serially in invocation order, including calls started with Promise.all |
| Empty batch, missing delete, read-only callback, get, find, count or inspection | No additional group                                                                                                                         |
| Aborted native transaction                                                      | No changes to either business rows or pending history                                                                                       |
| Clear records in the playground                                                 | One delete per existing record, grouped. **Earlier snapshots remain stored**                                                                |
| Confirmed database deletion                                                     | Removes records, metadata and the entire pending history                                                                                    |

An edit automatically depends on the most recent earlier group touching the same collection and document ID. Repeated writes in a single group maintain order without self-edges. Other relationships must be declared. For example a draft referencing a customer can depend on the customer's creation group. Edges point only to existing groups. There is no automatic scheduling, business validation of relationships or propagation of remote rejection.

## Atomicity and failure

The adapter enlists `_outbox` alongside all business stores before opening the read/write transaction. Each successful request is followed by its outbox append before control returns to the caller. Scoped success is still provisional. Capture errors explicitly abort the native transaction and report OUTBOX with a cause. Business errors keep their existing codes. A failed transaction after a timer can mean an earlier pair already committed. Inspect storage before retrying. Follow [the transaction rules](README.md).

Each mutation is an independent physical entry with an auto-increment sequence. A unique ID index guards mutation IDs. A group index handles lookups and explicit dependency checks. A compound collection and document index finds the latest predecessor, including deletes. Every writer shares one store, which orders concurrent handles and can limit throughput. Reads of a whole list materialize all entries and values. No pagination or compaction. The playground displays metadata including document IDs and hides values. Use only synthetic records. SDK callers and same-origin storage inspection can read pending values.

## Upgrade and compatibility

Opening a matching v1 database performs a one-way native upgrade to v2. It checks store layouts and the v1 schema signature inside the version-change transaction before creating the empty outbox. Old rows remain untouched. An edit or delete after upgrade produces the corresponding operation with an unknown server base. There is no historical backfill or assumption that legacy data exists remotely. A future integration must decide how to bootstrap those rows.

A mismatch aborts the v1 upgrade. Newer databases and mismatched v2 layouts fail with SCHEMA. A blocked upgrade emits an open diagnostic and waits for old connections to close. **Phase 1 builds cannot open v2.** Deploy compatible clients together. There is no downgrade or automatic business-schema migration. This also changes the low-level [storage contract](../../packages/core/src/storage.ts). Adapters must provide outbox reads, blocked-open reporting, and an atomic journal for every write scope.

Phase 4 retains v2. Accepted rows carry an optional `accepted: true` flag and still satisfy dependencies. The private `_replix` store also holds sync metadata. Earlier v2 clients will misreport accepted groups as pending. Upgrade clients together before enabling sync. Custom adapters must implement the [extended journal](../../packages/core/src/outbox.ts), filter public reads and share metadata, queue and record commits. Acknowledgement retains old values. Database deletion removes them.

See [the Phase 2 lessons](../../learn/02-outbox/README.md) for a source trace and runnable failure cases.
