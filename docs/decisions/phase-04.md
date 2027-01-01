# Phase 4 decisions

## 18 · Bind one database to one account

Using an access token as identity would break every refresh. Keep the normalized origin, tenant and subject as the durable scope. Fetch a credential on demand. Verify the optional scope header against the server principal before processing a request. The application still owns initial database selection and logout. Revisit when authorization sets can change.

## 19 · Persist one prepared group

Rebuilding an upload from business rows can pick up a later edit under the old ID. Keep one exact request until receipt validation and archive happen together. The server already compares canonical requests for replay. Serial delivery preserves parent order and bounds in-flight state. A rejected head blocks independent groups. Revisit for Phase 6 scheduling.

## 20 · Separate local history and remote versions

Local counts omit operations on other devices. Use a per-key server revision and deletion flag from receipts and committed changes. Predict successive revisions only within an ordered group. Leave local capture immutable. Keep accepted entries for same-key history and explicit edges. Existing v2 stores suffice, but older v2 readers misclassify archived entries. Revisit archive size, legacy import and migration before distribution.

## 21 · Commit whole download pages

Saving a cursor before its records risks permanently missing data. Saving after a separate commit risks replay and partial groups. Validate a detached response and commit its records, revisions and cursor in one IndexedDB transaction. Bypass capture only for downloaded changes. Reject newer overlaps and unknown legacy rows. This holds all stores and a single dispute blocks a page. Revisit with Phase 5 conflict rules and measured workloads.

## 22 · Explicit reconnect policy

Browser connectivity signals cannot establish that a remote service is reachable. Keep manual calls, a detachable event listener, finite upload snapshots and a page budget. There is no hidden singleton or unbounded retry loop. Concurrent calls on one client fail with BUSY. The host chooses when to try again. Revisit with multi-tab ownership and retry policy in Phase 6.

[Acceptance brief](../../phases/phase-04.md) · [API](../api/sync.md) · [Backend tests](../../tests/server/sync.ts)
