import { ReplixError, ValidationError } from "./errors.js";

type Scalar =
  "string" | "nonempty" | "number" | "uint" | "nonzeroInt" | "boolean";
type Value =
  Scalar | { object: Fields } | { array: Value } | { nullable: Value };
type Field = Value | { optional: Value };
type Fields = Readonly<Record<string, Field>>;
export type Definition = {
  readonly fields: Fields;
  readonly policy?: "fields" | "appendOnly";
  readonly indexes?: readonly string[];
};
export type Schema = Readonly<Record<string, Definition>>;
type Infer<F> = F extends "string" | "nonempty"
  ? string
  : F extends "uint" | "number" | "nonzeroInt"
    ? number
    : F extends "boolean"
      ? boolean
      : F extends { nullable: infer V }
        ? Infer<V> | null
        : F extends { array: infer V }
          ? Infer<V>[]
          : F extends { object: infer O extends Fields }
            ? Shape<O>
            : never;
type Shape<F extends Fields> = {
  -readonly [
    K in keyof F as F[K] extends { optional: Value } ? never : K
  ]: Infer<F[K]>;
} & {
  -readonly [
    K in keyof F as F[K] extends { optional: Value } ? K : never
  ]?: F[K] extends { optional: infer V } ? Infer<V> : never;
};
export type Row<D extends Definition> = { id: string } & Shape<D["fields"]>;
export type Filter<T> = {
  [
    K in keyof T as Exclude<T[K], undefined> extends
      string | number | boolean | null
      ? K
      : never
  ]?: Exclude<T[K], undefined>;
};
export type Data = Record<string, unknown>;
export type Document = Data & { id: string };

function check(ok: unknown): asserts ok {
  if (!ok) throw new ValidationError();
}
export function record(value: unknown): asserts value is Data {
  check(value !== null && typeof value === "object" && !Array.isArray(value));
}
export function validId(id: unknown): asserts id is string {
  check(typeof id === "string" && id.trim().length > 0);
}

// Inspect descriptors before reading properties. JSON.stringify alone can discard data.
function copy(value: unknown, ancestors: Set<object>): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number") {
    check(
      Number.isFinite(value) &&
        Math.abs(value) <= Number.MAX_SAFE_INTEGER &&
        !Object.is(value, -0),
    );
    return value;
  }
  check(typeof value === "object" && !ancestors.has(value));
  const array = Array.isArray(value);
  check(
    Object.getPrototypeOf(value) ===
      (array ? Array.prototype : Object.prototype),
  );
  ancestors.add(value);
  const entries: [string, unknown][] = [];
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === "length") continue;
    check(
      typeof key === "string" && (!array || key === String(entries.length)),
    );
    const prop = Object.getOwnPropertyDescriptor(value, key)!;
    check(prop.enumerable && "value" in prop);
    entries.push([key, copy(prop.value, ancestors)]);
  }
  ancestors.delete(value);
  if (array) {
    check(entries.length === value.length);
    return entries.map(([, v]) => v);
  }
  return Object.fromEntries(entries);
}
export function snapshot(value: unknown) {
  try {
    return copy(value, new Set());
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError("Cannot inspect input", error);
  }
}
function identifier(key: string) {
  check(/^[A-Za-z][A-Za-z0-9_]*$/.test(key) && !(key in Object.prototype));
}
function inspectField(
  field: unknown,
  optional: boolean,
): asserts field is Field {
  if (typeof field === "string") {
    check(
      [
        "string",
        "nonempty",
        "boolean",
        "uint",
        "number",
        "nonzeroInt",
      ].includes(field),
    );
    return;
  }
  record(field);
  check(Object.keys(field).length === 1);
  if ("object" in field) inspectFields(field.object);
  else if ("array" in field) inspectField(field.array, false);
  else if ("nullable" in field) inspectField(field.nullable, false);
  else {
    check(optional && "optional" in field);
    inspectField(field.optional, false);
  }
}
function inspectFields(fields: unknown) {
  record(fields);
  for (const [key, field] of Object.entries(fields)) {
    identifier(key);
    inspectField(field, true);
  }
}
function unwrap(field: Field): Value {
  return typeof field !== "string" && "optional" in field
    ? field.optional
    : field;
}
function scalar(field: Value): Scalar | undefined {
  return typeof field === "string"
    ? field
    : "nullable" in field
      ? scalar(field.nullable)
      : undefined;
}
export function inspectSchema(input: Schema) {
  try {
    const schema = snapshot(input) as Schema;
    record(schema);
    check(Object.keys(schema).length);
    for (const [name, def] of Object.entries(schema)) {
      identifier(name);
      record(def);
      check(
        Object.keys(def).every(
          (k) => k === "fields" || k === "indexes" || k === "policy",
        ),
      );
      if ("policy" in def)
        check(def.policy === "fields" || def.policy === "appendOnly");
      inspectFields(def.fields);
      check(!("id" in def.fields));
      if ("indexes" in def) {
        check(
          Array.isArray(def.indexes) &&
            new Set(def.indexes).size === def.indexes.length,
        );
        for (const key of def.indexes) {
          check(typeof key === "string" && Object.hasOwn(def.fields, key));
          const type = scalar(unwrap(def.fields[key]!));
          check(type && type !== "boolean");
        }
      }
    }
    // Sort object keys, preserving the index preference list.
    const signature = JSON.stringify(schema, (_, v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, (v as Data)[k]]),
          )
        : v,
    );
    return { schema, signature };
  } catch (error) {
    throw new ReplixError("SCHEMA", "Invalid schema definition", error);
  }
}
function validateValue(value: unknown, field: Value): void {
  if (typeof field === "string") {
    switch (field) {
      case "nonempty":
        return validId(value);
      case "nonzeroInt":
        return check(Number.isSafeInteger(value) && value !== 0);
      case "uint":
        return check(
          typeof value === "number" &&
            Number.isSafeInteger(value) &&
            value >= 0,
        );
      default:
        return check(typeof value === field);
    }
  }
  if ("nullable" in field) {
    if (value !== null) validateValue(value, field.nullable);
  } else if ("array" in field) {
    check(Array.isArray(value));
    for (const item of value) validateValue(item, field.array);
  } else validateObject(value, field.object);
}
function validateObject(value: unknown, fields: Fields): asserts value is Data {
  record(value);
  for (const key of Object.keys(value)) check(Object.hasOwn(fields, key));
  for (const [key, field] of Object.entries(fields)) {
    if (!Object.hasOwn(value, key)) {
      check(typeof field !== "string" && "optional" in field);
      continue;
    }
    validateValue(value[key], unwrap(field));
  }
}
export function document(value: unknown, def: Definition): Document {
  validateObject(value, { ...def.fields, id: "nonempty" });
  return value as Document;
}
export function query(value: unknown, def: Definition) {
  record(value);
  for (const [key, v] of Object.entries(value)) {
    if (key === "id") {
      validId(v);
      continue;
    }
    check(Object.hasOwn(def.fields, key));
    const field = unwrap(def.fields[key]!);
    check(scalar(field));
    validateValue(v, field);
  }
  for (const field of ["id", ...(def.indexes ?? [])]) {
    const key = value[field];
    if (typeof key === "string" || typeof key === "number")
      return { field, key };
  }
  return undefined;
}
