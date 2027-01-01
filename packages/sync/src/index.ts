import type { Replication } from "@replix/core";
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
  async function push() {
    // Work through a finite snapshot. Edits made while awaiting HTTP stay queued.
    const { pending } = await status();
    for (const id of pending) {
      const request = await local.prepare(scope, id);
      const receipt = await transport.commit(request);
      await local.acknowledge(scope, receipt);
    }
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
    exclusive(async () => ({ sent: await push(), ...(await pull()) }));
  return {
    status,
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
