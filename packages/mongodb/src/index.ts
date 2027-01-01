import { MongoServerError } from "mongodb";
import type { Db } from "mongodb";
import { ServerError } from "@replix/server";
import type { Backend, Event, SavedReceipt } from "@replix/server";
import type { Change } from "@replix/protocol";

type Clock = { _id: string; gate: number; position: number };
type RecordKey = { tenant: string; collection: string; documentId: string };
type Group = {
  tenant: string;
  groupId: string;
  position: number;
  cursor: string;
  collections: string[];
  operations: string[];
  saved: SavedReceipt;
  event: Event;
};

export async function mongoBackend(db: Db): Promise<Backend> {
  const hello = await db.admin().command({ hello: 1 });
  // Standalone mongod cannot make a multi-document group atomic.
  if (
    (!hello.setName && hello.msg !== "isdbgrid") ||
    !hello.logicalSessionTimeoutMinutes ||
    hello.maxWireVersion < 8
  )
    throw new ServerError("UNSUPPORTED");
  const clocks = db.collection<Clock>("replix_v1_clocks");
  const records = db.collection<{ _id: RecordKey; state: Change }>(
    "replix_v1_records",
  );
  const groups = db.collection<Group>("replix_v1_groups");
  await clocks.createIndex({ position: 1 });
  await records.createIndex({ "_id.tenant": 1 });
  await groups.createIndexes([
    { key: { tenant: 1, groupId: 1 }, unique: true },
    { key: { tenant: 1, position: 1 }, unique: true },
    { key: { tenant: 1, cursor: 1 }, unique: true },
    // The unique multikey index reserves every operation ID in a group.
    { key: { tenant: 1, operations: 1 }, unique: true },
  ]);
  return {
    capabilities: {
      atomicGroups: true,
      conditionalWrites: true,
      committedFeed: true,
    },
    async transact(tenant, work) {
      // This initializes only an empty lock. All business effects happen below.
      await clocks.updateOne(
        { _id: tenant },
        { $setOnInsert: { position: 0, gate: 0 } },
        { upsert: true },
      );
      try {
        return await db.client.withSession((session) =>
          session.withTransaction(
            async () => {
              // Concurrent snapshots cannot both write the same clock. The driver
              // retries a transient conflict with a fresh snapshot and repeats all checks.
              const clock = await clocks.findOneAndUpdate(
                { _id: tenant },
                { $inc: { gate: 1 } },
                { session, returnDocument: "after" },
              );
              if (!clock || !Number.isSafeInteger(clock.position + 1))
                throw new ServerError("UNAVAILABLE");
              return work({
                async receipt(groupId) {
                  return (
                    await groups.findOne(
                      { tenant, groupId },
                      { session, projection: { saved: 1 } },
                    )
                  )?.saved;
                },
                async current(collection, documentId) {
                  return (
                    await records.findOne(
                      { _id: { tenant, collection, documentId } },
                      { session },
                    )
                  )?.state;
                },
                async put(state) {
                  const _id = {
                    tenant,
                    collection: state.collection,
                    documentId: state.documentId,
                  };
                  await records.updateOne(
                    { _id },
                    { $set: { state } },
                    { session, upsert: true },
                  );
                },
                async finish(saved, event) {
                  const position = clock.position + 1;
                  await clocks.updateOne(
                    { _id: tenant },
                    { $set: { position } },
                    { session },
                  );
                  await groups.insertOne(
                    {
                      tenant,
                      position,
                      groupId: event.groupId,
                      cursor: event.cursor,
                      collections: [
                        ...new Set(
                          event.changes.map((change) => change.collection),
                        ),
                      ],
                      operations: event.changes.map((change) => change.id),
                      saved,
                      event,
                    },
                    { session },
                  );
                },
              });
            },
            {
              readPreference: "primary",
              readConcern: { level: "snapshot" },
              writeConcern: { w: "majority" },
            },
          ),
        );
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000)
          throw new ServerError("KEY_REUSE");
        throw error;
      }
    },
    async events(tenant, readable, after, take) {
      const allowed = { tenant, collections: { $in: readable } };
      const options = {
        readConcern: { level: "majority" as const },
        readPreference: "primary" as const,
      };
      let position = 0;
      if (after !== null) {
        const previous = await groups.findOne(
          { ...allowed, cursor: after },
          { ...options, projection: { position: 1 } },
        );
        if (!previous) throw new ServerError("CURSOR");
        position = previous.position;
      }
      const rows = await groups
        .find(
          { ...allowed, position: { $gt: position } },
          { ...options, projection: { event: 1 } },
        )
        .sort({ position: 1 })
        .limit(take)
        .toArray();
      return rows.map((row) => row.event);
    },
  };
}
