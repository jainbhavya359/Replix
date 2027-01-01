import type { Replication, Resolution } from "@replix/core";
import type {
  Commit,
  PageRequest,
  Page,
  Receipt,
  ErrorCode,
} from "@replix/protocol";

export interface SyncTransport {
  readonly scope: string;
  commit(input: Commit): Promise<Receipt>;
  changes(input: PageRequest): Promise<Page>;
}

export class SyncError extends Error {
  constructor(
    readonly code: ErrorCode | "BUSY" | "NETWORK" | "RESPONSE" | "PAGE_LIMIT",
  ) {
    super("Synchronization failed (" + code + ")");
    this.name = "SyncError";
  }
}

export interface HttpOptions {
  baseUrl: string;
  tenant: string;
  subject: string;
  token: () => string | Promise<string>;
  fetch?: typeof fetch;
}

const codes: ReadonlySet<string> = new Set<ErrorCode>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "INVALID",
  "TOO_LARGE",
  "CONFLICT",
  "KEY_REUSE",
  "DEPENDENCY",
  "CURSOR",
  "REJECTED",
  "UNAVAILABLE",
  "UNSUPPORTED",
  "NOT_FOUND",
]);

export function httpTransport({
  baseUrl,
  tenant,
  subject,
  token,
  fetch: send = globalThis.fetch,
}: HttpOptions): SyncTransport {
  let origin: string;
  try {
    const url = new URL(baseUrl);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
      throw new Error();
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      !tenant.trim() ||
      !subject.trim()
    )
      throw new Error();
    origin = url.origin;
  } catch {
    throw new TypeError(
      "Expected HTTPS or loopback origin, tenant and subject",
    );
  }
  const expected = encodeURIComponent(JSON.stringify([tenant, subject]));
  async function post<T>(
    path: string,
    input: Commit | PageRequest,
  ): Promise<T> {
    // Resolve credentials on every attempt. Only operation data goes into IndexedDB.
    const bearer = await Promise.resolve()
      .then(token)
      .catch(() => {
        throw new SyncError("UNAUTHENTICATED");
      });
    if (typeof bearer !== "string" || !bearer || /\s/.test(bearer))
      throw new SyncError("UNAUTHENTICATED");
    let response: Response;
    try {
      response = await send(origin + path, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + bearer,
          "x-replix-scope": expected,
        },
        body: JSON.stringify(input),
      });
    } catch {
      throw new SyncError("NETWORK");
    }
    const body = await response.json().catch(() => {
      throw new SyncError("RESPONSE");
    });
    if (!response.ok) {
      // Only a definitive conflict may release an exact prepared attempt.
      if (
        body?.error === "CONFLICT" &&
        (response.status !== 409 || Object.keys(body).length !== 2)
      )
        throw new SyncError("RESPONSE");
      // Never forward arbitrary server messages or credentials to UI diagnostics.
      throw new SyncError(
        body?.protocol === 1 && codes.has(body.error) ? body.error : "RESPONSE",
      );
    }
    // The local transaction validates the actual shape against its saved request.
    return body as T;
  }
  return {
    scope: JSON.stringify([origin, tenant, subject]),
    commit: (input) => post<Receipt>("/v1/commit", input),
    changes: (input) => post<Page>("/v1/changes", input),
  };
}

export interface SyncOptions {
  database: { readonly replication: Replication };
  transport: SyncTransport;
  pageSize?: number;
  maxPages?: number;
}

export function createSyncClient({
  database,
  transport,
  pageSize = 25,
  maxPages = 100,
}: SyncOptions) {
  if (
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100 ||
    !Number.isSafeInteger(maxPages) ||
    maxPages < 1
  )
    throw new RangeError("Invalid page limits");
  const local = database.replication;
  const scope = transport.scope;
  const status = () => local.status(scope);
  let busy = false;
  async function exclusive<T>(work: () => Promise<T>) {
    if (busy) throw new SyncError("BUSY");
    busy = true;
    try {
      return await work();
    } finally {
      busy = false;
    }
  }
  async function send(
    id: string,
    catchUp?: () => Promise<void>,
  ): Promise<void> {
    const request = await local.prepare(scope, id);
    let receipt: Receipt;
    try {
      receipt = await transport.commit(request);
    } catch (error) {
      if (!(error instanceof SyncError) || error.code !== "CONFLICT")
        throw error;
      const enabled = await local.rejected(scope, request);
      if (!enabled || !catchUp) throw error;
      // One retry per rejected group. A second race ends this pass.
      await catchUp();
      return send(id);
    }
    await local.acknowledge(scope, receipt);
  }
  async function push(catchUp?: () => Promise<void>) {
    // Work through a finite snapshot. Edits made while awaiting HTTP stay queued.
    const { pending } = await status();
    for (const id of pending) await send(id, catchUp);
    return pending.length;
  }
  async function pull() {
    let { checkpoint } = await status();
    let received = 0;
    for (let i = 0; i < maxPages; i++) {
      const page = await transport.changes({
        protocol: 1,
        after: checkpoint,
        limit: pageSize,
      });
      const result = await local.apply(scope, checkpoint, page, pageSize);
      checkpoint = result.checkpoint;
      received += result.received;
      if (!result.hasMore) return { received, checkpoint };
    }
    // A busy feed cannot monopolize this client. A later run continues here.
    throw new SyncError("PAGE_LIMIT");
  }
  const sync = () =>
    exclusive(async () => {
      let caughtUp = 0;
      const sent = await push(async () => {
        caughtUp += (await pull()).received;
      });
      const tail = await pull();
      return {
        sent,
        received: caughtUp + tail.received,
        checkpoint: tail.checkpoint,
      };
    });
  return {
    status,
    conflicts: () => local.conflicts(scope),
    resolve: (id: string, choice: Resolution) =>
      exclusive(() => local.resolve(scope, id, choice)),
    push: () => exclusive(push),
    pull: () => exclusive(pull),
    sync,
    listenForReconnect(
      target: EventTarget,
      onError: (error: unknown) => void,
      onSuccess?: () => void,
    ) {
      // An online event is a hint. Only the server can confirm delivery.
      const retry = () => {
        void sync().then(onSuccess, onError);
      };
      target.addEventListener("online", retry);
      return () => target.removeEventListener("online", retry);
    },
  };
}
