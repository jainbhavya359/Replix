# Synchronization API

[Run the demo](../../README.md) · [Browser example](sync-example.ts) · [Server integration](server.md) · [Walkthrough](../../learn/04-sync/README.md)

## Connect an account

Use the host application's authenticated session, an origin you control and a separate database name per account. Verify who owns existing local data **before** enabling sync. The first client operation, including `status()`, permanently binds the database to the origin, tenant and subject. The local CRUD API still works without authentication. This binding cannot protect against same-origin scripts, authorize local reads or verify ownership of previously unbound rows.

The [example](sync-example.ts) exports `openShop(name, account)`. The browser test bundles it and passes a random in-memory credential. For an existing database the equivalent setup is

```ts
import { createSyncClient, httpTransport } from "@replix/sync";

const client = createSyncClient({
  database: db,
  transport: httpTransport({
    baseUrl: location.origin,
    tenant: session.tenant,
    subject: session.subject,
    token: () => session.getAccessToken(),
  }),
  pageSize: 25,
  maxPages: 100,
});
const detach = client.listenForReconnect(window, reportSyncError);
try {
  const result = await client.sync();
  console.info(result.sent, result.received);
} catch (error) {
  reportSyncError(error);
}
// On teardown, detach listeners and let active work settle before closing.
detach();
```

Here `db`, `session` and `reportSyncError` belong to the application. Keep the listener attached for the desired lifetime. Show safe error codes. Keep tokens out of database names, document values, logs and browser builds. The client asks for a token on every request and sends a bearer header, without cookies, redirects or response caching. Supply an HTTPS origin or HTTP loopback for development. Use the matching server release and preserve `X-Replix-Scope` through proxies. A cross-origin host must allow the app's origin, POST and the content type, authorization and scope headers. The demo uses same-origin HTTP.

## Operations

For opted-in schemas, [conflict review](conflicts.md) adds `client.conflicts()` and `client.resolve(id, choice)`. Combined sync can pull and retry once per definitely rejected group. An unresolved review blocks its upload. Pull can succeed with reviews stored alongside the cursor.

| Call                                                     | Result and boundary                                                                                                                                |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `await client.status()`                                  | Detached `{pending, prepared, checkpoint}` with ordered pending group IDs, prepared group ID or null and opaque cursor or null. No network request |
| `await client.push()`                                    | Number of acknowledged groups from a snapshot of pending IDs. Stops at the first failure. Later edits wait for the next pass                       |
| `await client.pull()`                                    | `{received, checkpoint}`. Counts visible feed groups including echoes. Each page is independently durable                                          |
| `await client.sync()`                                    | Push then pull. Returns `{sent, received, checkpoint}`. Earlier successes survive a later error                                                    |
| `client.listenForReconnect(target, onError, onSuccess?)` | On each `online` event attempt one sync. Returns a detach function. Detaching leaves any running request alone. No startup poll or timer           |

The default page size is 25 groups, supported range 1–100. The default budget is 100 pages per pull. Use a positive safe integer. One client permits one running push, pull or sync. Use one owner per database. Multiple tabs have no leader election. A new edit during the last pull may still be pending after a successful call. Recheck status and initiate another pass when appropriate.

## Commit boundaries

1. Open `_replix` and `_outbox` in one local transaction. Prepare the oldest group or read the saved request. Keep its IDs, dependencies and order. Use reviewed delivery drafts when present. Resolve server bases from receipts or downloaded revisions. Earlier operations in this group can supply the next revision. Preserve atomic groups even when they exceed [server limits](server.md).
2. Finish local commit and POST to `/v1/commit`. Require a receipt with matching protocol, group ID, ordered operation IDs and exact version increments. In one new transaction save revisions and receipt, mark entries accepted and clear the prepared request. Acknowledgement leaves current business rows untouched. A later local edit stays visible.
3. POST to `/v1/changes` from the last committed checkpoint. Validate JSON shape, identifiers, operations, values against the schema, cursor progression and bounds. Check again inside the transaction that the starting checkpoint is still current. Apply consecutive newer revisions through raw stores. A delete removes the business row and retains a deletion revision. Older or equal revisions are skipped. Save the cursor with the rows. Each page locks all business stores, the outbox and metadata.

## Failure handling

| Code                                                  | What survives and what to do                                                                                                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NETWORK`, `UNAVAILABLE`, `RESPONSE`, `SYNC_RESPONSE` | A missing or malformed reply cannot acknowledge an upload or advance a page. Check transport and service compatibility. Retry the same client operation after recovery |
| `UNAUTHENTICATED`, `FORBIDDEN`, `SYNC_SCOPE`          | Check credentials and verified account. Resume only for the original account. Use a separate local database for another account                                        |
| `CONFLICT`, `SYNC_PENDING`, `SYNC_BASE`               | Stale server version, overlapping local data, or no authoritative base. Keep both copies for review. See [opt-in policies](conflicts.md). No implicit legacy import    |
| `BUSY`, `SYNC_STALE`                                  | Wait for the active owner, read fresh status and retry                                                                                                                 |
| `PAGE_LIMIT`                                          | Completed pages are safe. Call pull again to continue                                                                                                                  |
| Other [server codes](server.md), including `CURSOR`   | Check the host, rule, feed or request limits. Retain the original database and prepared group for investigation                                                        |
| Other [local errors](README.md)                       | Check the handle, available storage and transaction scope before retrying                                                                                              |

The transport throws `SyncError` for network and protocol failures. The local port throws `ReplixError`. Invalid options can throw native errors. Applications may implement `SyncTransport` with a stable non-secret scope, `commit` and `changes` using the [wire types](../../packages/protocol/src/index.ts). Treat the transport and `db.replication` as trusted integration code. A fabricated successful response could incorrectly mark work accepted.

## Limits

Use a stable schema, access set and complete managed feed. Permission changes require host review. Revoked rows can remain cached and newly granted historical rows can be missed. There is no resnapshot, queue repair, selective replication, compaction, automatic timeout or scheduled retry. Older accepted values remain on disk. Pending inspection scans the log and repeated requests can be expensive on long histories. Use small test datasets. The host controls network timeouts through its Fetch implementation. See [decisions](../decisions/phase-04.md).
