# 2 · Follow one write

Open these five files in order. Start with the product example and trace backwards from the returned promise.

1. [playground/src/main.ts](../../apps/playground/src/main.ts) — the `follow` click handler takes the selected parent ID, creates a sample product and calls `db.transaction`. `renderOutbox` later displays only IDs and operation metadata.
2. [core/src/index.ts](../../packages/core/src/index.ts) — `transaction` snapshots dependency options and asks the connection for a write scope. Each scoped call follows `session.tail`, a promise representing the prior operation. This serializes calls made together with `Promise.all` so two edits see successive revisions.
3. [core/src/storage.ts](../../packages/core/src/storage.ts) — `Connection.run` receives the collection names and a callback. The adapter supplies the store resolver and the journal for the same native transaction.
4. [core/src/outbox.ts](../../packages/core/src/outbox.ts) — `startGroup` verifies parents. `track` wraps the store. `capture` records the operation and looks up the previous revision. `inspectOutbox` folds ordered entries into groups.
5. [storage-indexeddb/src/index.ts](../../packages/storage-indexeddb/src/index.ts) — `connect` binds tables to a single Dexie transaction, adds the journal's private store to the scope and preserves the cause on abort.

```mermaid
sequenceDiagram
  participant UI as main.ts
  participant SDK as core/index.ts
  participant History as core/outbox.ts
  participant Local as storage-indexeddb/index.ts
  UI->>SDK: transaction with parent ID
  SDK->>Local: run with products and private outbox
  SDK->>History: startGroup
  History->>Local: hasGroup(parent)
  SDK->>History: tracked add(product)
  History->>Local: business store add
  History->>Local: find predecessor and append entry
  alt entry succeeds
    History-->>SDK: provisional result
    Local-->>SDK: native commit after callback
    SDK-->>UI: success
  else entry fails
    History->>Local: abort active transaction
    SDK-->>UI: OUTBOX error
  end
```

## Read the TypeScript

`Mutation` is an intersection. The shared ID fields combine with a union of possible operations. An `if (mutation.operation === "delete")` branch narrows `value` to null. Otherwise the value is a complete document. `readonly` guards against assignment in typed code. Runtime isolation comes from storing and reading detached copies.

`Omit<StoredEntry, "sequence">` describes a row before the database generates its numeric key. The Dexie table type distinguishes inputs from stored results. `Map` remembers insertion order. `Set` removes repeated edges even when a batch edits several documents created by the same parent.

**Experiment.** Run `pnpm exec vitest run tests/contracts/indexeddb.test.ts -t "parallel scoped"`. In [the test](../../tests/contracts/outbox.ts), four calls start together. The second customer edit sees a local base of two. The final value is Two and the group has one parent. Now run `pnpm typecheck` and inspect [the four outbox rejection examples](../../tests/types.ts).

[Next lesson](03-dependencies.md)
