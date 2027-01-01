# 3 · Same contract, two mechanisms

A naive check reads stock at version 1, checks the base in JavaScript, then writes. Two simultaneous requests may both observe version 1. Even if each runs in a transaction, their checks must coordinate. Replix serializes all managed writers of one tenant. The coarse lock simplifies ordering at the cost of throughput for a busy shop.

| Step                  | [PostgreSQL](../../packages/postgres/src/index.ts) | [MongoDB](../../packages/mongodb/src/index.ts)          |
| --------------------- | -------------------------------------------------- | ------------------------------------------------------- |
| Prepare               | Ensure clock row exists                            | Upsert an empty clock outside the transaction           |
| Coordinate            | SELECT FOR UPDATE on that tenant                   | Increment gate on the same tenant clock in the session  |
| Read business state   | Query by tenant, collection and key                | Fetch a composite _id                                   |
| Apply                 | Parameterized upsert using the reserved connection | Update using the same session                           |
| Reserve operation IDs | Unique tenant and ID pairs in operations           | Unique multikey index across groups                     |
| Publish               | Clock increment and group insert before COMMIT     | Clock increment and group insert inside withTransaction |

The server's version comparison works because all managed writers hold the same tenant lock. A direct database edit bypasses the contract. A future adapter must provide the same isolation for the shared code to be correct.

On PostgreSQL using `pool.query` midway through a transaction might choose another connection. The adapter keeps one checked-out client until release. On MongoDB omitting `session` would similarly place a write outside the group. A transient conflict can lead the driver to run the callback again. The clock's gate coordinates that attempt. Only successful new groups advance the public ordering position.

**Try it.** Filter `conditional winner`. Three simultaneous retries agree on version 1. The two edits expecting that version yield one 200 and one 409. Only two groups exist. Filter `standalone MongoDB`. A separate standalone process is rejected before Replix collections are created. This demonstrates a capability limit even when the process accepts connections.

[Next](04-pages.md)
