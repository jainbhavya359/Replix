# 4 · The cursor that skipped an order

Imagine this flawed feed.

1. Writer A reserves position 8 and pauses.
2. Writer B reserves 9 and commits.
3. The reader sees 9 and saves its cursor.
4. A commits 8. A query for positions greater than 9 misses A forever.

A globally unique number alone cannot fix that schedule. In both adapters the tenant clock stays locked through the commit. B must wait or retry. A reader can see an earlier committed prefix while the writer is active. It cannot observe A's provisional group.

[page](../../packages/server/src/index.ts) asks the adapter for `limit + 1` readable groups. For limit 2 and groups A, B, C, the response contains A and B. C proves there is more. The cursor points to B, so the next request includes C. At an empty tail the previous cursor is retained.

The random cursor locates a group. The handler still authenticates and authorizes each call. The adapter filters by tenant and readable collection before applying the limit. The handler removes unreadable mutations inside mixed groups. A changed permission set may need a fresh scan from the beginning. The server cannot erase already cached data on a device.

**Try it.** Filter `never exposes provisional`. The suite wraps a real transaction, pauses after the callback's physical writes, starts five other submissions and reads the feed. Expect an empty page before release, six distinct groups afterward, and a later seventh group reachable from the last cursor. Filter `projects allowed` to see a private group skipped and only the readable part of a mixed group returned.

**Prediction.** What happens when a reader passes a cursor from a different shop? Filter `isolates records`. The server returns CURSOR without disclosing that shop's data.

[Next](05-practice.md)
