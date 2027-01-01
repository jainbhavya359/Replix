# 2 · A lost response, step by step

Follow one customer through these five stops.

1. [demoReceipt](../../docs/api/server-example.ts) creates an ephemeral credential, builds the request and calls the Fetch handler twice with identical content.
2. [parseCommit and canonical](../../packages/server/src/validate.ts) reject malformed writes and produce a stable comparison string. Sorting object keys avoids a false mismatch when a serializer changes field order. Preserving array order matters because two writes can touch the same key.
3. [commit](../../packages/server/src/index.ts) asks for the tenant's write lock, looks for the receipt and checks prerequisites. It validates the current version inside the lock, invokes the host rule and writes the next revision.
4. [Transaction](../../packages/server/src/contract.ts) separates current, put and finish. The generic result in `transact<T>` allows the adapter to pass the callback's receipt back only after a successful native commit.
5. [PostgreSQL finish](../../packages/postgres/src/index.ts) stores claims, receipt and feed entry before COMMIT. Compare the same method on MongoDB in the next lesson.

```mermaid
sequenceDiagram
  participant Client as server-example.ts
  participant Handler as server/index.ts
  participant DB as backend transaction
  Client->>Handler: commit group G
  Handler->>DB: lock tenant, look up G
  DB-->>Handler: no receipt
  Handler->>DB: insert customer v1, claims, receipt and feed
  DB-->>Handler: committed
  Handler--xClient: response lost in scenario
  Client->>Handler: retry same G
  Handler->>DB: lock tenant, look up G
  DB-->>Handler: stored result
  Handler-->>Client: original v1 receipt
```

The demo deliberately repeats the request after obtaining the first result. No real network outage is needed to test server replay. It checks receipt equality and the number of visible groups.

**Try it.** Run `pnpm demo:server` and then filter `persists canonical`. The new handler still sees the durable receipt. A modified command using G returns KEY_REUSE. Reusing an operation ID inside a different group also fails. A corrected command can then use that uncommitted second group ID.

One managed effect is a narrower promise than one HTTP request. External payments, emails or arbitrary host side effects are outside this transaction. Keep the validation hook pure.

[Next](03-engines.md)
