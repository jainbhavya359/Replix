import { randomUUID } from "node:crypto";
import { createDocumentValidator, ValidationError } from "@replix/core";
import type { Schema } from "@replix/core";
import type {
  Commit,
  Change,
  Receipt,
  Page,
  PageRequest,
  Write,
  ErrorCode,
  ErrorResponse,
} from "@replix/protocol";
import { ServerError } from "./contract.js";
import type { Backend, Principal } from "./contract.js";
import { parseCommit, parsePage, canonical, identifier } from "./validate.js";
export * from "./contract.js";

export interface ServerOptions {
  backend: Backend;
  schema: Schema;
  // The host verifies credentials. Never take tenant or permissions from request JSON.
  authenticate: (bearer: string) => Promise<Principal | null>;
  /** Pure business rule for a new effect. Drivers may retry the whole transaction. */
  accept: (
    principal: Principal,
    write: Write,
    current: Change | undefined,
  ) => boolean;
}

async function commit(
  options: ServerOptions,
  user: Principal,
  input: Commit,
): Promise<Receipt> {
  const request = canonical(input);
  return options.backend.transact(user.tenant, async (tx) => {
    // The tenant write lock covers this lookup as well as the eventual insert.
    // A simultaneous retry waits and observes the winner's committed receipt.
    const prior = await tx.receipt(input.groupId);
    if (prior) {
      if (prior.subject !== user.subject || prior.request !== request)
        throw new ServerError("KEY_REUSE");
      return prior.receipt;
    }
    for (const parent of input.dependsOn) {
      if ((await tx.receipt(parent))?.subject !== user.subject)
        throw new ServerError("DEPENDENCY");
    }
    const changes: Change[] = [];
    for (const write of input.mutations) {
      const { collection, documentId, id, operation, value, baseVersion } =
        write;
      const current = await tx.current(collection, documentId);
      // A delete retains its revision. An old insert cannot resurrect that key.
      if (
        operation === "insert"
          ? current !== undefined
          : !current ||
            current.operation === "delete" ||
            current.version !== baseVersion
      )
        throw new ServerError("CONFLICT");
      if (
        options.accept(
          structuredClone(user),
          structuredClone(write),
          structuredClone(current),
        ) !== true
      )
        throw new ServerError("REJECTED");
      const version = (current?.version ?? 0) + 1;
      if (!Number.isSafeInteger(version)) throw new ServerError("CONFLICT");
      const change = { id, collection, documentId, operation, version, value };
      await tx.put(change);
      changes.push(change);
    }
    const receipt: Receipt = {
      protocol: 1,
      groupId: input.groupId,
      results: changes.map(({ id, version }) => ({ id, version })),
    };
    await tx.finish(
      { subject: user.subject, request, receipt },
      { cursor: randomUUID(), groupId: input.groupId, changes },
    );
    return receipt;
  });
}

async function page(
  backend: Backend,
  user: Principal,
  request: PageRequest,
): Promise<Page> {
  const readable = Object.keys(user.grants).filter((key) =>
    user.grants[key]?.includes("read"),
  );
  if (!readable.length) throw new ServerError("FORBIDDEN");
  // Ask for one lookahead group, but advance only through the last group returned.
  const found = await backend.events(
    user.tenant,
    readable,
    request.after,
    request.limit + 1,
  );
  const visible = found.slice(0, request.limit);
  const groups = visible.map(({ groupId, changes }) => ({
    groupId,
    changes: changes.filter((change) => readable.includes(change.collection)),
  }));
  return {
    protocol: 1,
    groups,
    next: visible.at(-1)?.cursor ?? request.after,
    hasMore: found.length > request.limit,
  };
}

const status: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  INVALID: 400,
  TOO_LARGE: 413,
  CONFLICT: 409,
  KEY_REUSE: 409,
  DEPENDENCY: 409,
  CURSOR: 400,
  REJECTED: 422,
  UNAVAILABLE: 503,
  UNSUPPORTED: 503,
  NOT_FOUND: 404,
};

async function json(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (
    !reader ||
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
      "application/json"
  )
    throw new ServerError("INVALID");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.length;
    if (bytes > 262144) {
      await reader.cancel();
      throw new ServerError("TOO_LARGE");
    }
    chunks.push(part.value);
  }
  try {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    throw new ServerError("INVALID");
  }
}

export function createHandler(options: ServerOptions) {
  const { atomicGroups, conditionalWrites, committedFeed } =
    options.backend.capabilities;
  if (!atomicGroups || !conditionalWrites || !committedFeed)
    throw new ServerError("UNSUPPORTED");
  const validate = createDocumentValidator(options.schema);
  const names = new Set(Object.keys(options.schema));
  // Enforce immutability on the trusted side even if a caller bypasses local CRUD.
  const immutable = new Set(
    Object.keys(options.schema).filter(
      (name) => options.schema[name]!.policy === "appendOnly",
    ),
  );
  return async (request: Request): Promise<Response> => {
    const headers = { "cache-control": "no-store" };
    try {
      const token = /^Bearer ([^\s]+)$/i.exec(
        request.headers.get("authorization") ?? "",
      )?.[1];
      const user = token ? await options.authenticate(token) : null;
      if (!user) throw new ServerError("UNAUTHENTICATED");
      identifier(user.tenant);
      identifier(user.subject);
      // A refreshed token can belong to another account. Only the verified user
      // grants access. The optional client expectation can further restrict it.
      const expected = request.headers.get("x-replix-scope");
      if (
        expected !== null &&
        expected !==
          encodeURIComponent(JSON.stringify([user.tenant, user.subject]))
      )
        throw new ServerError("FORBIDDEN");
      const principal: Principal = {
        ...user,
        grants: Object.fromEntries(
          Object.entries(user.grants)
            .filter(([key]) => names.has(key))
            .map(([key, actions]) => [
              key,
              immutable.has(key)
                ? actions.filter(
                    (action) => action === "read" || action === "insert",
                  )
                : actions,
            ]),
        ),
      };
      const { pathname } = new URL(request.url);
      if (
        request.method !== "POST" ||
        !["/v1/commit", "/v1/changes"].includes(pathname)
      )
        throw new ServerError("NOT_FOUND");
      const input = await json(request);
      const result =
        pathname === "/v1/commit"
          ? await commit(
              options,
              principal,
              parseCommit(input, principal, validate),
            )
          : await page(options.backend, principal, parsePage(input));
      return Response.json(result, { headers });
    } catch (error) {
      // Database errors can contain credentials, query parameters or document values.
      const code =
        error instanceof ServerError
          ? error.code
          : error instanceof ValidationError
            ? "INVALID"
            : "UNAVAILABLE";
      return Response.json(
        { protocol: 1, error: code } satisfies ErrorResponse,
        { status: status[code], headers },
      );
    }
  };
}
