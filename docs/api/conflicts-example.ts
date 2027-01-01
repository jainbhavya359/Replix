import { createDatabase, stockMovements, reconcileStock } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import {
  createSyncClient,
  httpTransport,
  type HttpOptions,
} from "@replix/sync";

// Use the same schema on the service and both devices.
export const counterSchema = {
  customers: {
    policy: "fields",
    fields: { name: "nonempty", city: "nonempty" },
  },
  movements: stockMovements,
} as const;

export async function openCounter(name: string, account: HttpOptions) {
  const db = await createDatabase({
    name,
    schema: counterSchema,
    storage: indexedDBStorage(),
  });
  const client = createSyncClient({
    database: db,
    transport: httpTransport(account),
    pageSize: 1,
  });
  const movements = db.collection("movements");
  return {
    db,
    client,
    customers: db.collection("customers"),
    movements,
    async stock(productId: string, opening: number) {
      const entries = await movements.find({ productId });
      return reconcileStock(productId, opening, entries);
    },
  };
}
