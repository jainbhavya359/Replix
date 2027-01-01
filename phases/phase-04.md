# Phase 4 · Push, pull, checkpoint and reconnect

Derived from the [roadmap](../ROADMAP.md), [outbox](../docs/api/outbox.md) and [server contract](../docs/api/server.md). Keep local-only operation the default. Treat replication as an explicit, authenticated application choice.

## Scope

1. Supply a browser-compatible client with authenticated Fetch transport, manual push, pull and combined sync. Read credentials at request time. Bind each participating database to a stable remote/account scope. Expose persisted progress and safe failure codes. Allow explicit reconnect listening with cleanup and prevent overlapping runs per client.
2. Upload an ordered snapshot of pending groups. Preserve mutation IDs, order, dependencies and group IDs. Resolve edits from authoritative revisions or earlier writes to the same key within the group. Never guess a base from a local count. Persist the exact request before I/O. Validate a matching receipt before atomically marking the group accepted and saving authoritative revisions. Retain history and dependencies across reopen.
3. Fetch bounded pages using the persisted opaque cursor. Validate envelopes and documents. Apply records, deletes, revisions and cursor together through an internal transaction that bypasses local capture. Skip old echoes. Preserve pending work, unmapped legacy data and the prior cursor on unsafe overlap or failure. Network waits always happen outside local transactions.
4. Include a working two-client demonstration using the real Phase 3 service, developer comments, a source walkthrough, decisions, lessons, experiments and self-assessment. Keep demo credentials ephemeral and avoid accessing existing databases.

## Acceptance

- Exercise inserts, repeated writes, batches, dependencies, updates, deletes, ignored echoes, retained edits during upload, validation, scope isolation, unknown bases and reconnect cleanup. Confirm interrupted page application leaves neither partial changes nor an advanced checkpoint. Preserve existing v2 data and pending groups.
- Prove convergence between two independent databases on both real engines, including lost acknowledgement after commit, restart and replay, interrupted download and resume. Use Playwright Chromium with isolated browser contexts, real authenticated HTTP, disconnection after load and reconnect. Verify one business effect, matching rows, drained pending queues and persistent cursors.
- Run `pnpm demo:sync`, `pnpm check` and `git diff --check`. Record outcomes, limitations and any skips in [progress](../PROGRESS.md).

Stop after Phase 4. No field merging, resurrection policies, automatic dispute resolution, dependency-specific recovery scheduler, competing-tab leader election, production hosting, publication or deployment.