import { ValidationError } from "./errors.js";
import { document, snapshot, validId, type Row } from "./schema.js";

// Generate the ID once per business event. A correction is a new signed movement.
export const stockMovements = {
  policy: "appendOnly",
  fields: { productId: "nonempty", delta: "nonzeroInt" },
  indexes: ["productId"],
} as const;
export type StockMovement = Row<typeof stockMovements>;

export function reconcileStock(
  productId: string,
  opening: number,
  entries: readonly StockMovement[],
) {
  validId(productId);
  if (!Number.isSafeInteger(opening) || opening < 0 || !Array.isArray(entries))
    throw new ValidationError();
  const seen = new Map<string, StockMovement>();
  // Exact integer accumulation makes the result independent of arrival order.
  let balance = BigInt(opening);
  let count = 0;
  for (const item of entries) {
    const row = document(snapshot(item), stockMovements) as StockMovement;
    const earlier = seen.get(row.id);
    if (earlier) {
      if (earlier.productId !== row.productId || earlier.delta !== row.delta)
        throw new ValidationError("Inconsistent movement ID");
      continue;
    }
    seen.set(row.id, row);
    if (row.productId === productId) {
      balance += BigInt(row.delta);
      count++;
    }
  }
  const quantity = Number(balance);
  if (!Number.isSafeInteger(quantity))
    throw new ValidationError("Stock total exceeds safe integer range");
  return { quantity, shortage: Math.max(0, -quantity), count };
}
