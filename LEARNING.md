# Teach through the implementation

The learner is a CS undergraduate familiar with C++ DSA, JS/TS, React, Next.js, Node, Express, MongoDB, Mongoose, PostgreSQL and academic distributed systems. Assume limited experience implementing storage engines, SDKs and replication protocols. Use business examples. Explain advanced TypeScript syntax as it appears.

## During development

At each milestone, explain the problem, the simplest attempt, a failure case, the chosen solution and its trade-off. Point to the real source file and symbol. Give a small experiment and expected observation. Explain what is provided by the platform, a dependency and Replix itself. Continue implementing without waiting for a quiz answer.

For example, insert a customer and then attempt a duplicate product in one transaction. Ask which records should remain. Show the actual callback, adapter calls, abort and final read. Contrast with two independent writes. Explain why a success event must wait for commit.

## Phase 1 study materials to create

Create learn/README.md with a reading path, learn/glossary.md and 16 focused, numbered Markdown lessons under learn/01-local-database/. Use the following outline.

1. Why Replix exists, caching versus local writes, offline boundaries and Solicio.
2. RAM, cookies, localStorage, sessionStorage, IndexedDB, quotas, eviction and device loss.
3. IndexedDB stores, keys, indexes, cursors, upgrades and transaction lifetime. Compare one raw IndexedDB example with Dexie and Replix.
4. Monorepo, workspace dependencies, compilation, exports and the SDK import path.
5. Explain actual generics, keyof, indexed access, inference, mapped or conditional types used and runtime validation with small examples.
6. Compare a tightly coupled implementation with the adapter contract. Trace dependency inversion and runtime dispatch.
7. SQL and NoSQL mapping, portable identities, serialization, future MongoDB and PostgreSQL writes, Prisma/Mongoose integration and managed writes versus change capture.
8. Trace insert, get, find, update, delete and count from the playground through actual functions to storage and back. Include failures.
9. Work through a small dataset using indexed and scanned paths. Explain performance limits and multi-field filtering.
10. ACID, isolation, concurrent writes, transaction lifetime and a failed multi-store sale. Separate local guarantees from future server guarantees.
11. Typed errors, causes, asynchronous propagation, diagnostics, timing and privacy.
12. Ordered source reading guide with dependencies, callers, purpose and a Mermaid sequence diagram using actual module names.
13. At least 15 hands-on experiments with steps, expected result and explanation. Include browser storage inspection, refresh, disconnect, duplicate, index versus scan, rollback, lifecycle, invalid types, invalid runtime values and isolation.
14. At least 20 interview questions across difficulty levels. Include the concept, reasoning approach, concise answer, deeper explanation, code reference and follow-up.
15. Independent coding exercises by difficulty with progressive hints before optional separate solutions. Leave the exercises for the learner.
16. Summary, limitations, self-assessment and the motivation for an atomic outbox.

Keep lessons grounded in tested code. Verify local links and example imports. Prefer short snippets, worked traces, diagrams and official documentation links. Avoid repeating chapters. Future phases should have equivalent focused learning material appropriate to their scope.
