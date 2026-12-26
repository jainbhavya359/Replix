# 3 · Order, identity and dependencies

Suppose a shop saves a customer, starts a provisional draft, edits the customer, and then enters an unrelated product.

| Group | Business change              | Local base | Direct parents | Reason                              |
| ----- | ---------------------------- | ---------- | -------------- | ----------------------------------- |
| A     | Insert customer C            | 0          | None           | First local write                   |
| B     | Insert draft D referencing C | 0          | A              | App declares that D requires C      |
| C1    | Edit customer C              | 1          | A              | Same key as A                       |
| P     | Insert unrelated product     | 0          | None           | No earlier operation on the product |

The sequence orders local writes. The edges express business prerequisites. P comes last but has no dependency on the draft. B and C1 share a parent without depending on each other.

```ts
const parent = await db.transaction(["customers"], async (tx) => {
  await tx.collection("customers").insert(customer);
  return tx.groupId;
});
await db.transaction(
  ["drafts"],
  async (tx) => {
    await tx.collection("drafts").insert(draft);
  },
  { dependsOn: [parent] },
);
```

See [the full runnable version](../../docs/api/outbox-example.ts). The SDK cannot infer that an arbitrary string field refers to a customer. It can infer a connection when two operations share the exact pair of collection name and document ID. A later delete keeps the key in history. Recreating that key follows the delete.

### A graph argument from DSA

Think of one vertex per committed group. Draw an arrow from a group to each prerequisite. Every arrow ends at a smaller sequence. A cycle would require a strictly decreasing sequence to return to its starting value. That is impossible. This proof depends on validating parents inside the shared write scope and rejecting a reused group ID. A read-only transaction creates no vertex.

### A sequence is local

The first eight seeded mutations use eight sequence positions. The next group's first position can be 9, even though the playground calls it Group 2. UUIDs carry identity across reloads. The local sequence tells us nothing about another device's order. A local base of 2 counts two preceding operations on this key. The server version remains unknown.

**Experiments.** Run `pnpm exec vitest run tests/contracts/outbox-example.test.ts`. Expect A, B and C1 with parent lists empty, A and A again. Run `pnpm exec vitest run tests/contracts/indexeddb.test.ts -t "two handles"` to check a chain of edits across connections. Finally, try `-t "explicit dependencies"` in the same command. A parent ID from another database is rejected before the callback executes.

[Next lesson](04-upgrade.md)
