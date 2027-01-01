# Phase 3 · Shared protocol and transactional backends

Derived from [the roadmap](../ROADMAP.md), [architecture](../ARCHITECTURE.md) and the [local outbox](../docs/api/outbox.md). Preserve the existing browser database, public CRUD and pending history. Keep all backend drivers and credentials server-side.

## Deliverable

1. Define versioned TypeScript requests for a mutation group and paginated changes. Carry stable group and operation IDs, explicit dependencies and expected server versions. Validate untrusted JSON with strict schemas and bounds. An unknown local server revision cannot authorize an overwrite.
2. Provide a server-side Fetch handler with required application authentication, server-derived tenant and collection permissions, explicit operations, a business validation hook, safe errors and no default payload logging. Keep transport hosting and identity issuance with the application.
3. Implement the same contract with the native MongoDB and PostgreSQL drivers. Provision dedicated Replix tables or collections with indexes. Fail closed on unsupported transaction capabilities including standalone MongoDB. Do not modify existing business tables or capture raw database edits.
4. In one native transaction conditionally apply an ordered group, persist its tenant-scoped receipt and append a committed change group. Identical retries return the original receipt. Reject changed content for the same key. Enforce accepted parents, monotonically increasing record versions and delete markers. Serialize positions by tenant through commit. Provide opaque tenant-bound continuation cursors and read-authorized projections.
5. Use fresh local database instances and synthetic data for repeatable verification. Teach through comments, a working demo, source walkthrough, decisions, focused lessons and review questions. Document provisioning, configuration, limits and failure behavior.

## Acceptance tests

- Run a shared suite on actual PostgreSQL and a MongoDB replica set. Prove isolation of records, receipts, dependencies and pages across tenants. Check authentication, denied operations and reads, malformed inputs, business rejection and safe errors.
- Verify inserts, conditional edits and deletes, stale versions, failure after a provisional write, and rejection without a partial record, receipt or feed entry. Retry an accepted request, reject changed key reuse, race competing requests and verify each successful group appears once.
- Page through concurrent commits with small limits. Verify no skipped or duplicated groups, stable order, an empty tail, later writes and invalid or foreign checkpoints. Verify unsupported MongoDB topology rejection.
- Run `pnpm check`, the database demo and `git diff --check`. Record actual commands, results and limitations in [progress](../PROGRESS.md).

No browser sync loop, checkpoint persistence, reconnect, conflict merging, outbox removal, production auth provider, Solicio integration, deployment or publication. Stop at Phase 3.