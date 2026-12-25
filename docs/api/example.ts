import { createDatabase, ReplixError } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import { businessSchema } from "../../apps/playground/src/business.js";

export async function demo() {
  const db = await createDatabase({
    name: "lesson-" + crypto.randomUUID(),
    schema: businessSchema,
    storage: indexedDBStorage(),
  });
  try {
    const customers = db.collection("customers");
    const products = db.collection("products");
    const customer = {
      id: crypto.randomUUID(),
      name: "Asha",
      city: "Delhi",
      vip: true,
    };
    const product = { id: "p1", name: "Notebook", pricePaise: 9900, stock: 4 };
    await products.insert(product);
    try {
      await db.transaction(["customers", "products"], async (tx) => {
        await tx.collection("customers").insert(customer);
        await tx.collection("products").insert(product);
      });
    } catch (error) {
      if (!(error instanceof ReplixError) || error.code !== "DUPLICATE")
        throw error;
    }
    const afterAbort = await customers.get(customer.id);
    await customers.insert(customer);
    const matches = await customers.find({ city: "Delhi" });
    await customers.update(customer.id, { city: "Mumbai" });
    return { afterAbort, matches, final: await customers.get(customer.id) };
  } finally {
    await db.deleteDatabase();
  }
}
