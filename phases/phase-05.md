# Phase 5 · Conflict policies and deletion

Derived from [product](../PRODUCT.md), [roadmap](../ROADMAP.md), [the client](../docs/api/sync.md) and [managed writes](../docs/api/server.md). Phase 4 stops on overlap and keeps only a version and deletion bit. Add evidence for three-way decisions without guessing bases or discarding earlier work.

## Scope

1. Opt in per collection. Preserve existing schema signatures and strict behavior by default. Treat policy changes as schema changes. Store authoritative values for opted-in records. Merge independent top-level fields using the common base, local edit and remote row. Treat arrays and nested objects as whole fields. Preserve original queued operations and group identities.
2. Expose durable disputes with both candidates, base, key, revision and affected fields. Require explicit choices, validate them against the current review and commit atomically. Protect disputed keys from further editing. A stale edit cannot restore a deletion. A stale delete requires review. Accepting remote state must never silently cancel a mixed group or strand dependents.
3. Preserve exact replay across lost acknowledgements. Only a definite server conflict permits abandoning a prepared attempt. Support direct pull before preparation and one bounded catch-up on combined sync. Preserve checkpoint atomicity and receipt validation.
4. Enforce append-only collections locally and at the service. Provide a reusable stock movement definition and reconciliation by unique business ID. Demonstrate both convergence and overselling. Keep negative balances visible.

## Acceptance tests

- Merge independent edits and equal edits. Preserve divergent same-field data through reopen, resolve it and converge. Exercise stale decisions, missing/nullable fields, structured values, multiple local edits, rollback, protected groups and deletion in both directions.
- Exercise independent clients on real PostgreSQL and MongoDB, lost response during a rebased upload, replay, immutable records and document ID collisions. Ten minus three and four gives three. Two withdrawals of eight from ten show a shortage of six. Reject inconsistent duplicates and unsafe quantities. Include a browser case with real IndexedDB and HTTP.
- Run `pnpm demo:conflicts`, `pnpm check` and `git diff --check`. Update the guides, examples, decisions, lessons with runnable experiments and [evidence](../PROGRESS.md).

Stop at Phase 5. No dependency scheduler, multi-tab ownership, permissions migration, inspector UI, reservations, automatic resurrection, publication or deployment.