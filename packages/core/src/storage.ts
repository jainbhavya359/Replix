import type { Document, Schema } from "./schema.js";
import type { Journal, StoredEntry } from "./outbox.js";
export type Lookup = { field: string; key: string | number };
export interface Store {
  add(row: Document): Promise<void>;
  get(id: string): Promise<Document | undefined>;
  read(lookup?: Lookup): Promise<Document[]>;
  put(row: Document): Promise<void>;
  remove(id: string): Promise<void>;
  count(): Promise<number>;
}
export interface Connection {
  readonly engine: string;
  readonly version: number;
  isOpen(): boolean;
  close(): void;
  destroy(blocked: () => void): Promise<void>;
  /** Return detached rows in ascending native sequence order. */
  entries(groupId?: string): Promise<StoredEntry[]>;
  /** In rw mode the store resolver and journal must share one commit boundary. */
  run<T>(
    names: string[],
    mode: "r" | "rw",
    work: (store: (name: string) => Store, journal?: Journal) => Promise<T>,
  ): Promise<T>;
}
export interface Storage {
  open(
    name: string,
    schema: Schema,
    signature: string,
    blocked: () => void,
  ): Promise<Connection>;
}
