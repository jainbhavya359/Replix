import { createDatabase } from "@replix/core";
import { indexedDBStorage } from "@replix/storage-indexeddb";

// This example owns a disposable database. It never touches the playground.
export async function outboxDemo() {
  const options = {
    name: "outbox-lesson-" + crypto.randomUUID(),
    storage: indexedDBStorage(),
    schema: {
      customers: { fields: { name: "nonempty" } },
      drafts: { fields: { customerId: "nonempty", amountPaise: "uint" } },
    },
  } as const;
  let db = await createDatabase(options);
  try {
    const customerId = crypto.randomUUID();
    const parent = await db.transaction(["customers"], async (tx) => {
      await tx.collection("customers").insert({ id: customerId, name: "Asha" });
      return tx.groupId;
    });
    // A reference in another collection is a business relationship. The SDK
    // cannot infer its meaning from a string field alone.
    await db.transaction(
      ["drafts"],
      async (tx) => {
        await tx
          .collection("drafts")
          .insert({ id: "draft-1", customerId, amountPaise: 9900 });
      },
      { dependsOn: [parent] },
    );
    // Two writes to the same customer are linked automatically.
    await db.collection("customers").update(customerId, { name: "Asha Rao" });
    const before = await db.outbox.list();
    db.close();
    db = await createDatabase(options);
    const after = await db.outbox.list();
    return { before, after, parent };
  } finally {
    if (db.isOpen()) await db.deleteDatabase();
  }
}
