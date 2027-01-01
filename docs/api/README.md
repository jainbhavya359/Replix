# Local API · Phases 1 and 2

The [Phase 3 server API](server.md) has a separate versioned contract. Use the optional [sync client](sync.md) to deliver pending work and download committed groups.

Every successful write records pending work. See [outbox API, dependencies and migration](outbox.md) and the [runnable example](outbox-example.ts).

See [the compiled consumer example](example.ts) and [playground schema](../../apps/playground/src/business.ts). Import `createDatabase` and types from `@replix/core`, and `indexedDBStorage` from `@replix/storage-indexeddb`. Exports are ESM. Pass `{name, schema, storage, onDiagnostic?}`. Each call opens a new handle.

## Documents and validation

A schema maps collection names to `{fields, indexes?, policy?}`. See [field review, append-only rules and schema compatibility](conflicts.md). Keep literal tags with `as const satisfies Schema`. Every collection adds a required `id`. Do not declare it in top-level fields. Names for fields and collections start with an ASCII letter, then letters, digits or underscores. Object prototype names are reserved. Indexes are a distinct ordered list of declared top-level string or numeric fields, including nullable and optional versions. Invalid definitions reject on open.

```ts
const fields = {
  title: "nonempty",
  note: { optional: { nullable: "string" } },
  lines: { array: { object: { sku: "string", quantity: "uint" } } },
} as const;
```

| Definition                           | Accepted value                                                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `string`, `nonempty`                 | A string, with at least one non-whitespace character for nonempty and IDs. No trimming or conversion             |
| `number`                             | Finite JS number in ±9,007,199,254,740,991 excluding negative zero. Fractions retain JS floating-point precision |
| `nonzeroInt`                         | Signed nonzero safe integer, useful for movements                                                                |
| `uint`                               | A safe integer from zero through the same upper bound                                                            |
| `boolean`                            | A primitive boolean                                                                                              |
| `{nullable: value}`                  | Null or that value                                                                                               |
| `{optional: value}`                  | The field can be omitted. Explicit undefined is invalid. Only at a field boundary                                |
| `{array: value}`, `{object: fields}` | Dense arrays and nested plain objects, recursively checked                                                       |

Unknown keys at any depth, cycles, getters, hidden or symbol properties, extra array properties, functions, bigint, custom instances, dates and binary values fail validation. Use ordinary same-realm objects and arrays. Shared subobjects copy by value. Exotic proxies are outside the contract. Already-rounded JS numbers cannot recover lost precision. Use integer paise for this demo. No automatic codecs. This model has no metadata fields in business rows.

## Methods

`db.collection(name)` returns a typed handle. Unknown names throw synchronously. Operations return promises. Inputs are snapshotted at invocation. The adapter returns detached rows. Mutating any result has no storage effect. Await each operation.

| Call                        | Result and behavior                                                                                                                                                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `insert(row)`               | Inserted row. Existing ID rejects with DUPLICATE                                                                                                                                                                                               |
| `insertMany(rows)`          | Input order. Empty array returns []. One invalid or duplicate item rejects the batch atomically                                                                                                                                                |
| `get(id)`                   | Row or undefined                                                                                                                                                                                                                               |
| `find(filter)`, `findAll()` | Arrays ordered by ascending string primary key. No pagination                                                                                                                                                                                  |
| `update(id, patch)`         | Full updated row or MISSING. One read-modify-write transaction. ID forbidden even if unchanged. Shallow merge, then full validation. Objects and arrays replace as units. Empty patch preserves data. Omission keeps fields. No unset operator |
| `delete(id)`                | True if removed, false if absent                                                                                                                                                                                                               |
| `count()`                   | Number of rows, independent of UI filters                                                                                                                                                                                                      |

Filters are plain objects with top-level scalar equality joined by AND. `{}` matches every row. Matching uses strict equality, including case. A missing field never matches null. Arrays, objects, ranges, operators, type mismatches and undefined reject. ID has priority followed by the first declared usable index in schema order. Only string and number keys use this path. Null and booleans require checking candidates in memory. All predicates are checked even on an indexed result. Without a usable key the adapter reads the full table. Equality on a secondary index ties by primary key. No general sort or selectivity optimizer.

## Open, close and delete

- Logical names match `^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$`. The physical name is `replix:` plus the name. Same origin, profile, storage partition and name share data. `db.name`, `db.engine`, `db.version` (native version 2) and `db.isOpen()` describe a handle.
- `db.close()` is idempotent outside transactions. Await outstanding work first. Future calls on that handle reject with CLOSED. Reopen with a new `createDatabase`. Concurrent handles see committed data on a new read. The playground caches its last list until refresh or reopen. It does not watch other tabs.
- Await `db.deleteDatabase()` on an open handle. It closes the caller first. Replix peers close on version change. A raw connection can block deletion. The promise remains pending and an optional diagnostic reports `blocked`. Close the blocking tab. Native deletion is queued and cannot be cancelled. Later opens may wait behind it. A failed deletion leaves the caller closed. Reopen and inspect before retrying.
- New databases contain `_replix`, `_outbox` and `records_<name>` stores. A compatible v1 database upgrades to v2 with an empty outbox. The stored signature compares sorted definition keys and literal tags. List order counts. Omitted indexes and an empty list differ. Layout checks include store count, primary key and indexes. Incompatible requests reject without clearing existing data. No automatic business schema migration, row audit, tamper detection or automatic detection of changes to validator code under an unchanged tag. For a change, retain the old database, open a new name, transform and validate a copy, verify counts and contents before switching. Writes to the copy also enqueue new mutations. Do not discard pending history in the original. Coordinate writers during copying. There is no atomic switch across databases.

## Transaction rules

`await db.transaction(["customers", "products"], async tx => { ... })` returns the callback result after commit. Declare a nonempty unique scope. Use `tx.collection` only within the callback. Undeclared or expired access fails. The adapter rejects nested database transactions and root operations in an active Dexie context. Keep lifecycle calls outside callbacks.

- Scoped successes are provisional. Propagated validation errors, storage failures and callback exceptions before commit abort all participating stores. A caught scoped request failure still marks the group for failure. An ordinary application exception handled entirely by your callback is invisible to Replix. Rethrow to abort.
- Always await all requests. Detached promises, timers, network waits and other unrelated work are unsupported inside a callback. IndexedDB can commit while the callback waits. A late error or premature commit warning cannot undo earlier changes. Read back before retrying. External side effects are outside the transaction.
- All write scopes include the outbox and therefore serialize, even for separate business collections. Use a single transaction for dependent reads and writes. Independent get and update calls can lose an intervening change. Independent calls have independent commit boundaries.

## Errors and diagnostics

Catch `ReplixError` and branch on `code`. `ValidationError` maps to VALIDATION, `TransactionError` to TRANSACTION and `StorageError` to STORAGE. Other codes on the base class are COLLECTION, SCHEMA, DUPLICATE, MISSING, CLOSED, DEPENDENCY and OUTBOX. See [synchronization errors](sync.md) for replication-specific codes and [policy errors](conflicts.md) for REVIEW, APPEND_ONLY and DELETED. Native permission and quota failures usually surface as STORAGE. The original `cause` may contain sensitive details. Use the safe code and library message for display.

`onDiagnostic` receives operation, optional collection, wall-clock `elapsedMs`, optional query `path` (index or scan), optional failure code and outcome. Reads complete, standalone writes commit, scoped requests are provisional and the outer transaction reports committed or failed. A failed event alone does not certify rollback after an unrelated wait. Upgrading or deleting emits a blocked event when applicable. Listener throws and rejections are ignored. No payload logging. Keep listeners short and side-effect free. The playground adds UI action entries and uses `performance.now()` for query timing. These timings include overhead and can round to zero.

For native behavior see [MDN transactions](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction), [deleting a database](https://developer.mozilla.org/en-US/docs/Web/API/IDBFactory/deleteDatabase) and [Dexie transaction scope](https://dexie.org/docs/Dexie/Dexie.transaction%28%29).
