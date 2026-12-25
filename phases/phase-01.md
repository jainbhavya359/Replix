# Phase 1 • Persistent local database SDK

Read [agent instructions](../AGENTS.md), [architecture](../ARCHITECTURE.md) and [teaching requirements](../LEARNING.md). This is the complete implementation request when the user says “Begin Phase 1”.

## 1. Inspect and initialize

Inspect the repository, dependencies, installed tools and Git status. Give a short plan, then proceed through the milestones below. Preserve the handoff documents and any existing work.

Use strict TypeScript, pnpm workspaces, Dexie over IndexedDB, Vite with vanilla TypeScript, Vitest, fake-indexeddb, Playwright Chromium, ESLint and Prettier. Select compatible stable versions. Pin the package manager, include the lockfile and make scripts portable to Windows 11. Choose a small runtime validator if helpful. Keep builds simple.

Create packages/core, packages/storage-indexeddb, apps/playground, tests/contracts, tests/e2e, docs/decisions, docs/api and learn as needed. Use public workspace exports with types. Keep the core free of Dexie, browser-specific storage details and framework dependencies. No speculative packages.

Exclude servers, remote databases, outbox implementation, synchronization, authentication, React, production service workers and third-party replication engines. Do not replace the existing project instructions with generic scaffolding.

## 2. Public contract and document model

Aim for an API like this. The example illustrates intent. Supply a real runtime schema in runnable examples.

```ts
const db = await createDatabase({
  name: "business-demo",
  storage: indexedDBStorage(),
  schema: businessSchema
})
const customers = db.collection("customers")
await customers.insert({ id: "customer-101", name: "Bhavya", city: "Delhi" })
const rows = await customers.find({ city: "Delhi" })
await customers.update("customer-101", { city: "Mumbai" })
```

Infer collection names, fields and values from runtime schema definitions. Prefer a single source of truth. Reject invalid runtime data even if the caller bypasses TypeScript. Provide predictable error classes, stable codes, safe context and useful causes. Distinguish validation, duplicate key, missing document, collection, schema, closed database, transaction and storage failures as applicable.

Use immutable nonempty string IDs supplied by the caller. Demonstrate local UUID generation. Support strings, finite numbers, booleans, null, nested plain objects and arrays. Specify safe numeric limits, optional versus absent fields and unknown fields. Reject unsupported or lossy input, including circular references. Never silently convert special values. Keep business data independent of internal metadata.

## 3. Storage and lifecycle

Define the smallest local contract supporting the required operations. Implement it in the IndexedDB adapter. Use real database transactions. No hidden singleton. Explain how a future SQLite implementation could satisfy the same tests.

Implement initialization, close, reopen, isolation by database name and explicit deletion. Define behavior for multiple connections, blocked deletion, invalid names, permission errors, closed handles and conflicting schemas. Preserve data on incompatible schema requests. Reject unsupported schema changes clearly and document an upgrade path. Test mismatches even when only validation or index definitions differ. State any limits of schema comparison.

## 4. Collections, queries and transactions

Implement insert, atomic insertMany, get, find, findAll, update, delete and count. Define return values, missing-record behavior, empty batches, duplicates and detached results. Validate the complete resulting document after partial updates. Specify array and nested object replacement semantics. Never mutate stored data through returned object references.

Support equality filtering with AND across fields. Specify empty queries, supported field types, nulls, missing fields, booleans and ordering. Use a declared index when applicable and check remaining predicates. Scan when needed. Reject unsupported query forms. Test that execution paths agree. Avoid treating every JSON value as an IndexedDB key. Explain the actual query path without invented statistics.

Provide a scoped API like this.

```ts
await db.transaction(["customers", "products"], async tx => {
  await tx.collection("customers").insert(customer)
  await tx.collection("products").insert(product)
})
```

All operations share one native transaction. On a propagated failure before commit, roll back all writes. Never simulate rollback with reverse writes. Define behavior for caught exceptions, undeclared collections, nested callbacks, expired handles, unrelated asynchronous work and concurrent transactions. Document IndexedDB auto-commit limitations. Do not promise rollback after commit. Explain how Phase 2 could enlist an internal outbox store in this same transaction without adding it now.

Where practical add optional diagnostics for operation, collection, elapsed time, query path and final transaction outcome. Do not log raw documents by default. A throwing listener must not affect the write. Distinguish provisional request completion from commit.

## 5. Browser playground

Build a responsive, accessible developer dashboard with real data from the public SDK only. Show local-only status, database name, open state, engine, version and record counts. Use synthetic customers and products with pricePaise and stock. Allow explicit seeding, browsing, search, details, create, edit and delete. Provide open, close, clear and confirmed database deletion controls. Never seed on reload in a way that masks persistence failures.

Include a query lab with measured timings and actual query path where available. Include a transaction lab with a successful group, deliberate duplicate, validation failure and before/after snapshots proving rollback. Include an operation log with status, timings and safe results or errors. Show the equivalent SDK call for selected actions. Keep the UI usable when storage errors occur. Never display simulated sync status.

## 6. Evidence required

Write tests alongside each milestone. Include reusable adapter contract tests and type-level negative tests. Verify all of the following.

- Database lifecycle, multiple opens, schema conflicts, isolation, closed access, persistence and controlled deletion.
- Valid and invalid CRUD, duplicate keys, atomic batch failure, missing documents, ID immutability, partial update validation, nested values, unsupported input, returned object isolation and counts.
- Index and scan results, combined filters, empty queries, boolean, missing and null handling.
- Multi-store success and single/multi-store rollback on propagated validation, duplicate and explicit exceptions. Cover scope, nesting, expired handles and concurrent writes.
- Invalid collection names, fields, document values, filters and update types rejected by the compiler. Verify built packages through public imports in the consumer app.
- Real Chromium through Playwright. Test persistence after page reload, close/reopen, actual rollback, controls and visible errors. After loading, disable networking and exercise local CRUD. Do not claim cold offline launch.

Provide root commands for pnpm install, pnpm dev, pnpm build, pnpm test, pnpm test:e2e, pnpm typecheck, pnpm lint, pnpm format:check and a combined check. Document browser installation. Execute applicable checks, fix failures and report skips separately. Fake IndexedDB does not establish browser success.

## 7. Teach, document and review

Complete the [learning guide](../LEARNING.md) deliverables. Add a professional README with working quick start, accurate local-only status, demo commands, architecture, limitations and links to handoff files. Include CONTRIBUTING.md, API semantics and concise decisions covering language, storage, dependencies, portable IDs, validation, transactions and deferred sync. For each decision give the problem, alternatives, consequences and when to revisit it.

Review for silent loss, misleading success, unsupported claims, broken links and stale examples. Update [Progress](../PROGRESS.md). Report the implemented architecture, tree, exact commands, observed test results and limitations. Walk through one insert and rollback using actual symbols. Give a manual demo, reading order, five important source files, ten self-check questions and a short Phase 2 preview. End after Phase 1.
