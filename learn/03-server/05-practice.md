# 5 · Failure lab and review

## Run these experiments

Use the [filter command](README.md) against disposable databases. Read [the assertions](../../tests/server/suite.ts) after making a prediction.

| Phrase                | Expected observation                                 | Why                                                                                        |
| --------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `aborts records`      | 503, empty feed, successful resubmission             | The test throws after finish but before native commit. The operation claim also disappears |
| `conditions writes`   | Versions 1 and 2 in one group, then delete version 3 | Later writes observe earlier provisional state. A stale edit fails                         |
| `isolates records`    | Two tenants independently accept the same IDs        | Each tenant has separate records, receipts and feed                                        |
| `removed permissions` | An inaccessible anchor returns CURSOR                | Permissions are checked at read time                                                       |
| `weaker adapter`      | Handler setup rejects UNSUPPORTED                    | Missing guarantees cannot be silently downgraded                                           |

## Interview practice

1. **How does a lost response differ from rollback?** A response can disappear after commit. A receipt lookup resolves that uncertainty. Follow up by changing the request under the same ID.
2. **Why compare content as well as a key?** Otherwise a changed command could appear successful while the earlier effect remained. Find `canonical` and explain its treatment of arrays.
3. **Which IDs solve different problems?** A business ID targets a row. An operation ID identifies a write. A group ID identifies an atomic request. A cursor resumes reading.
4. **Why can two transactions be insufficient?** A check outside their shared lock can race. Trace the two conditional writers.
5. **Why is an outbox count different from a receipt count?** A local pending row says nothing about acceptance. Even an accepted request can still appear pending if its reply was lost.
6. **What is missing from a single-member replica set test?** It exercises transactions but cannot demonstrate node failover or recovery during an election.

## Optional independent exercises

- **Beginner.** Add a synthetic denied update to a scratch test. First hint — grant read and insert. Second hint — compare feed length before and after 403.
- **Intermediate.** Write a function that enumerates every visible group with limit 1. First hint — start with null. Second hint — preserve next on an empty page and check for repeated group IDs.
- **Advanced.** Draw a crash schedule for two independent local commits that store downloaded records and their cursor. First hint — crash between them. Second hint — reverse the ordering and identify whether a replay or a permanent gap occurs. Compare with the [Phase 4 checkpoint experiment](../04-sync/03.md).

## Self-assessment

Give yourself one point each for explaining authentication versus grants, tracing an identical retry, demonstrating a rollback after finish, comparing the two clock mechanisms and predicting a projected page. At five points, teach the demo from memory. Otherwise replay the matching case.

Continue with [Phase 4](../04-sync/README.md) to connect the outbox to this API and test interruptions across devices. [Roadmap](../../ROADMAP.md) · [Return to the reading path](README.md)
