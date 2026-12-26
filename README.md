# Replix

**A local TypeScript database for an existing web app.** Phase 2 saves each business change and its pending mutation together in IndexedDB. Typed collections, equality queries and multi-store transactions remain available. The browser playground uses the same public API a consumer would import.

Replix and @replix are working names. All packages are private. No server, replication, authentication, app caching, published package or distribution license is included.

## Configuration

No `.env` file is required. This workspace uses a local database name and the [playground schema](apps/playground/src/business.ts). There is no server URL, API key or database credential to configure. The PowerShell environment variables below point to local development tools. They do not configure Replix. Keep secrets out of browser code. Git ignores `.env*` files.

## Run the playground

Use Node 22.17.1 (tested) and pnpm 10.28.2 (pinned). From the repository root run

```sh
pnpm install
pnpm dev
```

Open the URL printed by Vite. Keep the same host, port and browser profile when testing persistence. Restart the dev command after SDK source edits to rebuild its public exports.

### Windows PowerShell without pnpm on PATH

With the Corepack included in the tested Node installation, run this in the repository. It keeps pnpm and the browser download here, requires no PowerShell execution policy change and applies to this terminal only.

```powershell
$env:COREPACK_HOME = "$PWD/.tools/corepack"
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD/.tools/browsers"
$env:npm_config_store_dir = "$PWD/.tools/store"
$env:XDG_CACHE_HOME = "$PWD/.tools/cache"
New-Item -ItemType Directory -Force .tools | Out-Null
corepack.cmd enable pnpm --install-directory .tools
$env:Path = "$PWD/.tools;$env:Path"
pnpm.cmd install
pnpm.cmd dev
```

Use `pnpm.cmd` for the commands below in that terminal. Stop Vite with Q then Enter.

## Five-minute demo

1. In a fresh profile verify **Open**, zero customers and zero products. **Seed data** adds five synthetic customers and three products in a single transaction. Reload with the server running. Close and open the database. Both counts should survive without another seed.
2. Choose **Query lab**. Run **City**, **VIP**, then **City + VIP**. Expect two indexed matches, two scanned matches and one indexed match. Timings vary. The Records search box filters already loaded results in memory.
3. In **Transaction lab** choose **Duplicate ID**. The customer insert succeeds provisionally. A repeated product key aborts the whole group. Compare counts and both missing IDs. Try **Invalid stock**, then **Commit group**. Only the last run adds one of each. Inspect **Operation log**.
4. With the page loaded, disable networking in browser developer tools. In **Records** create a record, click its name to inspect and edit it, then delete it. Restore networking before reloading. Loading the application itself offline needs separate caching.
5. For disposable data only, **Clear records** queues deletes and retains earlier values in pending groups. **Delete database** removes the database and all pending history after confirmation. **Open** creates it again.

## Phase 2 demo

Use a fresh origin or profile and seed once. Open **Outbox**. The eight records belong to one pending group. Expand it to see the group's ID, sequence and eight mutation IDs. Select **Add dependent product**. Group 2 depends on Group 1. Close and reopen, then reload and compare the IDs. Use **Refresh groups** for changes from another tab.

Now run **Duplicate ID** in Transaction lab. Compare `pendingGroups` as well as both business counts before and after. All three counts stay unchanged. A successful **Commit group** adds two records and one group.

Existing compatible Phase 1 databases upgrade to native v2 on open. Their existing records stay in place with no fabricated history. An older SDK cannot open the upgraded database. The outbox grows with every successful write. No remote delivery or acknowledgement is implemented. Read [the outbox guide](docs/api/outbox.md) and [Phase 2 lessons](learn/02-outbox/README.md).

## Use the SDK

Inside the workspace, build with `pnpm build`. This browser example uses a separate database and fresh IDs on each run.

```ts
import { createDatabase } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";

const db = await createDatabase({
  name: "quick-start",
  storage: indexedDBStorage(),
  schema: {
    customers: {
      fields: { name: "nonempty", city: "string" },
      indexes: ["city"],
    },
  },
});
const customers = db.collection("customers");
const id = crypto.randomUUID();
await customers.insert({ id, name: "Asha", city: "Delhi" });
const rows = await customers.find({ city: "Delhi" });
await customers.update(id, { city: "Mumbai" });
const pending = await db.outbox.list();
db.close();
```

Run the related [walkthrough with rollback](docs/api/example.ts) using `pnpm exec vitest run tests/contracts/example.test.ts`. It deletes only its own randomly named lesson database. See [API semantics](docs/api/README.md) for the lifecycle, query rules, diagnostics and failure cases.

## Layout and checks

```text
apps/playground            Vite, TypeScript and the synthetic business schema
packages/core              schema → collection methods → storage contract
packages/storage-indexeddb Dexie adapter → browser IndexedDB
tests/contracts            reusable suite, adapter cases, examples and local links
tests/e2e                  Playwright against the built app
tests/types.ts             compiler rejection cases
docs/api, docs/decisions   guarantees and trade-offs
learn/01-local-database    16 lessons and experiments
learn/02-outbox            transaction traces, migration, dependency labs and review
```

| Command                                              | Purpose                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| `pnpm exec playwright install chromium --only-shell` | Install the browser used by the headless suite                             |
| `pnpm build`                                         | Compile both SDK packages, type-check consumers and bundle the playground  |
| `pnpm test`                                          | Run Vitest, including fake IndexedDB                                       |
| `pnpm test:e2e`                                      | Build, serve on loopback port 4173, exercise Chromium and close the server |
| `pnpm typecheck`                                     | Check strict TypeScript, negative tests and example                        |
| `pnpm lint`                                          | ESLint                                                                     |
| `pnpm format:check`                                  | Prettier                                                                   |
| `pnpm check`                                         | Lint, formatting, tests and end-to-end build with type checks              |

## Boundaries and project guides

Storage belongs to this origin and profile. Users can clear it and the browser can evict it. A local commit has no remote backup. The internal v1 upgrade keeps the same business schema. Business schema migrations and live cross-tab subscriptions remain future work. Reads materialize result sets. Keep transaction callbacks short and await only scoped database operations. A timer or network request may allow early commit.

Start with the [learning path](learn/README.md), [architecture](ARCHITECTURE.md) and [decision records](docs/decisions/README.md). The handoff is maintained in [agent instructions](AGENTS.md), [progress and evidence](PROGRESS.md), [product](PRODUCT.md), [roadmap](ROADMAP.md), [teaching guide](LEARNING.md), [Phase 1 brief](phases/phase-01.md) and [Phase 2 brief](phases/phase-02.md). See [contributing](CONTRIBUTING.md) before changing the API.
