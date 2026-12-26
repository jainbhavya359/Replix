import {
  createIcons,
  Table2,
  Inbox,
  ScanSearch,
  Layers,
  List,
  Database as IconDatabase,
  HardDrive,
  Sprout,
  Plus,
  Users,
  Package,
  Search,
  Play,
  Terminal,
  Info,
} from "lucide";
import { createDatabase, ReplixError, ValidationError } from "@replix/core";
import type { Database, Diagnostic, MutationGroup } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import { businessSchema, sampleCustomers, sampleProducts } from "./business";
import type { Customer, Product } from "./business";
import "./style.css";

createIcons({
  icons: {
    Table2,
    Inbox,
    ScanSearch,
    Layers,
    List,
    Database: IconDatabase,
    HardDrive,
    Sprout,
    Plus,
    Users,
    Package,
    Search,
    Play,
    Terminal,
    Info,
  },
});
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const detail = el("detail") as HTMLDialogElement;
const editor = el("editor") as HTMLDialogElement;
const show = (id: string, value: string) => {
  el(id).textContent = value;
};
const json = (value: unknown) => JSON.stringify(value, null, 2);
const groups = ["customers", "products"] as const;
type Group = (typeof groups)[number];
let db: Database<typeof businessSchema>;
let group: Group = "customers";
let records: { customers: Customer[]; products: Product[] } = {
  customers: [],
  products: [],
};
let selected: Customer | Product | undefined;
let pendingCount = 0;
const parentGroup = el("parent") as HTMLSelectElement;

// Only render IDs and operation metadata. The outbox also holds the original values.
function renderOutbox(groups: readonly MutationGroup[]) {
  pendingCount = groups.length;
  const previous = parentGroup.value;
  parentGroup.replaceChildren();
  el("queue").replaceChildren();
  show("pending", db?.isOpen() ? String(groups.length) : "–");
  show(
    "outbox-count",
    groups.length + " pending " + (groups.length === 1 ? "group" : "groups"),
  );
  const labels = new Map(
    groups.map((group, index) => [group.id, "Group " + (index + 1)]),
  );
  for (const group of groups) {
    const label = labels.get(group.id)!;
    parentGroup.add(new Option(label + " · " + group.id, group.id));
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const parents = group.dependsOn.map((id) => labels.get(id)).join(", ");
    summary.textContent =
      label +
      " · " +
      group.mutations.length +
      (group.mutations.length === 1 ? " mutation" : " mutations") +
      (parents ? " · depends on " + parents : " · independent");
    const info = document.createElement("pre");
    info.textContent = json({
      id: group.id,
      sequence: group.sequence,
      dependsOn: group.dependsOn,
      mutations: group.mutations.map(
        ({ id, operation, collection, documentId, localBaseVersion }) => ({
          id,
          operation,
          collection,
          documentId,
          localBaseVersion,
        }),
      ),
    });
    details.append(summary, info);
    el("queue").append(details);
  }
  if (labels.has(previous)) parentGroup.value = previous;
  else if (!groups.length)
    parentGroup.add(new Option("Create or edit a record first", ""));
}
let busy = false;
let lastFind: Diagnostic | undefined;

function cells(row: HTMLTableRowElement, values: string[], tag = "td") {
  for (const value of values) {
    const cell = document.createElement(tag);
    cell.textContent = value;
    row.append(cell);
  }
}
function log(event: Diagnostic) {
  if (event.operation === "find") lastFind = event;
  const body = el("events");
  const row = document.createElement("tr");
  cells(row, [
    event.operation,
    event.collection ?? "—",
    event.code ?? event.outcome,
    event.path ?? "—",
    event.elapsedMs.toFixed(1) + " ms",
  ]);
  body.prepend(row);
  if (body.children.length > 100) body.lastElementChild?.remove();
  if (event.outcome === "blocked") {
    render();
    show(
      "error",
      event.operation === "open"
        ? "Upgrade pending. Close older tabs using this database."
        : "Deletion pending. Close other tabs using this database.",
    );
  }
}
function render() {
  const open = db?.isOpen() ?? false;
  show("state", open ? "Open" : "Closed");
  el("state").classList.toggle("live", open);
  show("engine", db ? db.engine + " · v" + db.version : "IndexedDB");
  show("toggle", open ? "Close" : "Open");
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "[data-live],#toggle",
  ))
    button.disabled = busy || (!open && button.id !== "toggle");
  if (!open) {
    records = { customers: [], products: [] };
    detail.close();
    editor.close();
    renderOutbox([]);
    for (const key of ["metrics", "results", "verdict", "before", "after"])
      show(key, "");
  }
  (el("follow") as HTMLButtonElement).disabled = parentGroup.disabled =
    busy || !open || !pendingCount;
  show("nc", open ? String(records.customers.length) : "–");
  show("np", open ? String(records.products.length) : "–");
  for (const key of groups)
    el(key).setAttribute("aria-pressed", String(group === key));
  const head = document.createElement("tr");
  cells(
    head,
    [
      "Name",
      "Record ID",
      ...(group === "customers" ? ["City", "VIP"] : ["Price (paise)", "Stock"]),
    ],
    "th",
  );
  el("columns").replaceChildren(head);
  const term = input("search").value.toLowerCase();
  const rows = records[group].filter((row) =>
    Object.values(row).some((value) =>
      String(value).toLowerCase().includes(term),
    ),
  );
  el("rows").replaceChildren();
  for (const item of rows) {
    const row = document.createElement("tr");
    const link = document.createElement("button");
    link.className = "plain";
    link.textContent = item.name;
    link.disabled = busy;
    link.onclick = () => {
      selected = item;
      show("json", json(item));
      detail.showModal();
    };
    row.insertCell().append(link);
    cells(row, [
      item.id,
      ...("city" in item
        ? [item.city, item.vip ? "Yes" : "No"]
        : [String(item.pricePaise), String(item.stock)]),
    ]);
    el("rows").append(row);
  }
  el("empty").hidden = rows.length > 0;
  show(
    "empty-title",
    !open ? "Database closed" : term ? "No matches" : "No " + group + " yet",
  );
  show(
    "hint",
    !open
      ? "Open the database to browse records."
      : term
        ? "Try a different search."
        : "Seed sample data or create your first record.",
  );
  show(
    "total",
    open
      ? rows.length + " of " + records[group].length + " " + group
      : "Records unavailable",
  );
}
async function refresh() {
  const [customers, products, queue] = await Promise.all([
    db.collection("customers").findAll(),
    db.collection("products").findAll(),
    db.outbox.list(),
  ]);
  records = { customers, products };
  renderOutbox(queue);
  show("results", "");
  show("metrics", "");
}
async function action(
  operation: string,
  code: string,
  work: () => Promise<void>,
  reload = true,
) {
  if (busy) return;
  busy = true;
  render();
  show("notice", "");
  show("error", "");
  show("code", code);
  const start = performance.now();
  try {
    await work();
    show("error", "");
    log({
      operation,
      outcome: "completed",
      elapsedMs: performance.now() - start,
    });
    show("notice", operation + " completed");
    if (reload && db.isOpen()) {
      try {
        await refresh();
      } catch {
        db.close();
        show(
          "error",
          "Action completed. Refresh failed. Reopen to verify the stored state.",
        );
      }
    }
  } catch (error) {
    const known =
      error instanceof ReplixError
        ? error
        : new ReplixError("STORAGE", "Could not complete the action");
    show("error", known.code + " · " + known.message);
    log({
      operation,
      outcome: "failed",
      code: known.code,
      elapsedMs: performance.now() - start,
    });
  } finally {
    busy = false;
    render();
  }
}
function open() {
  return action(
    "Open",
    `const db = await createDatabase({
  name: "business-demo",
  schema: businessSchema,
  storage: indexedDBStorage()
})`,
    async () => {
      db = await createDatabase({
        name: "business-demo",
        schema: businessSchema,
        storage: indexedDBStorage(),
        onDiagnostic: log,
      });
    },
  );
}
const begin = 'await db.transaction(["customers", "products"], async tx => {';
el("toggle").onclick = () =>
  db?.isOpen() ? action("Close", "db.close()", async () => db.close()) : open();
el("destroy").onclick = () => {
  if (
    confirm(
      "Permanently delete business-demo, all records and all pending groups?",
    )
  )
    void action("Delete database", "await db.deleteDatabase()", () =>
      db.deleteDatabase(),
    );
};
el("clear").onclick = () => {
  if (
    confirm(
      "Clear all customers and products? This queues deletes and retains earlier outbox values.",
    )
  )
    void action(
      "Clear",
      begin +
        `
  for (const key of ["customers", "products"] as const) {
    const table = tx.collection(key)
    for (const row of await table.findAll()) await table.delete(row.id)
  }
})`,
      () =>
        db.transaction(groups, async (tx) => {
          for (const key of groups) {
            const table = tx.collection(key);
            for (const row of await table.findAll()) await table.delete(row.id);
          }
        }),
    );
};
el("reload-outbox").onclick = () =>
  action(
    "Refresh groups",
    "const groups = await db.outbox.list()",
    async () => {
      renderOutbox(await db.outbox.list());
    },
    false,
  );
el("follow").onclick = () =>
  action(
    "Add dependent product",
    `await db.transaction(["products"], async tx => {
  await tx.collection("products").insert(product)
}, { dependsOn: [parentId] })`,
    async () => {
      // This relationship crosses document IDs, so the application declares it explicitly.
      const parentId = parentGroup.value;
      const product = {
        id: crypto.randomUUID(),
        name: "Sample refill",
        pricePaise: 1200,
        stock: 1,
      };
      await db.transaction(
        ["products"],
        async (tx) => {
          await tx.collection("products").insert(product);
        },
        { dependsOn: [parentId] },
      );
    },
  );
el("seed").onclick = () =>
  action(
    "Seed",
    begin +
      `
  await tx.collection("customers").insertMany(sampleCustomers)
  await tx.collection("products").insertMany(sampleProducts)
})`,
    () =>
      db.transaction(groups, async (tx) => {
        await tx.collection("customers").insertMany(sampleCustomers);
        await tx.collection("products").insertMany(sampleProducts);
      }),
  );
for (const key of groups)
  el(key).onclick = () => {
    group = key;
    input("search").value = "";
    render();
  };
input("search").oninput = render;
el("dismiss").onclick = () => detail.close();
el("remove").onclick = () => {
  if (!selected || !confirm("Delete this record?")) return;
  const id = selected.id;
  detail.close();
  void action(
    "Delete",
    `await db.collection("${group}").delete(id)`,
    async () => {
      if (!(await db.collection(group).delete(id)))
        throw new ReplixError("MISSING", "Already removed");
    },
  );
};
function edit(row?: Customer | Product) {
  selected = row;
  detail.close();
  show("form-title", row ? "Edit record" : "New record");
  input("id").value = row?.id ?? crypto.randomUUID();
  input("id").readOnly = !!row;
  input("name").value = row?.name ?? "";
  input("place").value = row && "city" in row ? row.city : "";
  input("member").checked = !!row && "vip" in row && row.vip;
  input("stock").value = String(row && "stock" in row ? row.stock : 0);
  input("price").value = String(
    row && "pricePaise" in row ? row.pricePaise : 0,
  );
  el("customer-fields").hidden = group !== "customers";
  el("product-fields").hidden = group !== "products";
  input("place").required = group === "customers";
  editor.showModal();
  input("name").focus();
}
el("create").onclick = () => edit();
el("edit").onclick = () => edit(selected);
el("cancel").onclick = () => editor.close();
el("form").onsubmit = (event) => {
  event.preventDefault();
  const id = input("id").value;
  const name = input("name").value;
  const updating = !!selected;
  editor.close();
  void action(
    updating ? "Update" : "Insert",
    `await db.collection("${group}").${updating ? "update(id, changes)" : "insert({ id, ...fields })"}`,
    async () => {
      if (group === "customers") {
        const table = db.collection("customers");
        const fields = {
          name,
          city: input("place").value,
          vip: input("member").checked,
        };
        if (updating) await table.update(id, fields);
        else await table.insert({ id, ...fields });
      } else {
        const table = db.collection("products");
        const fields = {
          name,
          stock: input("stock").valueAsNumber,
          pricePaise: input("price").valueAsNumber,
        };
        if (updating) await table.update(id, fields);
        else await table.insert({ id, ...fields });
      }
    },
  );
};
for (const [key, value] of Object.entries({
  city: { city: "Delhi" },
  vip: { vip: true },
  both: { city: "Delhi", vip: true },
})) {
  el(key).onclick = () => {
    input("filter").value = JSON.stringify(value);
  };
}
el("run").onclick = () =>
  action(
    "Query",
    'const matches = await db.collection("customers").find(filter)',
    async () => {
      show("results", "");
      show("metrics", "");
      let filter: unknown;
      try {
        filter = JSON.parse(input("filter").value);
      } catch {
        throw new ValidationError("Enter valid JSON");
      }
      const start = performance.now();
      const matches = await db
        .collection("customers")
        .find(filter as Partial<Customer>);
      const duration = performance.now() - start;
      show(
        "metrics",
        matches.length +
          (matches.length === 1 ? " match · " : " matches · ") +
          lastFind?.path +
          " · " +
          duration.toFixed(2) +
          " ms",
      );
      show("results", json(matches));
    },
    false,
  );
for (const mode of ["success", "duplicate", "invalid"]) {
  el(mode).onclick = () =>
    action(
      "Transaction",
      begin +
        `
  await tx.collection("customers").insert(customer)
  const products = tx.collection("products")
  await products.insert(product)${mode === "success" ? "" : mode === "duplicate" ? "\n  await products.insert(product)" : "\n  await products.update(product.id, { stock: -1 })"}
})`,
      async () => {
        const customer = { ...sampleCustomers[0]!, id: crypto.randomUUID() };
        const product = { ...sampleProducts[0]!, id: crypto.randomUUID() };
        // Read the outbox outside the business scope. Run this comparison in one
        // tab so another writer cannot change the count between the two reads.
        const snapshot = async () => ({
          pendingGroups: (await db.outbox.list()).length,
          ...(await db.transaction(groups, async (tx) => ({
            customers: await tx.collection("customers").count(),
            products: await tx.collection("products").count(),
            customer:
              (await tx.collection("customers").get(customer.id)) ?? null,
            product: (await tx.collection("products").get(product.id)) ?? null,
          }))),
        });
        show("verdict", "");
        show("after", "—");
        const before = json(await snapshot());
        show("before", before);
        let committed = false;
        let bothAdded = false;
        try {
          await db.transaction(groups, async (tx) => {
            await tx.collection("customers").insert(customer);
            const products = tx.collection("products");
            await products.insert(product);
            bothAdded = true;
            if (mode === "duplicate") await products.insert(product);
            if (mode === "invalid")
              await products.update(product.id, { stock: -1 });
          });
          committed = true;
        } finally {
          show(
            "verdict",
            committed
              ? "Committed · checking stored records"
              : "Failed · checking stored records",
          );
          const result = await snapshot();
          const after = json(result);
          show("after", after);
          show(
            "verdict",
            committed && result.customer && result.product
              ? "Committed · both records present"
              : !committed && bothAdded && before === after
                ? "Rolled back · snapshots match"
                : "Inspect snapshots to verify the outcome",
          );
        }
      },
    );
}
const pages = document.querySelectorAll<HTMLButtonElement>("[data-page]");
function navigate(button: HTMLButtonElement) {
  for (const page of pages) {
    el(page.dataset.page!).hidden = page !== button;
    page.setAttribute("aria-current", page === button ? "page" : "false");
  }
  show(
    "crumb",
    button.dataset.page === "outbox" ? "Outbox" : (button.textContent ?? ""),
  );
}
for (const button of pages) button.onclick = () => navigate(button);
navigate(pages[0]!);
window.addEventListener("focus", () => {
  if (db && !db.isOpen()) render();
});
void open();
