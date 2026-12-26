# 1 · Make two effects inseparable

A shop creates customer C while disconnected. Tomorrow it will need evidence that the customer must be uploaded. Consider writing a record, then appending a command in a second transaction. A crash after the first commit leaves a visible customer and no command. Reversing those steps leaves a command without a customer.

| Failure point                       | Two independent commits               | One native write transaction |
| ----------------------------------- | ------------------------------------- | ---------------------------- |
| Customer insert fails               | Neither effect if insert came first   | Neither effect               |
| Outbox rejects the insert           | Customer might already be saved       | Both changes abort           |
| Later product insert is a duplicate | Earlier work might already be visible | All provisional work aborts  |
| Ordinary close after commit         | Depends on how far the code got       | Both effects survive reopen  |

[`startGroup`](../../packages/core/src/outbox.ts) wraps `add`, `put` and `remove`. Each calls its original store method and then `capture` in the same native scope. IndexedDB owns commit and rollback. Dexie gives us promises and access to the active transaction. Replix defines the history, validation and dependencies.

## Why record each operation immediately?

Wrapping the callback and appending a whole array at the end looks simpler. But if the application awaits a timer, the browser may finish the transaction before the callback returns. Waiting to append until then would reintroduce the gap. Recording each pair before scoped success also lets us abort immediately on a log failure. Each capture requires additional storage work.

**Experiment.** Run `pnpm exec vitest run tests/contracts/indexeddb.test.ts -t "premature commit"`. The test waits after an insert. The outer transaction reports an error, but the fresh read finds the customer-like row **and** its pending mutation. This experiment deliberately violates the transaction lifetime rule. Never put network requests or user interaction inside the callback.

Next, run **Duplicate ID** in Transaction lab. Both inserts finish provisionally. The duplicate arrives while the transaction is active, so both earlier writes and their matching log entries disappear. Compare the pending count, record totals and the two generated IDs. Use one tab for this experiment because the lab reads the pending count separately.

[Next lesson](02-source.md)
