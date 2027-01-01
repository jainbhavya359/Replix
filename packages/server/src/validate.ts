import type { Commit, PageRequest, Write } from "@replix/protocol";
import { ServerError } from "./contract.js";
import type { Principal } from "./contract.js";

function check(value: unknown): asserts value {
  if (!value) throw new ServerError("INVALID");
}
function fields(
  value: unknown,
  names: string[],
): asserts value is Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  check(
    Object.keys(value).length === names.length &&
      names.every((key) => Object.hasOwn(value, key)),
  );
}
export function identifier(value: unknown): asserts value is string {
  check(
    typeof value === "string" &&
      value.trim() &&
      value.length <= 128 &&
      validText(value),
  );
}
// Both engines must round-trip the same strings, including non-BMP characters.
const invalidText = /[\uD800-\uDFFF]/u;
function validText(input: string) {
  return !input.includes(String.fromCharCode(0)) && !invalidText.test(input);
}
function portable(value: unknown, depth = 0) {
  check(depth <= 32);
  if (typeof value === "string") check(validText(value));
  if (value && typeof value === "object")
    for (const item of Object.values(value)) portable(item, depth + 1);
}
export function parseCommit(
  body: unknown,
  principal: Principal,
  validate: (name: string, value: unknown) => void,
): Commit {
  fields(body, ["protocol", "groupId", "dependsOn", "mutations"]);
  check(body.protocol === 1);
  identifier(body.groupId);
  const { mutations, dependsOn } = body;
  check(
    Array.isArray(dependsOn) &&
      dependsOn.length <= 100 &&
      new Set(dependsOn).size === dependsOn.length,
  );
  for (const parent of dependsOn) {
    identifier(parent);
    check(parent !== body.groupId);
  }
  check(
    Array.isArray(mutations) && mutations.length > 0 && mutations.length <= 100,
  );
  const ids = new Set<string>();
  for (const item of mutations) {
    fields(item, [
      "id",
      "collection",
      "documentId",
      "operation",
      "baseVersion",
      "value",
    ]);
    const { id, collection, documentId, operation, baseVersion, value } = item;
    identifier(id);
    identifier(collection);
    identifier(documentId);
    check(!ids.has(id));
    ids.add(id);
    check(
      operation === "insert" ||
        operation === "update" ||
        operation === "delete",
    );
    if (
      !Object.hasOwn(principal.grants, collection) ||
      !principal.grants[collection]?.includes(operation)
    )
      throw new ServerError("FORBIDDEN");
    check(
      operation === "insert"
        ? baseVersion === null
        : typeof baseVersion === "number" &&
            Number.isSafeInteger(baseVersion) &&
            baseVersion > 0,
    );
    if (operation === "delete") check(value === null);
    else {
      portable(value);
      validate(collection, value);
      check((value as Write["value"])?.id === documentId);
    }
  }
  return body as unknown as Commit;
}
export function parsePage(body: unknown): PageRequest {
  fields(body, ["protocol", "after", "limit"]);
  check(
    body.protocol === 1 &&
      typeof body.limit === "number" &&
      Number.isInteger(body.limit) &&
      body.limit >= 1 &&
      body.limit <= 100,
  );
  if (body.after !== null) identifier(body.after);
  return { protocol: 1, after: body.after, limit: body.limit };
}
export function canonical(request: Commit) {
  // JSON object key order is immaterial. Array order is part of the command.
  return JSON.stringify(request, (_, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : value,
  );
}
