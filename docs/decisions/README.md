# SDK decisions

[Phase 5 decisions 23–27](phase-05.md) cover three-way comparison, conditional retry, deletion, review and immutable stock events.

[Phase 4 decisions 18–22](phase-04.md) cover scope, retries, authoritative versions, page commits and reconnect.

[Phase 3 decisions 13–17](phase-03.md) cover the server contract and transaction guarantees.

See also [Phase 2 decisions 08–12](phase-02.md). Entries 01–07 record the Phase 1 choices.

These decisions cover the local implementation. Each entry records a problem, the choice, an alternative, the cost and the trigger for another review.

## 01 · Strict TypeScript

A caller should discover misspelled fields while editing. Plain JavaScript defers that feedback and separate handwritten interfaces can drift. Derive types from runtime literals and compile ESM plus declarations. Conditional types add complexity and errors still need runtime checks. Revisit when public consumers require another module format or inference becomes slow.

## 02 · Browser storage

A customer and a product must commit together. A map disappears on reload and localStorage has no native multi-store transaction. Use IndexedDB, with native creation and deletion events and Dexie for transactional requests. We inherit origin scope, quotas, eviction and short transaction lifetimes. Revisit for non-browser targets or measured storage bottlenecks.

## 03 · Dependencies and packages

The app should expose mistakes in SDK exports. pnpm workspaces and project references compile two real packages instead of aliasing source. Vite bundles vanilla TypeScript and Lucide icons. Vitest and fake-indexeddb give fast repetition. Playwright adds a real browser with an extra download. ESLint and Prettier keep checks repeatable. A single application would have less setup but hide coupling. Revisit before packaging for distribution.

## 04 · Identity and numbers

Disconnected inserts cannot wait for an auto-incrementing server. Require caller-supplied nonblank string IDs and show browser UUIDs. Native server IDs need explicit mappings later. Integer paise avoid fractional currency rounding in the demo. Decimal and large integer codecs remain future work. Revisit against actual backend schemas before any integration.

## 05 · One field definition

Type assertions cannot check parsed JSON. A general validator with arbitrary refinements would need a separate stable schema identity. A small declarative grammar drives types, runtime checks and a persisted, sorted signature. It deliberately restricts names, supported values and schema evolution. Review when adding migrations, new tags or richer validation. Changing tag semantics needs an explicit format version.

## 06 · Transactions

Compensating writes can fail or erase another writer's work. Use one native read/write scope for groups and for read-modify-write. Treat caught scoped request failures as fatal, keeping partial batches from committing. Root operations in the active scope are rejected. Independent asynchronous waits can still permit early commit. Revisit when a second adapter runs the contract or an internal store joins the scope.

## 07 · Defer replication

A local write and a later independent queue append leave a crash window. Phase 1 promises local persistence only. Phase 2 now enlists a private outbox in the same database and tests both failure directions and the v1 upgrade. Server receipts, authorization and reconciliation require later contracts. Review against [the roadmap](../../ROADMAP.md) before expanding guarantees.
