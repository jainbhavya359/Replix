# 1 · What does a writer actually know?

Asha was created on a device and edited twice. Local base 2 tells you how many earlier mutations this browser saw. A colleague might have committed version 7 remotely. Sending 2 as the server base would assert a fact the browser cannot prove.

[Write](../../packages/protocol/src/index.ts) is a discriminated union. The field `operation` chooses one legal combination of base and value.

| Intent   | Required evidence                                 |
| -------- | ------------------------------------------------- |
| Insert C | Null base, new key, complete row with matching ID |
| Update C | Positive server version and complete replacement  |
| Delete C | Positive server version and a null value          |

An insert starts at 1. An update with base 1 produces version 2. A second device still holding 1 receives CONFLICT. The server does not merge fields. A delete at base 2 leaves a tombstone at 3.

## Authentication versus authorization

A client could claim to belong to any shop in its JSON. [createHandler](../../packages/server/src/index.ts) instead sends a bearer credential to the host verifier. The returned principal says which tenant, user and actions are permitted. The handler intersects grants with the host's schema. [parseCommit](../../packages/server/src/validate.ts) checks every mutation before the database transaction begins. The shared core validator checks business document shape. A further host rule can reject a valid number that exceeds a business limit.

`Record<string, readonly Action[]>` describes the collection-to-actions mapping. TypeScript cannot verify external JSON. The runtime guards, including `asserts value is ...`, throw on invalid input and narrow the value in subsequent TypeScript code.

**Try it.** Run the filter `authenticates both`. Missing credentials yield 401, a tenant in the body yields 400 and a group containing a forbidden product write yields 403. The first customer remains absent. Run `validates the wire` to see a stock of 1001 fail the shop rule despite being a nonnegative integer. The group rolls back.

**Question.** Why permit a different subject to read a customer while denying them the creator's receipt? Read grants describe visible data. A receipt retry also asserts ownership of the original command.

[Next](02-commit.md)
