# 5 · Practice and review

## A prediction exercise

In a disposable profile seed once, edit Asha's city, delete the same customer, then clear the remaining records. Before opening Outbox, draw four groups. Expect eight inserts, one update, one delete and seven deletes. Both edits to the original customer follow the preceding operation on that customer. The final group references the seed because the seven remaining rows were untouched. Reload to verify the same IDs. Compare this with a full database delete only when you are ready to lose the demo data.

## Interview questions

| Question                                   | Reasoning and short answer                                                                                              | Follow-up                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Why is a second database dangerous?        | In `Connection.run`, one native scope is the commit boundary. A second database introduces two commits and a crash gap. | Would reversing the order help?          |
| Why use both a sequence and an ID?         | `createOutbox` assigns order locally. UUIDs let references survive reopens without using list positions.                | Can sequence 9 be the second group?      |
| How do two handles agree on a predecessor? | Both write scopes include the log. The later writer sees the earlier committed entry using `journal.last`.              | What throughput cost follows?            |
| Why avoid inferring every relationship?    | `startGroup` knows document identity. An unrelated string might look like another document's ID.                        | Who knows the draft requires a customer? |
| Why reject an absent parent?               | Requiring earlier groups keeps every edge backward.                                                                     | What would pruning require?              |
| Why keep a delete entry?                   | The business row disappears but later reuse must still find its predecessor.                                            | How does this affect data retention?     |
| Can a committed group prove delivery?      | `inspectOutbox` reads local storage only. No remote receipt exists.                                                     | What if an acknowledgement were lost?    |

Find the symbols using [the source trace](02-source.md).

## Optional independent exercises

- **Beginner.** Count pending inserts, updates and deletes without exposing document values. First hint — start with `db.outbox.list()`. Second hint — reduce each group's mutations into three counters. Verify with the prediction exercise.
- **Intermediate.** Build a dependency diagram for the demo. First hint — map group IDs to positions. Second hint — flag edges whose target position is greater than or equal to their source. Test a deliberately malformed graph in memory.
- **Advanced.** Compare the storage cost of 100 independent updates with one group of 100 updates in two disposable databases. First hint — check group count and mutation count separately. Second hint — compare serialized byte estimates with elapsed time. Explain why an estimate cannot measure physical IndexedDB allocation exactly.

## Self-assessment

Explain the two failure directions, trace one group through the five files, draw the dependency graph, distinguish the two version fields and explain v1 preservation. Give yourself one point per demonstration. At five, teach the example from memory. Otherwise repeat the corresponding lab.

Phase 3 is planned to define a shared protocol and transactional backend adapters. Authorization, receipts and committed change ordering need their own evidence before any remote guarantee. See [the roadmap](../../ROADMAP.md).

[Phase 2 reading path](README.md)
