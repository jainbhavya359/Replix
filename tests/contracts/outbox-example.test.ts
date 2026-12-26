import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import { outboxDemo } from "../../docs/api/outbox-example.js";
it("reopens the customer and draft example with identical group IDs and dependencies", async () => {
  const { before, after, parent } = await outboxDemo();
  expect(after).toEqual(before);
  expect(after.map((g) => g.dependsOn)).toEqual([[], [parent], [parent]]);
  expect(after.map((g) => g.mutations[0]!.operation)).toEqual([
    "insert",
    "insert",
    "update",
  ]);
});
