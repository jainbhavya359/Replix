import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { parseEnv, promisify } from "node:util";
import { MongoClient } from "mongodb";
import pg from "pg";

const run = promisify(execFile);
const host = "127.0.0.1";
const env = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
const pgBin = process.env.REPLIX_PG_BIN || env.REPLIX_PG_BIN || "";
const windowsMongo = "C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe";
const mongod =
  process.env.REPLIX_MONGOD ||
  env.REPLIX_MONGOD ||
  (existsSync(windowsMongo) ? windowsMongo : "mongod");

// Only create disposable clusters. Never accept a connection URL to a user's database.
async function workspace() {
  const root = resolve(".tools", "phase3");
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, "run-"));
  return {
    dir,
    async cleanup() {
      if (dirname(resolve(dir)) !== root) throw Error("Invalid test directory");
      await rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    },
  };
}
async function freePort() {
  const socket = createServer();
  await new Promise<void>((ok, fail) =>
    socket.once("error", fail).listen(0, host, ok),
  );
  const address = socket.address();
  await new Promise<void>((ok) => socket.close(() => ok()));
  if (!address || typeof address === "string") throw Error("No loopback port");
  return address.port;
}

export async function postgresFixture() {
  const port = await freePort();
  const { dir, cleanup } = await workspace();
  const cluster = join(dir, "pg");
  const password = randomUUID();
  const pwfile = join(dir, "password");
  const user = "replix_test";
  const options = { windowsHide: true, timeout: 45000 };
  // pg_ctl leaves a background server. Inherited output pipes can hold execFile
  // open on Windows even after the launcher itself has exited successfully.
  const ctl = (args: string[]) =>
    new Promise<void>((ok, fail) => {
      const launcher = spawn(
        join(pgBin, "pg_ctl"),
        ["-D", cluster, "-w", ...args],
        { ...options, stdio: "ignore" },
      );
      launcher.once("error", fail);
      launcher.once("exit", (code) =>
        code === 0
          ? ok()
          : fail(Error("pg_ctl " + args[0] + " failed with code " + code)),
      );
    });
  const pool = new pg.Pool({
    host,
    port,
    database: "postgres",
    user,
    password,
    connectionTimeoutMillis: 5000,
  });
  let started = false;
  async function close() {
    await pool.end();
    if (started || existsSync(join(cluster, "postmaster.pid")))
      await ctl(["stop", "-m", "fast"]);
    await cleanup();
  }
  try {
    await writeFile(pwfile, password + "\n", { mode: 0o600 });
    await run(
      join(pgBin, "initdb"),
      [
        "-D",
        cluster,
        "--no-locale",
        "-E",
        "UTF8",
        "--auth=scram-sha-256",
        "--pwfile=" + pwfile,
        "-U",
        user,
      ],
      options,
    );
    await rm(pwfile);
    await ctl([
      "start",
      "-l",
      join(dir, "postgres.log"),
      "-o",
      "-h " + host + " -p " + port + " -c shared_buffers=16MB",
    ]);
    started = true;
    await pool.query("SELECT 1");
    return { pool, close };
  } catch (e) {
    await close();
    throw e;
  }
}

export async function mongoFixture(replica = true) {
  const port = await freePort();
  const { dir, cleanup } = await workspace();
  const child = spawn(
    mongod,
    [
      "--bind_ip",
      host,
      "--port",
      String(port),
      "--dbpath",
      dir,
      "--logpath",
      join(dir, "mongod.log"),
      "--wiredTigerCacheSizeGB",
      "0.25",
      ...(replica ? ["--replSet", "replix", "--oplogSize", "64"] : []),
    ],
    { windowsHide: true, stdio: "ignore" },
  );
  let owned = false;
  let failure: Error | undefined;
  const ended = new Promise<void>((ok) => {
    child.once("error", (e) => {
      failure = e;
      ok();
    });
    child.once("exit", () => ok());
  });
  const client = new MongoClient("mongodb://" + host + ":" + port, {
    directConnection: true,
    serverSelectionTimeoutMS: 15000,
  });
  async function close() {
    if (child.exitCode === null && !failure) {
      // mongod closes the connection as part of a successful shutdown.
      if (owned)
        await client
          .db("admin")
          .command({ shutdown: 1, force: true, timeoutSecs: 1 })
          .catch(() => {});
      if (child.exitCode === null) child.kill();
    }
    await client.close();
    await ended;
    await cleanup();
  }
  try {
    await Promise.race([
      client.connect(),
      ended.then(() => {
        throw failure ?? Error("mongod exited during startup");
      }),
    ]);
    const admin = client.db("admin");
    if ((await admin.command({ serverStatus: 1 })).pid !== child.pid)
      throw Error("Unexpected MongoDB process");
    owned = true;
    if (replica) {
      await admin.command({
        replSetInitiate: {
          _id: "replix",
          members: [{ _id: 0, host: "localhost:" + port }],
        },
      });
      for (
        let attempt = 0;
        !(await admin.command({ hello: 1 })).isWritablePrimary;
        attempt++
      ) {
        if (attempt >= 150) throw Error("No MongoDB primary");
        await pause(100);
      }
    }
    return { db: client.db("replix_test"), close };
  } catch (e) {
    await close();
    throw failure ?? e;
  }
}
