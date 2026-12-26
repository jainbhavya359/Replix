# 4 · Upgrade and fail safely

A schema upgrade changes the storage layout. Deleting the database would lose the user's work. Creating historical inserts would invent intent for records whose origin we do not know.

[`initialize`](../../packages/storage-indexeddb/src/layout.ts) requests native version 2. A fresh database gets the business stores, metadata and the outbox. During a v1 upgrade `verifyLayout` checks the old stores and indexes. The signature read checks validation rules. An incompatible request aborts the version change. Only a compatible database receives the empty outbox. Existing rows stay in place.

This is a one-way internal upgrade. The old SDK rejects version 2. A tab holding an old connection can delay the upgrade. Close the blocking tab after saving work. The first new edit of a legacy record starts at local base zero. No existing remote state is implied.

## Three indexes to inspect

After a fresh seed, open DevTools, Application, IndexedDB, replix:business-demo and expand `_outbox`. Its primary key is `sequence`.

| Index                     | Question answered                                       |
| ------------------------- | ------------------------------------------------------- |
| Unique `id`               | Would this mutation ID collide with an earlier entry?   |
| `groupId`                 | Which mutations share this transaction?                 |
| `[collection+documentId]` | What is the latest mutation for this particular record? |

Inspect synthetic data only. Entries contain complete values for adds and updates. Clearing the visible records queues deletes and leaves older entries in storage. Actual data erasure for this disposable demo requires deleting the entire database. The history uses space and the shared store serializes even writes to separate collections.

## Three reproducible tests

1. Run `pnpm exec vitest run tests/contracts/upgrade.test.ts`. The compatible case waits for an old handle and preserves the Delhi row. Other cases inspect the original database after rejection.
2. Run `pnpm exec vitest run tests/contracts/indexeddb.test.ts -t "unique-index"`. A controlled ID collision makes the actual fake-indexeddb index reject the append. The test catches the scoped error, waits for the group rejection and reopens. Only the original pair remains.
3. Run `pnpm test:e2e`. [Chromium tests](../../tests/e2e/outbox.spec.ts) create the old layout directly, then exercise the upgraded app. A separate test changes the second mutation ID to collide with the first. Chromium itself enforces the constraint. After reload both collections and the outbox are empty. The following seed succeeds. This is fault injection, not a power-loss simulation.

[Next lesson](05-practice.md)
