# Phase 2 decisions

## 08 · When to append

A second transaction leaves a crash window. Even appending at the end of an async callback is too late if IndexedDB has already committed. Capture each business request before returning from its scoped method. Abort immediately on capture error. This adds work per request but keeps both halves in the same native transaction. Review with a second storage adapter or measured batch costs.

## 09 · Physical order and logical identity

Clocks can disagree across writers and a process counter disappears on reload. Use the private store's auto-increment key to order entries. Give each group and mutation its own UUID. One row per mutation avoids rewriting an increasingly large group array for every append. The shared store serializes writers and reading a complete group requires collecting rows. Revisit for pagination, compaction or parallel throughput requirements.

## 10 · Dependencies and versions

A single global chain would tie unrelated edits together. An unconstrained queue would let a draft precede its customer. Link the previous group for each record and allow explicit parents that already exist. This gives an acyclic graph without guessing relationships. Pending history supplies local revisions. Leave server bases unknown. Review how to keep predecessor information before any pruning or remote protocol is introduced.

## 11 · Existing databases

Clearing v1 data would lose work. Backfilling inserts could replay historical business effects. Upgrade only a matching layout and signature, add an empty outbox and keep all original records. This prevents older readers from opening v2. Resolve legacy bootstrap explicitly when a real server source is available.

## 12 · Retention and configuration

Deleting an earlier mutation after a local delete would erase pending history and break dependencies. Retain all entries until a future delivery and retention policy exists. This costs quota and preserves previous values. A full database delete removes everything. Keep the demo local with a fixed database name. No environment-specific endpoints or credentials exist. Introduce configuration only when a future component has a real deployment setting.
