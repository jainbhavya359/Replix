import { randomUUID } from "node:crypto";
import { expect, it, beforeAll } from "vitest";
import type { Backend, Principal } from "@replix/server";
import type { Commit, Write, Page, Receipt } from "@replix/protocol";
import { demoReceipt, shop } from "../../docs/api/server-example.js";

function insert(id: string, collection = "customers"): Write {
  return {
    id: "create-" + id,
    operation: "insert",
    collection,
    documentId: id,
    baseVersion: null,
    value: collection === "customers" ? { id, name: "Asha" } : { id, stock: 2 },
  };
}
function update(id: string, baseVersion: number, op = "edit-" + id): Write {
  return {
    id: op,
    operation: "update",
    collection: "customers",
    documentId: id,
    baseVersion,
    value: { id, name: "Mira" },
  };
}
function group(groupId: string, ...mutations: Write[]): Commit {
  return { protocol: 1, groupId, dependsOn: [], mutations };
}
const create = group("start", insert("a"));
function session(
  backend: Backend,
  tenant: string = randomUUID(),
  grants: Principal["grants"] = {
    customers: ["read", "insert", "update", "delete"],
    products: ["read", "insert", "update", "delete"],
  },
  subject = "person",
) {
  const token = randomUUID();
  const handle = shop(backend, async (bearer) =>
    bearer === token ? { tenant, subject, grants } : null,
  );
  function send(
    body: unknown,
    path = "commit",
    credential: string | null = token,
  ) {
    return handle(
      new Request("https://test.invalid/v1/" + path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(credential ? { authorization: "Bearer " + credential } : {}),
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
  }
  async function ok<T>(body: unknown, path: string): Promise<T> {
    const response = await send(body, path);
    const parsed = await response.json();
    expect(response.status, parsed.error).toBe(200);
    return parsed;
  }
  return {
    tenant,
    send,
    commit: (body: Commit) => ok<Receipt>(body, "commit"),
    read: (after: string | null = null, limit = 10) =>
      ok<Page>({ protocol: 1, after, limit }, "changes"),
  };
}
async function error(
  response: Promise<Response>,
  status: number,
  code: string,
) {
  const res = await response;
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ protocol: 1, error: code });
}

export function contract(label: string, connect: () => Promise<Backend>) {
  let backend: Backend;
  beforeAll(async () => {
    backend = await connect();
  }, 30000);
  it("demo receipt survives a lost response with one visible group", async () => {
    const { first, retry, count } = await demoReceipt(backend);
    expect(first).toEqual({
      protocol: 1,
      groupId: "create-customer",
      results: [{ id: "add-1", version: 1 }],
    });
    expect(retry).toEqual(first);
    expect(count).toBe(1);
    console.info(label, "demo receipt", first, "visible groups", count);
  });
  it("authenticates both routes, rejects tenant injection and checks the whole group", async () => {
    const viewer = session(backend, randomUUID(), {
      customers: ["read", "insert"],
    });
    await error(viewer.send(create, "commit", null), 401, "UNAUTHENTICATED");
    await error(viewer.send({}, "changes", "wrong"), 401, "UNAUTHENTICATED");
    await error(viewer.send({ ...create, tenant: "other" }), 400, "INVALID");
    await error(
      viewer.send(group("bad", insert("a"), insert("b", "products"))),
      403,
      "FORBIDDEN",
    );
    await error(
      viewer.send(group("bad", insert("x", "unmanaged"))),
      403,
      "FORBIDDEN",
    );
    await error(viewer.send(group("bad", update("a", 1))), 403, "FORBIDDEN");
    await error(
      session(backend, viewer.tenant, {}).send(
        { protocol: 1, after: null, limit: 10 },
        "changes",
      ),
      403,
      "FORBIDDEN",
    );
    expect((await viewer.read()).groups).toEqual([]);
  });
  it("validates the wire format, document schema, bounds and host business rules", async () => {
    const s = session(backend);
    for (const body of [
      "{",
      null,
      { ...create, protocol: 2 },
      group("a"),
      group("a", insert("x"), insert("x")),
      { ...create, dependsOn: ["start"] },
      {
        ...create,
        mutations: [{ ...insert("a"), value: { id: "other", name: "Eve" } }],
      },
      { ...create, mutations: [{ ...update("a", 1), baseVersion: null }] },
      {
        ...create,
        mutations: [{ ...insert("a"), value: { id: "a", name: " " } }],
      },
      { ...create, mutations: [{ ...insert("a"), localBaseVersion: 0 }] },
    ])
      await error(s.send(body), 400, "INVALID");
    await error(s.send("x".repeat(262145)), 413, "TOO_LARGE");
    for (const limit of [0, 101, 1.5])
      await error(
        s.send({ protocol: 1, after: null, limit }, "changes"),
        400,
        "INVALID",
      );
    await error(
      s.send(
        group("bad", insert("a"), {
          ...insert("b", "products"),
          operation: "insert",
          baseVersion: null,
          value: { id: "b", stock: 1001 },
        }),
      ),
      422,
      "REJECTED",
    );
    expect((await s.read()).groups).toHaveLength(0);
    await s.commit(create);
  });
  it("isolates records, receipts, cursors and parents across tenants and callers", async () => {
    const a = session(backend),
      b = session(backend);
    await a.commit(create);
    const after = (await a.read()).next;
    expect(after).toBeTruthy();
    expect((await b.read()).groups).toHaveLength(0);
    await error(
      b.send({ protocol: 1, after, limit: 2 }, "changes"),
      400,
      "CURSOR",
    );
    await error(
      b.send({ ...group("child", insert("b")), dependsOn: ["start"] }),
      409,
      "DEPENDENCY",
    );
    await error(b.send(group("edit", update("a", 1))), 409, "CONFLICT");
    await b.commit(create);
    await b.commit({ ...group("child", insert("b")), dependsOn: ["start"] });
    expect((await a.read()).groups).toHaveLength(1);
    expect((await b.read()).groups).toHaveLength(2);
    await error(
      session(backend, a.tenant, undefined, "other").send(create),
      409,
      "KEY_REUSE",
    );
    await error(
      session(backend, a.tenant, { customers: ["read"] }).send(create),
      403,
      "FORBIDDEN",
    );
  });
  it("keeps unrelated writers independent and excludes removed permissions from feed cursors", async () => {
    const s = session(backend);
    await s.commit(group("private", insert("private", "products")));
    const cursor = (await s.read()).next;
    const limited = session(backend, s.tenant, {
      customers: ["read", "insert"],
    });
    await error(
      limited.send({ protocol: 1, after: cursor, limit: 2 }, "changes"),
      400,
      "CURSOR",
    );
    await limited.commit(group("visible", insert("public")));
    expect((await limited.read()).groups.map((g) => g.groupId)).toEqual([
      "visible",
    ]);
  });
  it("persists canonical receipts and refuses group or mutation key reuse", async () => {
    const s = session(backend);
    const original = await s.commit(create);
    const reopened = session(await connect(), s.tenant);
    expect(
      await reopened.commit({
        mutations: create.mutations,
        dependsOn: [],
        groupId: "start",
        protocol: 1,
      }),
    ).toEqual(original);
    await error(s.send(group("start", insert("b"))), 409, "KEY_REUSE");
    await error(
      s.send(group("different", { ...insert("b"), id: "create-a" })),
      409,
      "KEY_REUSE",
    );
    await s.commit(group("different", insert("b")));
    expect((await s.read()).groups).toHaveLength(2);
  });
  it("rejects weaker adapter guarantees before accepting traffic", () => {
    expect(() =>
      session({
        ...backend,
        capabilities: { ...backend.capabilities, committedFeed: false },
      }),
    ).toThrow("UNSUPPORTED");
  });
  it("conditions writes on authoritative versions including within a group and after delete", async () => {
    const s = session(backend);
    const receipt = await s.commit(group("first", insert("a"), update("a", 1)));
    expect(receipt.results.map((r) => r.version)).toEqual([1, 2]);
    await error(
      s.send(group("stale", update("a", 1, "stale"))),
      409,
      "CONFLICT",
    );
    await error(s.send(group("bad", insert("a"))), 409, "CONFLICT");
    const del: Write = {
      id: "remove",
      collection: "customers",
      documentId: "a",
      operation: "delete",
      value: null,
      baseVersion: 2,
    };
    await error(
      s.send(group("del", { ...del, baseVersion: 1 })),
      409,
      "CONFLICT",
    );
    await s.commit(group("del", del));
    await error(s.send(group("again", insert("a"))), 409, "CONFLICT");
    expect((await s.read()).groups.at(-1)?.changes[0]).toMatchObject({
      version: 3,
      value: null,
      operation: "delete",
    });
  });
  it("aborts records, operation claims, receipt and feed even after finish", async () => {
    const broken: Backend = {
      ...backend,
      transact: (tenant, work) =>
        backend.transact(tenant, async (tx) => {
          await work(tx);
          throw Error("sensitive detail");
        }),
    };
    const s = session(broken);
    await error(s.send(create), 503, "UNAVAILABLE");
    const normal = session(backend, s.tenant);
    expect((await normal.read()).groups).toEqual([]);
    await normal.commit(create);
    await error(
      normal.send(group("retry", insert("b", "products"), update("a", 99))),
      409,
      "CONFLICT",
    );
    await normal.commit(group("retry", insert("b", "products")));
    expect((await normal.read()).groups.map((g) => g.groupId)).toEqual([
      "start",
      "retry",
    ]);
  });
  it("projects allowed changes and skips hidden groups before pagination", async () => {
    const full = session(backend);
    const limited = session(backend, full.tenant, { customers: ["read"] });
    await full.commit(group("mixed", insert("p", "products"), insert("a")));
    await full.commit(group("private", insert("p2", "products")));
    await full.commit(group("public", insert("b")));
    const page = await limited.read(null, 1);
    expect(page.hasMore).toBe(true);
    expect(page.groups[0]?.changes.map((c) => c.collection)).toEqual([
      "customers",
    ]);
    const last = await limited.read(page.next, 1);
    expect(last.groups.map((g) => g.groupId)).toEqual(["public"]);
    expect(last.hasMore).toBe(false);
    expect(await limited.read(last.next, 1)).toEqual({
      protocol: 1,
      next: last.next,
      groups: [],
      hasMore: false,
    });
  });
  it("returns one effect for concurrent retries and only one conditional winner", async () => {
    const s = session(backend);
    const receipts = await Promise.all([
      s.commit(create),
      s.commit(create),
      s.commit(create),
    ]);
    expect(receipts.every((r) => r.results[0]?.version === 1)).toBe(true);
    const writes = await Promise.all(
      ["left", "right"].map((id) => s.send(group(id, update("a", 1, id)))),
    );
    expect(writes.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await s.read()).groups).toHaveLength(2);
  }, 30000);
  it("never exposes provisional groups and pages through concurrent commits without gaps", async () => {
    let release!: () => void, entered!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    // Pause after all physical writes, including the receipt. The transaction is still open.
    const delayed: Backend = {
      ...backend,
      transact: (tenant, work) =>
        backend.transact(tenant, async (tx) => {
          const value = await work(tx);
          entered();
          await hold;
          return value;
        }),
    };
    const s = session(backend);
    const first = session(delayed, s.tenant).commit(create);
    await Promise.race([ready, first]);
    const rest = Array.from({ length: 5 }, (_, i) =>
      s.commit(group("g" + i, insert("c" + i))),
    );
    try {
      expect((await s.read()).groups).toEqual([]);
    } finally {
      release();
    }
    await Promise.all([first, ...rest]);
    const ids: string[] = [];
    let token: string | null = null;
    for (let i = 0; i < 3; i++) {
      const part: Page = await s.read(token, 2);
      expect(part.hasMore).toBe(i < 2);
      ids.push(...part.groups.map((g) => g.groupId));
      token = part.next;
    }
    expect(ids[0]).toBe("start");
    expect([...ids].sort()).toEqual(["g0", "g1", "g2", "g3", "g4", "start"]);
    expect((await s.read()).groups.map((g) => g.groupId)).toEqual(ids);
    await s.commit(group("later", insert("last")));
    expect((await s.read(token)).groups.map((g) => g.groupId)).toEqual([
      "later",
    ]);
  }, 30000);
}
