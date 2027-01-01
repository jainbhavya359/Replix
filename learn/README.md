# Learn Replix by following one write

Start with the [five-minute demo](../README.md). Think of a map from a customer ID to a document. Now ask who owns the map after a reload and what happens if the second write fails. Keep [the runnable example](../docs/api/example.ts) beside you. Every command runs from the repository root after setup. In Windows PowerShell use `pnpm.cmd` if scripts are restricted.

## Phase 1 reading path

1. [Offline boundaries](01-local-database/01.md)
2. [Storage choices](01-local-database/02.md)
3. [Inside IndexedDB](01-local-database/03.md)
4. [The workspace](01-local-database/04.md)
5. [Types and runtime checks](01-local-database/05.md)
6. [The adapter contract](01-local-database/06.md)
7. [Mapping to a backend](01-local-database/07.md)
8. [Following CRUD](01-local-database/08.md)
9. [Indexes and scans](01-local-database/09.md)
10. [Transactions](01-local-database/10.md)
11. [Errors and diagnostics](01-local-database/11.md)
12. [Source walkthrough](01-local-database/12.md)
13. [Hands-on experiments](01-local-database/13.md)
14. [Interview questions](01-local-database/14.md)
15. [Independent exercises](01-local-database/15.md)
16. [Review and next steps](01-local-database/16.md)

In the first pass, run lessons 1–4 and reproduce rollback in 10. In the second, work through 5–12 with your editor open. Use 13–16 to practice without reading answers first. [Glossary](glossary.md) and [the API reference](../docs/api/README.md) are lookup aids. The exercises are optional and separate from the implemented SDK.

## Phase 2 reading path

Continue with [the local outbox](02-outbox/README.md). Trace a paired write, draw the dependency graph, upgrade a populated database, force a native failure and assess your understanding.

## Phase 3 reading path

Continue with [the managed server](03-server/README.md). Run the two database demos, inspect the wire format, follow a lost response and test the transaction boundary under concurrent writers.

## Phase 4 reading path

Follow [a write across two devices](04-sync/README.md). Lose an acknowledgement, interrupt a download, inspect the checkpoint and retry after a real browser reconnect.

## Phase 5 reading path

Study [conflicts, deletion and stock](05-conflicts/README.md). Follow independent edits through a merge, recover a disputed name after reload and compute two different inventory outcomes.
