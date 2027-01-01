# Roadmap and phase exit demonstrations

Implement one requested phase at a time. Keep the [progress record](PROGRESS.md) separate from this plan.

| Phase | Deliverable | Evidence for completion |
|---|---|---|
| 1 | [Local SDK](phases/phase-01.md), IndexedDB and playground | Reload committed data in Chromium, work offline after load and roll back a failed multi-collection write |
| 2 | [Persistent outbox, mutation groups and dependencies](phases/phase-02.md) | Forced failure leaves neither half of a record/outbox pair. Reopening preserves group order and stable IDs |
| 3 | [Shared protocol, MongoDB and PostgreSQL adapters](phases/phase-03.md) | Both pass contract tests for tenant scoping, conditional writes, transactions, receipts and committed change pagination |
| 4 | [Push, pull, checkpoint and reconnect](phases/phase-04.md) | Two independent clients converge after disconnection, interrupted download and lost acknowledgement |
| 5 | [Conflict policies and deletion](phases/phase-05.md) | Merge independent fields, preserve disputed fields, prevent stale resurrection and reconcile unique stock movements |
| 6 | Recovery, security and reliability | Reject one group, preserve dependent work, sync independent work, test permission changes, retry limits and competing tabs |
| 7 | Inspector and failure simulator | Reproduce, diagnose and recover an interrupted operation with redacted diagnostics |
| 8 | React, backend integration and selective sync | Add a single authorized workflow to an existing app and verify subscription changes |
| 9 | Solicio pilot, hardening and benchmarks | Test draft workflows with synthetic data, verify isolation and document measured performance and limitations |
| 10 | Distribution and onboarding | Install packed artifacts in a clean consumer app, validate quick start, review naming and license before authorized publication |

Implement authentication and tenant checks from the first server endpoint. Phase 6 expands verification. Consider native change capture only after the managed write path works.
