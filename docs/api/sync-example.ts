import { createDatabase } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";
import {
  createSyncClient,
  httpTransport,
  type HttpOptions,
} from "@replix/sync";

// The host chooses a separate local database per account and supplies live credentials.
export async function openShop(
  name: string,
  account: HttpOptions,
  customerPolicy?: "fields",
) {
  const db = await createDatabase({
    name,
    storage: indexedDBStorage(),
    schema: {
      customers: {
        fields: { name: "nonempty" },
        ...(customerPolicy ? { policy: customerPolicy } : {}),
      },
      products: { fields: { stock: "uint" } },
    },
  });
  const client = createSyncClient({
    database: db,
    transport: httpTransport(account),
    pageSize: 1,
  });
  return { db, client, customers: db.collection("customers") };
}
