# Progress

**Phase 1 complete** · [Run the demo](README.md) or [start the lessons](learn/README.md).

**Next action** — Stop at the Phase 1 boundary. When requested, derive the Phase 2 brief and acceptance tests from the [roadmap](ROADMAP.md) and current implementation. Phases 2–10 are pending.

## Phase 1 checklist

- [x] Inspect repository, toolchain and package boundaries.
- [x] Implement portable schema, errors and storage contracts.
- [x] Implement Dexie adapter, lifecycle and typed CRUD.
- [x] Verify queries, transaction scope and rollback.
- [x] Build the browser playground.
- [x] Verify package consumption, type checks, tests and actual Chromium behavior.
- [x] Finish lessons, decision records and runnable README.
- [x] Review guarantees, limitations and next steps.

## 2026-12-24 · Phase 1 implementation and verification

The starting branch had a one-line tracked README and untracked handoff documents. Preserved those instructions and updated the [architecture](ARCHITECTURE.md). No distribution license, commit, push, publication or deployment. The two SDK packages and playground are private.

- [Core](packages/core/src/index.ts) owns typed collections, validation, query planning, transaction scopes, errors and diagnostics. A declarative field grammar infers rows and supplies a sorted schema signature.
- [IndexedDB adapter](packages/storage-indexeddb/src/index.ts) creates native v1 stores, checks signatures and layouts, handles version changes and uses Dexie 4.4.7 for transactions. Schema changes fail closed. There is no automatic migration.
- [Playground](apps/playground/src/main.ts) consumes public workspace exports. Records, query lab, transaction lab and operation log use local data only. Seeding requires an explicit action.
- [API](docs/api/README.md), [decisions](docs/decisions/README.md), [contributing](CONTRIBUTING.md), [source walkthrough](learn/01-local-database/12.md) and 16 numbered lessons include 20 experiments, 22 interview questions, optional exercises and [ten self-checks](learn/01-local-database/16.md).

### Commands and observed results

Windows PowerShell, Node v22.17.1, Corepack 0.33.0. No global pnpm on PATH. Used the [README PowerShell environment](README.md) for a workspace-local shim, store and browser cache under ignored .tools. Used pnpm.cmd in the shell and pnpm inside package scripts.

| Command                                                                                  | Observed result                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corepack.cmd pnpm@10.28.2 -v` and `corepack.cmd enable pnpm --install-directory .tools` | Pinned manager available after using a writable Corepack home                                                                                                                                                                                                                                                                         |
| `pnpm.cmd install`, then `pnpm.cmd install --frozen-lockfile` after dependency edits     | Four workspace projects. Lockfile current. Replaced deprecated ESLint 9 with 10                                                                                                                                                                                                                                                       |
| `pnpm.cmd exec playwright install chromium --only-shell`                                 | Chrome Headless Shell 161.0.8219.4, Playwright build 1260                                                                                                                                                                                                                                                                             |
| `pnpm.cmd dev --host 127.0.0.1 --port 5175 --strictPort`                                 | Vite served the app. Chromium loaded and seeded it, showing 5 of 5 customers. Stopped the server                                                                                                                                                                                                                                      |
| `pnpm.cmd typecheck` and `pnpm build`                                                    | Strict compiler checks, negative examples, public declarations and Vite bundle passed. Build also runs inside test:e2e                                                                                                                                                                                                                |
| `pnpm.cmd test`                                                                          | 24 passed in three Vitest files. Includes shared contracts, adapter-specific cases, executable example and local Markdown paths                                                                                                                                                                                                       |
| `pnpm.cmd test:e2e`                                                                      | Six passed in real headless Chromium. Verified reload, reopen, controls, offline CRUD after load, duplicate and validation rollback with readback, mobile query paths, raw cursor keys and deletion across tabs. The storage-denial case injects SecurityError. The peer test explicitly dispatches focus to refresh the closed state |
| `pnpm.cmd lint`, `pnpm format:check`                                                     | ESLint and Prettier passed. Formatting applied with `pnpm.cmd exec prettier --write .`                                                                                                                                                                                                                                                |
| `pnpm.cmd check`                                                                         | Passed the combined lint, formatting, Vitest, type checking, build and browser pipeline. Playwright printed a harmless terminal color environment warning                                                                                                                                                                             |
| `node --input-type=module` with README quick start and fake-indexeddb/auto               | One Delhi match and a closed handle. Public core import separately resolved to a function                                                                                                                                                                                                                                             |
| `git diff --check`                                                                       | Passed for tracked changes                                                                                                                                                                                                                                                                                                            |

### Fixes, limits and review

The first query comparison incorrectly expected every VIP to be in Delhi. Corrected the expected predicate and added a same-filter comparison across indexed and unindexed databases. Removed inherited readonly modifiers from detached row types. The first preview child needed manual shutdown on Windows. [In-process preview](tests/preview.ts) now starts and closes cleanly with Playwright.

No required Phase 1 check skipped. Browser coverage is Chromium only. Real permission denial, storage exhaustion, eviction, power loss, other browsers, large datasets, formal accessibility testing and a packed external install remain unverified. Query results are materialized in memory. The UI has no live row subscription. Blocked deletion waits for other connections. A timer can let IndexedDB commit early. The adapter test demonstrates that an error after this boundary can coexist with a saved row.

**Self-assessment** — Evidence covers the [Phase 1 brief](phases/phase-01.md) and local demo. The strongest evidence is failure followed by fresh reads and a Chromium reload. Storage can be lost. No cold offline launch, remote backup, authentication, outbox or synchronization. Phase 2 must plan migration of v1 data and enlist an internal outbox in the same native transaction before claiming durable upload intent.

## Session record format

Append dated entries with the phase, changes, decisions, commands and observed results, unverified behavior, relevant files and next action. Keep the current status at the top consistent with the repository. When resuming, inspect actual files before relying on this checklist.
