import type { Write, Commit } from "@replix/protocol";
// @ts-expect-error a local row without a server version cannot authorize an update
const unversioned: Write = {
  id: "m",
  collection: "customers",
  documentId: "c",
  operation: "update",
  baseVersion: null,
  value: { id: "c" },
};
void unversioned;
const spoofed: Commit = {
  protocol: 1,
  groupId: "g",
  dependsOn: [],
  mutations: [],
  // @ts-expect-error tenant authority belongs to the server
  tenant: "other",
};
void spoofed;
import { createDatabase } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
const db = await createDatabase({
  name: "types",
  storage: indexedDBStorage(),
  schema: {
    customers: {
      fields: {
        name: "string",
        vip: "boolean",
        address: { object: { city: "string" } },
        notes: { optional: "string" },
      },
    },
    products: { fields: {} },
  },
});
const rows = db.collection("customers");
// @ts-expect-error group dependencies must be string IDs
db.transaction(["customers"], async () => {}, { dependsOn: [42] });
// @ts-expect-error consumers cannot append or acknowledge entries
db.outbox.append({});
// @ts-expect-error the private store is outside the business schema
db.collection("_outbox");
// @ts-expect-error pending groups are read-only
(await db.outbox.list()).pop();
// @ts-expect-error unknown collection
db.collection("orders");
// @ts-expect-error typo in field
rows.find({ ciyt: "Delhi" });
// @ts-expect-error filter value must be boolean
rows.find({ vip: 1 });
// @ts-expect-error nested filters unsupported
rows.find({ address: { city: "Delhi" } });
// @ts-expect-error cannot change id
rows.update("a", { id: "b" });
// @ts-expect-error optional means absent
rows.update("a", { notes: undefined });
// @ts-expect-error wrong field type
rows.update("a", { name: 42 });
// @ts-expect-error missing fields
rows.insert({ id: "b" });
// @ts-expect-error invalid nested field
rows.insert({ id: "b", name: "A", vip: true, address: { city: false } });
db.transaction(["customers"], async (tx) => {
  // @ts-expect-error outside transaction scope
  tx.collection("products");
});
