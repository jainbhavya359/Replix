# Architecture and decisions

Phases 1 and 2 implement the local path including the outbox. Phase 3 implements the [server contract](docs/api/server.md) and two managed adapters. See [Progress](PROGRESS.md) for evidence and [API semantics](docs/api/README.md) for guarantees. Phase 4 connects the two through the [optional sync client](docs/api/sync.md). Phase 5 adds [conflict policies and deletion review](docs/api/conflicts.md).

```mermaid
flowchart TD
  App["@replix/playground"] --> Core["@replix/core · typed collections and validation"]
  Core --> Contract[Local storage contract]
  Contract --> Adapter["@replix/storage-indexeddb · Dexie"]
  Adapter --> Tx[One native write transaction]
  subgraph Local [IndexedDB v2]
  Tx --> Records[Business stores]
  Tx --> Queue[Persistent outbox]
  Tx --> Meta[Scope, requests, receipts, revisions, drafts, reviews and checkpoint]
  end
  Sync["@replix/sync"] --> Core
  Protocol --> Sync
  Sync <--> Server["@replix/server · authenticated Fetch API"]
  Protocol["@replix/protocol"] --> Server
  Host[Host verifier and business rules] --> Server
  Server --> Service[One managed transaction per group]
  Service --> Mongo[("@replix/mongodb")]
  Service --> SQL[("@replix/postgres")]
```

The database chosen on a device is independent of the backend. Each deployment can use a single backend adapter. Local adapters implement data access and transaction scopes. Remote adapters implement concurrency checks, committed change feeds and mutation receipts. Keep business logic in the application. The browser never receives database credentials.

## Local design

- Core owns schema, validation, typed CRUD, query semantics, errors and the storage contract. The IndexedDB package implements the contract using Dexie. The playground calls public exports only.
- Prefer one runtime schema that infers TypeScript types. Use portable string identities and JSON-compatible documents. Keep internal metadata separate from customer fields. Do not silently coerce special values. Future codecs must round-trip ObjectId, precise decimals, dates, large integers and binary data.
- Existing MongoDB _id and PostgreSQL numeric keys can map to unique stable client IDs. Maintain explicit mappings for related rows and nested data. Never infer arbitrary joins from a document.
- Browser storage can be evicted or cleared. Local commit does not mean remote backup. Reopening a web app without internet will need a separate application caching strategy.

## Local outbox and replication contract

1. Implemented locally. One native transaction enlists business stores and `_outbox`. Each write is paired with a mutation before scoped success. Stable IDs identify groups and operations. The auto-increment sequence orders mutations across writers. Same-key history and explicit dependencies link earlier groups. Local base revisions count earlier mutations. The client resolves server bases separately from receipts and downloaded revisions. See [storage layout and limits](docs/api/outbox.md).
2. Implemented in `createHandler`. A host verifier supplies the subject, tenant and collection grants on each request. Core schema validation and host business rules constrain managed writes. The browser has no credentials for either database.
3. Implemented in the server and drivers. One tenant lock covers version checks, records, unique operation claims, the receipt and the feed. A retry by the original subject with the same canonical request returns the stored receipt. Both adapters serialize positions through commit. MongoDB standalone is rejected. See [decisions](docs/decisions/phase-03.md).
4. The server exposes committed, authorized groups with opaque continuation cursors. The client first prepares one durable request, then sends it outside IndexedDB and records its receipt in a fresh transaction. Each downloaded page commits its business rows, deletion revisions and cursor together. A strict overlap or an uncertain upload stops that page. [Phase 4 decisions](docs/decisions/phase-04.md) explain the scope binding and retry rules. History expiry and resnapshot remain future work.
5. Opted-in field edits capture their prior row. The core compares it to the local intent and incoming candidate, records delivery drafts separately and commits disputes with the cursor. A server deletion hides the stale row and retains its candidate. Append-only grants and unique movement IDs support stock reconciliation. See [Phase 5 decisions](docs/decisions/phase-05.md).
6. Future recovery work will distinguish transient failures from permanent rejection and conflicts. Avoid indefinite blocking of unrelated work. Preserve rejected payloads for authorized review. Avoid logging payloads by default.

Start with writes routed through a shared transactional service. Direct edits outside it need separate capture. Later evaluate MongoDB Change Streams and PostgreSQL logical decoding, including initial snapshots, expired history, replay, ordering and feedback loops. Raw database writes may bypass Mongoose hooks or existing service validation.

Use shared behavioral tests against real adapters. Require explicit capability checks for atomic groups, conditional writes and change capture. A common protocol does not imply identical native behavior.
