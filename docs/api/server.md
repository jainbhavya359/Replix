# Phase 3 · Managed server API

The [executable example](server-example.ts) is a host integration using the [public types](../../packages/protocol/src/index.ts). Run `pnpm demo:server` from the [configured workspace](../../README.md). Requests pass through the Fetch handler in process. PostgreSQL and MongoDB are real local processes. The [Phase 4 client](sync.md) connects the [pending outbox](outbox.md) to this handler. It adds an optional `X-Replix-Scope` header containing `encodeURIComponent(JSON.stringify([tenant, subject]))`. A mismatch with the verified identity returns FORBIDDEN. This check can only narrow access. Earlier requests without that header retain the original authentication and permission checks.

## Integration

1. In the trusted server process, select one adapter. Pass an application-owned `pg.Pool` to `await postgresBackend(pool)` from `@replix/postgres`, or a connected MongoDB `Db` to `await mongoBackend(db)` from `@replix/mongodb`. Keep the connection open across requests. The host closes it during shutdown.
2. Start with a dedicated empty database. Initialization creates a reserved PostgreSQL schema `replix_v1` or MongoDB collections with the `replix_v1_` prefix and required indexes. The database user needs creation and read/write privileges there. Do not point the factories at unrelated tables with these names. There is no legacy schema migration or automatic mapping to existing business tables.
3. Call `createHandler({backend, schema, authenticate, accept})` from `@replix/server`. Supply a core schema, a required asynchronous bearer verifier and a required synchronous business rule. Mount the resulting `(request: Request) => Promise<Response>` in the host's HTTP framework. The handler matches the two paths below at the origin root. There is no listening daemon, TLS configuration or identity provider in this repository.
4. Supply `Authorization: Bearer <opaque credential>` and `Content-Type: application/json`. Verify credentials with the host's existing session or identity service on every request. Return null for invalid or expired credentials. A valid principal contains `tenant`, `subject` and `grants`. For example, `{customers:["read","insert","update"]}` allows those collection-wide operations only. No public route accepts a client-provided tenant or grants. The host must enforce transport security, token management and its own request limits.
5. The host's `accept(principal, write, current)` receives detached values and must return true for a new write. Keep it deterministic and free of network calls, payments or other external effects. The MongoDB driver can repeat a transaction. Current grants and shape checks precede receipt replay. The business rule runs only for new effects. Only collection-wide read access is implemented. Do not use this feed for users requiring row or field restrictions.

### POST /v1/commit

```json
{
  "protocol": 1,
  "groupId": "create-customer",
  "dependsOn": [],
  "mutations": [
    {
      "id": "add-1",
      "collection": "customers",
      "documentId": "c-101",
      "operation": "insert",
      "baseVersion": null,
      "value": { "id": "c-101", "name": "Asha" }
    }
  ]
}
```

The [shop example](server-example.ts) declares its own server schema. The synthetic playground uses different fields. Match the host schema before attempting any integration.

| Operation | Precondition                                             | Result                                       |
| --------- | -------------------------------------------------------- | -------------------------------------------- |
| insert    | Null base and previously unused key                      | Full document, version 1                     |
| update    | Live document and exact positive server base             | Complete validated replacement, next version |
| delete    | Live document, exact positive server base and null value | Null tombstone, next version                 |

With an [append-only schema](conflicts.md) the handler removes update and delete from the effective collection grants. Direct attempts fail with FORBIDDEN. Field merging happens on the device. The service still checks the current version and applies the host rule to every new effect.

Within one group each mutation sees prior provisional writes in array order. A delete keeps the key reserved. There is no resurrection policy. The body must be UTF-8 JSON of at most 256 KiB with no extra envelope or mutation fields. IDs are nonblank strings up to 128 UTF-16 code units. Use unique opaque IDs without identifying information. Send 1–100 mutations with distinct operation IDs, and 0–100 distinct parent group IDs. Document values use [core validation](README.md), must match the envelope ID, have at most 32 levels below the root and exclude NUL and unpaired surrogate code units. JSON parsing uses JavaScript numeric precision.

The response on commit or identical retry is HTTP 200.

```json
{
  "protocol": 1,
  "groupId": "create-customer",
  "results": [{ "id": "add-1", "version": 1 }]
}
```

Group keys are unique within a tenant. A retry must have the same authenticated subject and normalized request, including the same array order. Object field order and JSON whitespace do not matter. Each operation ID is reserved once per tenant. A parent must have an accepted receipt for the same subject and tenant. All state, operation claims, receipt and feed entry commit together. A failed group has no durable receipt. A lost acknowledgement is resolved by resubmitting the same group. Persist the intended request before transmission. Do not assume that a timeout indicates rejection.

### POST /v1/changes

```json
{ "protocol": 1, "after": null, "limit": 10 }
```

Use the returned `next` value as `after` for the same tenant and access scope. The limit counts groups, from 1 through 100. Here is the shape of a response with an illustrative cursor.

```json
{
  "protocol": 1,
  "groups": [
    {
      "groupId": "create-customer",
      "changes": [
        {
          "id": "add-1",
          "collection": "customers",
          "documentId": "c-101",
          "operation": "insert",
          "version": 1,
          "value": { "id": "c-101", "name": "Asha" }
        }
      ]
    }
  ],
  "next": "54e0103b-decd-4731-93d7-4bd7dcc889b7",
  "hasMore": false
}
```

A page includes only groups containing a readable collection and only the authorized changes within each group. A mixed group can therefore be a projection of the full transaction. A page boundary never splits its visible changes. A cursor is a random group locator scoped by tenant and current read permissions, not an access credential. Unknown, foreign or fully hidden anchors fail with CURSOR. Empty pages keep the supplied cursor. The extra lookahead group determines `hasMore` at read time. A later request may find new commits even after a false result.

Use a fresh read from null after access changes. A still-visible anchor cannot discover historical records newly authorized behind it. Phase 4 persists the checkpoint. Browser resnapshot and removal of revoked cached data remain future work.

## Failure handling

The body contains only `protocol` and `error`. No raw database exception, credential or document is included.

| HTTP      | Codes                           | Meaning                                                                                                     |
| --------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 400 / 413 | INVALID, CURSOR, TOO_LARGE      | Correct input, request a fresh authorized view or reduce request size                                       |
| 401 / 403 | UNAUTHENTICATED, FORBIDDEN      | Missing or invalid session, or access denied                                                                |
| 404       | NOT_FOUND                       | Unknown route or method                                                                                     |
| 409       | CONFLICT, KEY_REUSE, DEPENDENCY | State mismatch, conflicting identity or unaccepted prerequisite                                             |
| 422       | REJECTED                        | Host business rule refused the write                                                                        |
| 503       | UNAVAILABLE, UNSUPPORTED        | Infrastructure error or missing guarantees. Adapter startup can throw UNSUPPORTED before the handler exists |

## Operational boundaries

The adapters store generic JSON documents. Only managed writes participate. Receipts retain canonical request content, and history retains prior values, including after deletion. No expiry, redaction, encryption layer or compaction is implemented. Provision and protect this data like the original records. One writer at a time per tenant favors correctness over throughput. The test replica set is single-member and exercises transaction behavior only. Failover, sharding, large groups under load and production topology are unverified.

[Adapter decisions](../decisions/phase-03.md) · [Shared tests](../../tests/server/suite.ts) · [Lessons](../../learn/03-server/README.md)
