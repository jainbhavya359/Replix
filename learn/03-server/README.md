# Phase 3 · One effect across retries

Start with the [server demo setup](../../README.md). Run `pnpm demo:server`. Both adapters should print group create-customer, operation add-1, version 1 and one visible group. This demonstration sends real Fetch requests in process, without a listening HTTP server. All database writes run on actual engines.

1. [From local intent to a verified command](01-contract.md)
2. [Follow one commit through five source files](02-commit.md)
3. [Compare locks, transactions and retries](03-engines.md)
4. [Read pages without losing a commit](04-pages.md)
5. [Failure lab, exercises and self-assessment](05-practice.md)

The experiments use the [shared server suite](../../tests/server/suite.ts). Run `pnpm test:server` for all cases. For one case, first run `pnpm sdk`, then `pnpm exec vitest run tests/server -t "phrase"` using the phrase in a lesson. On Windows use `pnpm.cmd` from the configured PowerShell session. Filtered runs intentionally omit unrelated tests.

Keep [the API reference](../../docs/api/server.md), [glossary](../glossary.md) and [decisions](../../docs/decisions/phase-03.md) nearby. No browser delivery or automatic retry loop is active.
