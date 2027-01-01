import type { Pool } from "pg";
import { ServerError } from "@replix/server";
import type { Backend, Event, SavedReceipt } from "@replix/server";
import type { Change } from "@replix/protocol";

// Fixed identifiers keep application collection names in bound parameters.
// A single group row holds both the durable receipt and its immutable feed entry.
const ddl = `
CREATE SCHEMA IF NOT EXISTS replix_v1;
CREATE TABLE IF NOT EXISTS replix_v1.clocks (
 tenant text PRIMARY KEY, position bigint NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS replix_v1.records (
 tenant text NOT NULL, collection text NOT NULL, document_id text NOT NULL,
 state jsonb NOT NULL, PRIMARY KEY (tenant,collection,document_id)
);
CREATE TABLE IF NOT EXISTS replix_v1.groups (
 tenant text NOT NULL, group_id text NOT NULL, position bigint NOT NULL,
 cursor_id text NOT NULL, collections text[] NOT NULL, saved jsonb NOT NULL, event jsonb NOT NULL,
 PRIMARY KEY(tenant,group_id), UNIQUE(tenant,position), UNIQUE(tenant,cursor_id)
);
CREATE TABLE IF NOT EXISTS replix_v1.operations (
 tenant text NOT NULL, operation_id text NOT NULL, PRIMARY KEY(tenant,operation_id)
);`;

export async function postgresBackend(pool: Pool): Promise<Backend> {
  await pool.query(ddl);
  return {
    capabilities: {
      atomicGroups: true,
      conditionalWrites: true,
      committedFeed: true,
    },
    async transact(tenant, work) {
      // Every statement between BEGIN and COMMIT must use this same connection.
      const client = await pool.connect();
      let discard = false;
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        await client.query(
          "INSERT INTO replix_v1.clocks(tenant) VALUES ($1) ON CONFLICT DO NOTHING",
          [tenant],
        );
        await client.query(
          "SELECT position FROM replix_v1.clocks WHERE tenant=$1 FOR UPDATE",
          [tenant],
        );
        const result = await work({
          async receipt(groupId) {
            const { rows } = await client.query<{ saved: SavedReceipt }>(
              "SELECT saved FROM replix_v1.groups WHERE tenant=$1 AND group_id=$2",
              [tenant, groupId],
            );
            return rows[0]?.saved;
          },
          async current(collection, id) {
            const { rows } = await client.query<{ state: Change }>(
              "SELECT state FROM replix_v1.records WHERE tenant=$1 AND collection=$2 AND document_id=$3",
              [tenant, collection, id],
            );
            return rows[0]?.state;
          },
          async put(change) {
            await client.query(
              `INSERT INTO replix_v1.records(tenant,collection,document_id,state) VALUES ($1,$2,$3,$4)
          ON CONFLICT (tenant,collection,document_id) DO UPDATE SET state=excluded.state`,
              [tenant, change.collection, change.documentId, change],
            );
          },
          async finish(saved, event) {
            await client.query(
              "INSERT INTO replix_v1.operations(tenant,operation_id) SELECT $1, unnest($2::text[])",
              [tenant, event.changes.map((c) => c.id)],
            );
            // A bare sequence could give the first number to the last writer to
            // commit. The clock row stays locked until this group actually commits.
            await client.query(
              `WITH tick AS (
             UPDATE replix_v1.clocks SET position=position+1 WHERE tenant=$1 RETURNING position
          ) INSERT INTO replix_v1.groups(tenant,group_id,position,cursor_id,collections,saved,event)
          SELECT $1,$2,position,$3,$4,$5,$6 FROM tick`,
              [
                tenant,
                event.groupId,
                event.cursor,
                [...new Set(event.changes.map((c) => c.collection))],
                saved,
                event,
              ],
            );
          },
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          discard = true;
        }
        if (error instanceof Error && "code" in error && error.code === "23505")
          throw new ServerError("KEY_REUSE");
        throw error;
      } finally {
        client.release(discard);
      }
    },
    async events(tenant, readable, after, take) {
      let position = "0";
      if (after !== null) {
        const { rows } = await pool.query<{ position: string }>(
          "SELECT position FROM replix_v1.groups WHERE tenant=$1 AND cursor_id=$2 AND collections && $3::text[]",
          [tenant, after, readable],
        );
        if (!rows[0]) throw new ServerError("CURSOR");
        position = rows[0].position;
      }
      const { rows } = await pool.query<{ event: Event }>(
        `SELECT event FROM replix_v1.groups
     WHERE tenant=$1 AND position>$2 AND collections && $3::text[] ORDER BY position LIMIT $4`,
        [tenant, position, readable, take],
      );
      return rows.map((row) => row.event);
    },
  };
}
