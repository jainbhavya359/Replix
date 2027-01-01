import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mongoBackend } from "@replix/mongodb";
import { postgresBackend } from "@replix/postgres";
import { postgresFixture, mongoFixture } from "./engines.js";
import { browserContract } from "./browser.js";
import { conflictContract } from "./conflicts.js";
import { syncContract } from "./sync.js";
import { contract } from "./suite.js";

describe("PostgreSQL", () => {
  let instance: Awaited<ReturnType<typeof postgresFixture>>;
  beforeAll(async () => {
    instance = await postgresFixture();
  }, 90000);
  afterAll(async () => {
    await instance?.close();
  }, 60000);
  contract("PostgreSQL", () => postgresBackend(instance.pool));
  browserContract(() => postgresBackend(instance.pool));
  syncContract("PostgreSQL", () => postgresBackend(instance.pool));
  conflictContract("PostgreSQL", () => postgresBackend(instance.pool));
});
describe("MongoDB replica set", () => {
  let instance: Awaited<ReturnType<typeof mongoFixture>>;
  beforeAll(async () => {
    instance = await mongoFixture();
  }, 90000);
  afterAll(async () => {
    await instance?.close();
  }, 60000);
  contract("MongoDB", () => mongoBackend(instance.db));
  syncContract("MongoDB", () => mongoBackend(instance.db));
  conflictContract("MongoDB", () => mongoBackend(instance.db));
});
it("rejects standalone MongoDB before provisioning", async () => {
  const instance = await mongoFixture(false);
  try {
    await expect(mongoBackend(instance.db)).rejects.toMatchObject({
      code: "UNSUPPORTED",
    });
    expect(await instance.db.listCollections().toArray()).toEqual([]);
  } finally {
    await instance.close();
  }
}, 90000);
