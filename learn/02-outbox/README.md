# Phase 2 · Follow a pending change

Start with [the demo](../../README.md) and open **Outbox** after seeding a fresh profile. You should see one group with eight operations. Think of the group's ID as the identity of one local commit. One commit can contain many commands.

1. [Make the record and mutation inseparable](01-atomicity.md)
2. [Follow the code from a click to a committed group](02-source.md)
3. [Work through order, versions and dependencies](03-dependencies.md)
4. [Upgrade safely and test failure directions](04-upgrade.md)
5. [Practice, interview questions and self-assessment](05-practice.md)

Use the [glossary](../glossary.md) and [API reference](../../docs/api/outbox.md) as needed. Run commands from the root. Use `pnpm.cmd` in the configured Windows terminal. The [compiled example](../../docs/api/outbox-example.ts) uses its own disposable database. There is no server to configure or .env file to create.

**Success criterion.** You can predict both the business state and the pending history after a failed transaction, explain your prediction and verify it by reopening.
