# Phase 3 decisions

## 13 · Shared boundary

Direct use of a browser outbox row would confuse a local revision with a server precondition. A separate driver-free type package defines version 1. The Fetch handler validates untrusted JSON and reuses core document validation. The host supplies credential verification and pure business rules. This keeps deployment flexible but adds integration work. Revisit when the browser transport resolves unknown versions. See [OWASP on checking permissions per request](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

## 14 · Managed storage

Existing schemas, hooks and permissions vary. The first adapters own separate generic record, clock and group storage. Application values are data in fixed SQL statements and driver operations. Direct updates elsewhere are invisible. Revisit integration mapping after examining a real backend. PostgreSQL uses a separate unique operation table. MongoDB uses a unique multikey index on the group's operation IDs.

## 15 · Commit order

A writer might reserve a sequence, stall and commit after another writer whose entry has already been paged. Keep a per-tenant lock through commit. PostgreSQL uses [row locking](https://www.postgresql.org/docs/current/explicit-locking.html) and an increment within the transaction. MongoDB modifies the tenant clock in a [driver transaction](https://www.mongodb.com/docs/drivers/node/current/crud/transactions/) with snapshot reads and majority writes. A write conflict can rerun the callback. A single busy tenant can become a bottleneck. Revisit with measured workloads. Reject [standalone MongoDB](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/) before provisioning.

## 16 · Receipt identity

Remembering only a group ID would let different payloads share success. Keep the normalized request, originating subject and receipt together. Compare equality after validating current access. Check accepted parents for the same subject. This supports replay without hash or canonicalization-library dependencies but retains values and disallows cross-subject prerequisites. Revisit retention, privacy, delegation and protocol version transitions before production.

## 17 · Paging permissions

Offsets can drift and exposing raw sequence numbers can reveal hidden traffic. A random locator identifies a committed group. Query only groups matching the tenant and one or more readable collections, then project visible changes. Read one extra group before computing the continuation. This preserves visible group boundaries. Changes to access scope require an explicit reset plan. Revisit when implementing persistent client checkpoints, subscription changes or retention.
