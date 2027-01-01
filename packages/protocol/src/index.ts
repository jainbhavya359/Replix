/** Version 1 describes managed server requests. Local revision counts never appear here. */
export type RowValue = Record<string, unknown> & { id: string };
export type Write = {
  id: string;
  collection: string;
  documentId: string;
} & (
  | { operation: "insert"; baseVersion: null; value: RowValue }
  | { operation: "update"; baseVersion: number; value: RowValue }
  | { operation: "delete"; baseVersion: number; value: null }
);
export interface Commit {
  protocol: 1;
  groupId: string;
  dependsOn: string[];
  mutations: Write[];
}
export interface Receipt {
  protocol: 1;
  groupId: string;
  results: { id: string; version: number }[];
}
export interface Change {
  id: string;
  collection: string;
  documentId: string;
  operation: Write["operation"];
  version: number;
  value: RowValue | null;
}
export interface PageRequest {
  protocol: 1;
  after: string | null;
  limit: number;
}
export interface ChangeGroup {
  groupId: string;
  changes: Change[];
}
export interface Page {
  protocol: 1;
  groups: ChangeGroup[];
  next: string | null;
  hasMore: boolean;
}
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "INVALID"
  | "TOO_LARGE"
  | "CONFLICT"
  | "KEY_REUSE"
  | "DEPENDENCY"
  | "CURSOR"
  | "REJECTED"
  | "UNAVAILABLE"
  | "UNSUPPORTED"
  | "NOT_FOUND";
export type ErrorResponse = { protocol: 1; error: ErrorCode };
