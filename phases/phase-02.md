# Phase 2 · Persistent transactional outbox

Scope derived from [the roadmap](../ROADMAP.md), [architecture](../ARCHITECTURE.md) and the Phase 1 timer and transaction tests. Preserve the public CRUD API and results. Keep the SDK local and retain existing databases.

## Deliverable

1. Add one private outbox store to the same IndexedDB database. Create fresh databases at v2. Upgrade compatible v1 databases atomically after checking the original signature and layout. Preserve rows and indexes without inventing historical operations. Reject incompatible or newer schemas without resetting data.
2. Capture each successful insert, update and delete with stable mutation and group IDs, collection, document ID, operation, immutable value snapshot or delete marker, local base revision and explicit unknown server version. A standalone write, batch or explicit transaction produces one ordered group. Reads, empty batches and missing deletes enqueue nothing. Successful updates including repeated values are write intents.
3. Enforce explicit dependencies on earlier committed groups in this database. Automatically link the last group touching the same record, including deletion and recreation. Deduplicate edges and exclude self-dependencies. Preserve order across handles and reopen. Expose read-only group inspection, with detached results and no payloads in diagnostics.
4. Pair writes before returning from each scoped operation to cover the Phase 1 premature commit case. Abort on capture failure even if an application catches it. Explain transaction lifetime and storage costs. Keep business collections separate from internal state.
5. Show local pending groups, dependency IDs, ordering and rollback in the public SDK playground. Clear records through normal deletes. Warn that full database deletion removes pending history. Add teaching comments, lessons, examples, decisions and updated handoff links.

## Acceptance tests

- Verify standalone and grouped CRUD, snapshot isolation, ordered batches, repeated edits, explicit and inferred dependency edges, malformed or unknown dependencies, closed access, isolation, two writers and no-op cases through public imports and compiler tests.
- Fail a business request after an earlier pair. Fail an actual outbox request after the business write. Inspect both stores after reopening. Neither half may survive. Also test an unrelated timer after a completed pair.
- Exercise compatible v1 upgrades, mismatches and invalid layouts. In real Playwright Chromium verify persistence of IDs, order and dependencies after reload, transaction rollback, offline writes after load, and legacy data preservation.
- Run `pnpm check` including lint, format, Vitest, strict TypeScript, build and Chromium. Run the demo and record results, skips and limits in [progress](../PROGRESS.md).

No remote protocol, uploads, acknowledgements, deletion of individual queued items, retries, authentication, business schema migrations, or replication engine. These need later contracts. Stop after Phase 2.