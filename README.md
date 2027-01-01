# Replix

**Local TypeScript collections and a transactional server API for existing applications.** The browser SDK stores records and pending work together in IndexedDB. The optional sync client uploads pending groups and downloads committed changes through an authenticated Fetch handler backed by PostgreSQL or MongoDB.

Replix and @replix are working names. All packages are private. The host application supplies authentication and HTTP hosting. No deployment, cold offline launch, published package or distribution license is included.

## Configuration

No `.env` file is required for the browser or local demo. The [playground](apps/playground/src/business.ts) remains local. For the server tests, [the optional template](.env.example) shows how to locate the database executables. Set these paths in the root `.env` only if discovery fails. The PowerShell variables below point to development tools. Never put server credentials in the browser. The host provides connected driver objects when using the adapters in an application.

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

Existing compatible Phase 1 databases upgrade to native v2 on open. Their existing records stay in place with no fabricated history. An older SDK cannot open the upgraded database. The outbox grows with every successful write. This local playground leaves all groups pending. The separate sync demo below delivers and acknowledges them. Read [the outbox guide](docs/api/outbox.md) and [Phase 2 lessons](learn/02-outbox/README.md).

## Phase 3 server demo

Install local PostgreSQL server tools (`initdb` and `pg_ctl` on PATH) and MongoDB Community Server (`mongod` on PATH or the default Windows 8.0 location). Tested with PostgreSQL 18.1 and MongoDB 8.0.13. Run as an ordinary user on a trusted development machine. Use the [Windows setup above](README.md) and the same terminal for these commands.

```sh
pnpm demo:server
```

The [demo](docs/api/server-example.ts) submits the same authenticated customer command twice to each backend, compares receipts and reads the committed feed. Expect `create-customer`, version 1 and one visible group per backend. The demo selects only two cases. Use the setup below to run the full suite, which also includes Chromium.

The [test launcher](tests/server/engines.ts) creates disposable clusters under `.tools/phase3` on temporary loopback ports, generates a PostgreSQL password and stops its processes on normal teardown. MongoDB runs as a single-member test replica set without database authentication, visible to local processes. Use only synthetic data. No existing database URL or application credentials are used. The server-only demo invokes Fetch in process. The sync demo also starts a temporary loopback HTTP listener.

Read [the server contract](docs/api/server.md), [the Phase 3 brief](phases/phase-03.md) and [lessons](learn/03-server/README.md) for integration details and boundaries.

## Phase 4 sync demo

Use the same two database executables as Phase 3. Install the headless Chromium build once. No new environment variables are needed.

```sh
pnpm exec playwright install chromium --only-shell
pnpm demo:sync
```

1. Watch **Chromium** exercise the [browser example](docs/api/sync-example.ts) in two independent contexts against PostgreSQL. A clerk adds Asha offline. The first reconnect reaches the server and loses the HTTP reply. A reload and another reconnect leave one committed change and two matching databases.
2. Read the **PostgreSQL** and **MongoDB** summaries. Each run loses a receipt, reopens the sender and interrupts the receiver after one page. The receiver resumes for two more pages, edits a customer and deletes another. Both copies finish with one customer, stock 3 and zero pending groups.
3. The demo selects three tests. Run `pnpm test:server` for all server cases. These are automated demonstrations. The ordinary playground stays local. Use the [sync guide](docs/api/sync.md) and [step-by-step lessons](learn/04-sync/README.md) to trace the real requests.

## Phase 5 conflict demo

Use the same two database executables and Chromium installation as Phase 4. Run the automated demonstration with synthetic data in disposable databases.

```sh
pnpm demo:conflicts
```

1. Watch Chromium reconnect, reload a disputed name and apply an explicit choice. Both browser contexts end with the chosen name.
2. On both engines, one device changes a name and the other changes a city. The client combines them, loses a successful reply and replays the prepared update. When both change the name, the demo inspects the original and two candidates before deciding.
3. Follow a stale delete through confirmation and a late edit through review. The deleted customer stays absent. Look for the two stock results. Ten units less three and four leaves three. Two sales of eight leave a shortage of six. A duplicate movement ID contributes once.

Use the [counter example](docs/api/conflicts-example.ts), [policy API](docs/api/conflicts.md) and [five lessons](learn/05-conflicts/README.md). Policies are opt-in schema changes. Keep your current database intact. The playground remains local. Mixed groups and dependent work may require future recovery support.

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
packages/sync              explicit push, pull, HTTP transport and reconnect
packages/protocol          wire types, independent of browser and database drivers
packages/server            authenticated Fetch handler and transaction contract
packages/postgres          PostgreSQL managed writes and feed
packages/mongodb           MongoDB managed writes and feed
tests/server               shared suite and temporary database launcher
tests/contracts            reusable suite, adapter cases, examples and local links
tests/e2e                  Playwright against the built app
tests/types.ts             compiler rejection cases
docs/api, docs/decisions   guarantees and trade-offs
learn/01-local-database    16 lessons and experiments
learn/02-outbox            transaction traces, migration, dependency labs and review
learn/03-server            managed writes, replay and pagination
learn/04-sync              two-client demo, checkpoints and recovery experiments
learn/05-conflicts         three-way merges, durable review, deletion and stock
```

| Command                                              | Purpose                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm exec playwright install chromium --only-shell` | Install the browser used by the headless suite                                       |
| `pnpm build`                                         | Compile all SDK and backend packages, type-check consumers and bundle the playground |
| `pnpm test`                                          | Run Vitest, including fake IndexedDB                                                 |
| `pnpm test:server`                                   | Database contracts, topology checks, sync and Chromium HTTP                          |
| `pnpm demo:conflicts`                                | Disconnected edits, review, deletion and stock on two engines                        |
| `pnpm demo:sync`                                     | Replay, interruption and browser reconnect                                           |
| `pnpm demo:server`                                   | Lost-response demonstration on both engines                                          |
| `pnpm test:e2e`                                      | Build, serve on loopback port 4173, exercise Chromium and close the server           |
| `pnpm typecheck`                                     | Check strict TypeScript, negative tests and example                                  |
| `pnpm lint`                                          | ESLint                                                                               |
| `pnpm format:check`                                  | Prettier                                                                             |
| `pnpm check`                                         | Lint, formatting, local and real database tests, build, type checks and Chromium     |

## Boundaries and project guides

Storage belongs to this origin and profile. Users can clear it and the browser can evict it. A local commit alone gives no remote backup. The internal v1 upgrade keeps the same business schema. Business schema migrations and live cross-tab subscriptions remain future work. Reads materialize result sets. Keep transaction callbacks short and await only scoped database operations. A timer or network request may allow early commit.

Start with the [learning path](learn/README.md), [architecture](ARCHITECTURE.md) and [decision records](docs/decisions/README.md). The handoff is maintained in [agent instructions](AGENTS.md), [progress and evidence](PROGRESS.md), [product](PRODUCT.md), [roadmap](ROADMAP.md), [teaching guide](LEARNING.md), [Phase 1 brief](phases/phase-01.md), [Phase 2 brief](phases/phase-02.md), [Phase 3 brief](phases/phase-03.md), [Phase 4 brief](phases/phase-04.md) and [Phase 5 brief](phases/phase-05.md). See [contributing](CONTRIBUTING.md) before changing the API.
