import type {
  Change,
  ChangeGroup,
  ErrorCode,
  Receipt,
  Write,
} from "@replix/protocol";

export class ServerError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}
export type Action = "read" | Write["operation"];
export interface Principal {
  tenant: string;
  subject: string;
  grants: Readonly<Record<string, readonly Action[]>>;
}
export type SavedReceipt = {
  subject: string;
  request: string;
  receipt: Receipt;
};
export type Event = ChangeGroup & { cursor: string };
export interface Transaction {
  receipt(groupId: string): Promise<SavedReceipt | undefined>;
  current(collection: string, documentId: string): Promise<Change | undefined>;
  put(change: Change): Promise<void>;
  /** Persist operation ID claims, receipt and event before committing the same transaction. */
  finish(saved: SavedReceipt, event: Event): Promise<void>;
}
export interface Backend {
  capabilities: {
    atomicGroups: boolean;
    conditionalWrites: boolean;
    committedFeed: boolean;
  };
  /** Acquire the tenant's exclusive writer lock before invoking work. */
  transact<T>(
    tenant: string,
    work: (tx: Transaction) => Promise<T>,
  ): Promise<T>;
  events(
    tenant: string,
    readable: string[],
    after: string | null,
    take: number,
  ): Promise<Event[]>;
}
