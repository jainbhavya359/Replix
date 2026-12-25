# Architecture and decisions

The local path is implemented in Phase 1. See [Progress](PROGRESS.md) for evidence and [API semantics](docs/api/README.md) for guarantees. Everything downstream of IndexedDB is future design.

```mermaid
flowchart TD
  App["@replix/playground"] --> Core["@replix/core · typed collections and validation"]
  Core --> Contract[Local storage contract]
  Contract --> Adapter["@replix/storage-indexeddb · Dexie"]
  Adapter --> Local[(IndexedDB)]
  Local -.-> Queue[Future transactional outbox in same database]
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

## Future replication contract

1. In one local transaction save business records and an ordered mutation group with stable IDs, dependencies and base versions. Persist before reporting success. Never use a second storage database for the outbox.
2. Authenticate the caller. Derive tenant and collection access server-side. Use allowlisted operations and reuse business validation. Match database capability requirements explicitly.
3. Atomically commit a group, its tenant-scoped idempotency receipt and the change log. On retry return the stored result for the same request. Reject key reuse with different content. Multi-document MongoDB transactions require a suitable replica set or sharded deployment. Reject unsupported guarantees.
4. Pull authorized changes using an opaque checkpoint. Respect commit order even for concurrent writers. Store changes and checkpoint together. Preserve pending local edits, tombstones and a resnapshot route if history expires.
5. Distinguish transient failures from permanent rejection and conflicts. Avoid indefinite blocking of unrelated work. Preserve rejected payloads for authorized review. Avoid logging payloads by default.

Start with writes routed through a shared transactional service. Direct edits outside it need separate capture. Later evaluate MongoDB Change Streams and PostgreSQL logical decoding, including initial snapshots, expired history, replay, ordering and feedback loops. Raw database writes may bypass Mongoose hooks or existing service validation.

Use shared behavioral tests against real adapters. Require explicit capability checks for atomic groups, conditional writes and change capture. A common protocol does not imply identical native behavior.
