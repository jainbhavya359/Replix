# Glossary

| Term               | Meaning in this project                                                            |
| ------------------ | ---------------------------------------------------------------------------------- |
| Origin             | Scheme, host and port of the page. A different port can show an empty database     |
| Handle             | One open connection exposed as `db`                                                |
| Object store       | An IndexedDB collection of records addressed by keys                               |
| Key path           | Property providing a key, here `id`                                                |
| Secondary index    | Extra mapping from a field such as city to record keys                             |
| Cursor             | A position that moves through store or index entries                               |
| Schema             | A declaration of fields, constraints and indexes                                   |
| Signature          | Stable description compared at open, without any secret or authentication property |
| Generic            | A type parameter such as the row type in `Collection<T>`                           |
| Inference          | TypeScript finding a type from a value or call                                     |
| Adapter            | Code that implements a common interface using one engine                           |
| Snapshot           | A copy of values observed at one point                                             |
| Scope              | Stores and handles available to a transaction callback                             |
| Provisional        | A request succeeded while the enclosing group can still fail                       |
| Commit / abort     | Finish the changes together or discard them together                               |
| Isolation          | How transactions constrain what overlapping operations can observe                 |
| Eviction           | The browser removing stored data to reclaim space                                  |
| Mutation           | A change to a record                                                               |
| Outbox             | Local list of pending changes committed with business rows                         |
| Idempotency        | Replaying an accepted request returns its saved receipt with one managed effect    |
| Mutation group     | Operations committed by one local transaction, identified by a stable ID           |
| Dependency         | An earlier group whose effects a later group relies on                             |
| Local base version | Count of earlier local operations on the same key, including accepted operations   |
| Sequence           | Browser-assigned position of an outbox entry inside its database                   |
| Principal          | Verified subject, tenant and collection permissions supplied by the host           |
| Receipt            | Saved result of an accepted group, including operation IDs and versions            |
| Base version       | Authoritative record revision that the writer expects before applying an edit      |
| Tombstone          | A deletion marker that retains the document ID and server version                  |
| Three-way merge    | Compare the original, local and incoming values to identify independent changes    |
| Delivery draft     | Proposed value for an existing mutation after a merge or review                    |
| Review ID          | Identifier for one current dispute, invalidated by replacement or resolution       |
| Movement           | An immutable signed quantity change identified by a business event ID              |
| Checkpoint         | Opaque feed position committed with its downloaded records                         |
| Prepared request   | Exact upload stored until its matching receipt commits locally                     |
| Sync scope         | Stable origin, tenant and subject bound to one local database                      |
| Echo               | A downloaded revision already accounted for locally                                |
