# Architecture and decisions

Phases 1 and 2 implement the local path including the outbox. See [Progress](PROGRESS.md) for evidence and [API semantics](docs/api/README.md) for guarantees. Remote delivery and backend work remain future design.

```mermaid
flowchart TD
  App["@replix/playground"] --> Core["@replix/core · typed collections and validation"]
  Core --> Contract[Local storage contract]
  Contract --> Adapter["@replix/storage-indexeddb · Dexie"]
  Adapter --> Tx[One native write transaction]
  subgraph Local [IndexedDB v2]
  Tx --> Records[Business stores]
  Tx --> Queue[Persistent outbox]
  end
  Queue -.-> Sync[Future sync client]
  Sync <-.-> Server[Future authenticated sync API]
  Server --> Service[Authorized business operations]
  Service --> Mongo[(MongoDB adapter)]
  Service --> SQL[(PostgreSQL adapter)]
```

The database chosen on a device is independent of the backend. Each deployment can use a single backend adapter. Local adapters implement data access and transaction scopes. Remote adapters implement concurrency checks, committed change feeds and mutation receipts. Keep business logic in the application. The browser never receives database credentials.

## Local design

- Core owns schema, validation, typed CRUD, query semantics, errors and the storage contract. The IndexedDB package implements the contract using Dexie. The playground calls public exports only.
- Prefer one runtime schema that infers TypeScript types. Use portable string identities and JSON-compatible documents. Keep internal metadata separate from customer fields. Do not silently coerce special values. Future codecs must round-trip ObjectId, precise decimals, dates, large integers and binary data.
- Existing MongoDB _id and PostgreSQL numeric keys can map to unique stable client IDs. Maintain explicit mappings for related rows and nested data. Never infer arbitrary joins from a document.
- Browser storage can be evicted or cleared. Local commit does not mean remote backup. Reopening a web app without internet will need a separate application caching strategy.

## Local outbox and future replication contract

1. Implemented locally. One native transaction enlists business stores and `_outbox`. Each write is paired with a mutation before scoped success. Stable IDs identify groups and operations. The auto-increment sequence orders mutations across writers. Same-key history and explicit dependencies link earlier groups. Local base revisions count earlier mutations. The server base stays unknown until a later phase establishes authoritative versions. See [storage layout and limits](docs/api/outbox.md). Steps 2–5 are future work.
2. Authenticate the caller. Derive tenant and collection access server-side. Use allowlisted operations and reuse business validation. Match database capability requirements explicitly.
3. Atomically commit a group, its tenant-scoped idempotency receipt and the change log. On retry return the stored result for the same request. Reject key reuse with different content. Multi-document MongoDB transactions require a suitable replica set or sharded deployment. Reject unsupported guarantees.
4. Pull authorized changes using an opaque checkpoint. Respect commit order even for concurrent writers. Store changes and checkpoint together. Preserve pending local edits, tombstones and a resnapshot route if history expires.
5. Distinguish transient failures from permanent rejection and conflicts. Avoid indefinite blocking of unrelated work. Preserve rejected payloads for authorized review. Avoid logging payloads by default.

Start with writes routed through a shared transactional service. Direct edits outside it need separate capture. Later evaluate MongoDB Change Streams and PostgreSQL logical decoding, including initial snapshots, expired history, replay, ordering and feedback loops. Raw database writes may bypass Mongoose hooks or existing service validation.

Use shared behavioral tests against real adapters. Require explicit capability checks for atomic groups, conditional writes and change capture. A common protocol does not imply identical native behavior.
