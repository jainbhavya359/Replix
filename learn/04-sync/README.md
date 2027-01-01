# Phase 4 · Follow a customer across two devices

Start with the [setup and demo](../../README.md). Use synthetic records only. From the repository root, run

```sh
pnpm demo:sync
```

On Windows use `pnpm.cmd` with the README environment. Expect three selected passes. The other server cases are filtered out of this demonstration. Run `pnpm check` for the complete suite.

| Stop                   | What to trace                                        | Question to predict before you run it                  |
| ---------------------- | ---------------------------------------------------- | ------------------------------------------------------ |
| [1 · Upload](01.md)    | An insert followed by edits                          | Which version should the next edit use?                |
| [2 · Replay](02.md)    | Server commit, lost reply, browser restart           | How many effects survive?                              |
| [3 · Download](03.md)  | Page, rollback, delete and checkpoint                | What happens to the first row if the last write fails? |
| [4 · Reconnect](04.md) | HTTP, accounts, competing calls and limits           | Does an online event prove delivery?                   |
| [5 · Review](05.md)    | Interview prompts, optional exercises and self-check | Where should an overlap stop?                          |

The local experiments use fake IndexedDB with the real SDK and controlled responses. The two [engine runs](../../tests/server/sync.ts) use that local adapter with real PostgreSQL and MongoDB through the Fetch handler. The [Chromium run](../../tests/server/browser.ts) uses real browser IndexedDB, HTTP and PostgreSQL. This distinction matters when diagnosing a browser-only problem.

## Source walkthrough

```mermaid
sequenceDiagram
    participant A as Browser A
    participant L as IndexedDB A
    participant S as createHandler
    participant B as Browser B
    A->>L: insert and capture group
    A->>L: prepare and commit request
    A->>S: POST /v1/commit
    S->>S: commit changes and receipt
    S--xA: reply lost
    A->>L: reopen and read prepared group
    A->>S: retry same request
    S-->>A: saved receipt
    A->>L: acknowledge and archive
    B->>S: POST /v1/changes
    S-->>B: visible groups and next cursor
    B->>B: commit local records and checkpoint
```

Read [openShop](../../docs/api/sync-example.ts), then [createSyncClient](../../packages/sync/src/index.ts). Jump from its `push` loop to `prepare` in [replication](../../packages/core/src/replication.ts). Follow `httpTransport` to [commit](../../packages/server/src/index.ts), then back to `acknowledge`. For B, trace `pull` through `page`, `apply` and `applyChange`. End at the [Dexie transaction](../../packages/storage-indexeddb/src/index.ts). Keep the [API reference](../../docs/api/sync.md) open for result types and limits.
