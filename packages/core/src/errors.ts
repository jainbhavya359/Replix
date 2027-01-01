export type ErrorCode =
  | "VALIDATION"
  | "DUPLICATE"
  | "MISSING"
  | "COLLECTION"
  | "SCHEMA"
  | "CLOSED"
  | "DEPENDENCY"
  | "OUTBOX"
  | "TRANSACTION"
  | "REVIEW"
  | "APPEND_ONLY"
  | "DELETED"
  | "SYNC_SCOPE"
  | "SYNC_BASE"
  | "SYNC_RESPONSE"
  | "SYNC_PENDING"
  | "SYNC_STALE"
  | "STORAGE";
export class ReplixError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = new.target.name;
  }
}
export class ValidationError extends ReplixError {
  constructor(message = "Invalid document or arguments", cause?: unknown) {
    super("VALIDATION", message, cause);
  }
}
export class TransactionError extends ReplixError {
  constructor(message = "Transaction failed", cause?: unknown) {
    super("TRANSACTION", message, cause);
  }
}
export class StorageError extends ReplixError {
  constructor(cause: unknown) {
    super("STORAGE", "Local storage unavailable or request failed", cause);
  }
}
export function failure(cause: unknown) {
  return cause instanceof ReplixError ? cause : new StorageError(cause);
}
