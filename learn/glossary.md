# Glossary

| Term            | Meaning in this project                                                            |
| --------------- | ---------------------------------------------------------------------------------- |
| Origin          | Scheme, host and port of the page. A different port can show an empty database     |
| Handle          | One open connection exposed as `db`                                                |
| Object store    | An IndexedDB collection of records addressed by keys                               |
| Key path        | Property providing a key, here `id`                                                |
| Secondary index | Extra mapping from a field such as city to record keys                             |
| Cursor          | A position that moves through store or index entries                               |
| Schema          | A declaration of fields, constraints and indexes                                   |
| Signature       | Stable description compared at open, without any secret or authentication property |
| Generic         | A type parameter such as the row type in `Collection<T>`                           |
| Inference       | TypeScript finding a type from a value or call                                     |
| Adapter         | Code that implements a common interface using one engine                           |
| Snapshot        | A copy of values observed at one point                                             |
| Scope           | Stores and handles available to a transaction callback                             |
| Provisional     | A request succeeded while the enclosing group can still fail                       |
| Commit / abort  | Finish the changes together or discard them together                               |
| Isolation       | How transactions constrain what overlapping operations can observe                 |
| Eviction        | The browser removing stored data to reclaim space                                  |
| Mutation        | A change to a record                                                               |
| Outbox          | Future durable work list saved beside local changes                                |
| Idempotency     | Repeating the same accepted request has one business effect. Future server work    |
| Checkpoint      | Future position used to resume an authorized change stream                         |
