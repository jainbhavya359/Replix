import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { demo } from "../../docs/api/example.js";
it("runs the public SDK walkthrough", async () => {
  const result = await demo();
  expect(result.afterAbort).toBeUndefined();
  expect(result.matches.map((r) => r.city)).toEqual(["Delhi"]);
  expect(result.final?.city).toBe("Mumbai");
});
