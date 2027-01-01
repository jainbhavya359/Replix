# Phase 5 · Which change should survive?

Run `pnpm demo:conflicts` from the repository root after the [database and browser setup](../../README.md). In PowerShell use `pnpm.cmd`. Predict what two cashiers should see when one changes Asha's name to Mira and another changes her city to Pune. Then have them both edit the name.

1. [Follow one field](01.md). Compare the three values and inspect the draft.
2. [Trace a rejected upload](02.md). Separate conflict from uncertain delivery.
3. [Review a deletion](03.md). Exercise the tombstone and cancellation safeguards.
4. [Count movements](04.md). Reconcile independent sales and measure a shortage.
5. [Practice and assess](05.md). Reproduce a rollback and use the optional exercises.

## Source walkthrough

Start with [openCounter](../../docs/api/conflicts-example.ts). Follow its customer update into `collection` in [core](../../packages/core/src/index.ts), then `startGroup.track` in [outbox](../../packages/core/src/outbox.ts). Watch the local transaction write the prior row and intended result. On reconnect, trace `send` in [sync](../../packages/sync/src/index.ts) through the conditional check in [commit](../../packages/server/src/index.ts). A conflict returns to `rejected` and `applyChange` in [replication](../../packages/core/src/replication.ts). Step through `rebase` and `resolveReview` in [conflicts](../../packages/core/src/conflicts.ts). Follow `buildRequest` back to the next server attempt.

```mermaid
sequenceDiagram
    participant A as Device A
    participant L as IndexedDB A
    participant S as Managed service
    participant B as Device B
    A->>L: Save before and local values at version 1
    B->>S: Commit a change against version 1
    A->>S: Try original edit against version 1
    S-->>A: CONFLICT
    A->>S: Read authorized changes
    S-->>A: Version 2
    A->>L: Commit draft or review with cursor
    opt Disputed field
      A->>L: Resolve current review ID
    end
    A->>S: Send against version 2
    S-->>A: Receipt for version 3
```

The [engine tests](../../tests/server/conflicts.ts) use fake IndexedDB with the real SDK, PostgreSQL and MongoDB. [Chromium](../../tests/server/browser.ts) uses browser IndexedDB and HTTP against PostgreSQL. Local experiments use controlled responses. Keep the [policy reference](../../docs/api/conflicts.md) open alongside the lessons.
