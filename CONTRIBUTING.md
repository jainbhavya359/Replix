# Contributing

Read [the working agreement](AGENTS.md), [current status](PROGRESS.md) and the [Phase 5 brief](phases/phase-05.md). Follow the [setup guide](README.md). Keep the pnpm lockfile with dependency edits. All examples use synthetic data.

1. Start with a failing behavior in [the shared suite](tests/contracts/suite.ts) or an adapter-specific test. For backend behavior start with [the server contract tests](tests/server/suite.ts) and run `pnpm test:server` against the disposable real engines. For replication, exercise [local failure injection](tests/contracts/sync.test.ts), [both engines](tests/server/sync.ts) and [Chromium over HTTP](tests/server/browser.ts). For policies, cover [local review](tests/contracts/conflicts.test.ts), [both engines](tests/server/conflicts.ts) and the [public example](docs/api/conflicts-example.ts). Install the Playwright browser before running server tests. Add compile-time cases in [tests/types.ts](tests/types.ts) and cover visible behavior in [Playwright](tests/e2e/playground.spec.ts).
2. Keep core independent of browser APIs. Import packages by public name in consumers. Run `pnpm sdk` when editing libraries. Watch the effect in the playground after restarting Vite.
3. Describe changed guarantees and data preservation in [the API guide](docs/api/README.md). Update related lessons and decisions. For internal version changes, test the old layout, upgrades and abort paths. Avoid resets. Preserve the original schema until migration is explicit and tested.
4. Run `pnpm exec prettier --write .` for formatting, inspect the diff and run `pnpm check`. Record actual results, skips, risks and next action in [progress](PROGRESS.md).

Do not add credentials, real business data or raw payload logs. Publishing, deployment, license selection and pushing commits require explicit permission.
