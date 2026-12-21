import Decimal from "decimal.js";

export const BULK_DEPLETION_EPSILON = new Decimal("0.005");

export class BulkLotConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BulkLotConflictError";
  }
}

export interface BulkWeightDeductionInput {
  itemLabel: string;
  prevGross: number | string | Decimal;
  prevStone: number | string | Decimal;
  prevOther: number | string | Decimal;
  prevNet: number | string | Decimal;
  prevFine: number | string | Decimal;
  prevAcqCost: number | string | Decimal;
  prevPieces?: number | null;
  isUncountedBulk?: boolean;
  soldNet: number | string | Decimal;
  soldPieces?: number;
}

export interface BulkWeightDeductionResult {
  isDepleted: boolean;
  nextStatus: "SOLD" | "IN_SHOWCASE";
  soldNet: Decimal;
  residualSweepGrams: Decimal;
  nextNet: Decimal;
  nextStone: Decimal;
  nextOther: Decimal;
  nextGross: Decimal;
  nextFine: Decimal;
  nextAcqCost: Decimal;
  consumedFine: Decimal;
  consumedCost: Decimal;
  nextPieces: number | null;
  movementNote: string;
}

function w3(v: number | string | Decimal): Decimal {
  return new Decimal(v.toString()).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

function m2(v: number | string | Decimal): Decimal {
  return new Decimal(v.toString()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Computes exact proportional post-sale state for a bulk-weight stock lot.
 * Guarantees:
 * - Never clamps oversold weights silently (throws BulkLotConflictError).
 * - Guarantees nextGross === nextNet + nextStone + nextOther on every partial deduction.
 * - Explicitly logs <= 0.005g residual scale-dust depletion sweeps.
 */
export function computeBulkWeightDeduction(
  input: BulkWeightDeductionInput
): BulkWeightDeductionResult {
  const prevGross = w3(input.prevGross);
  const prevStone = w3(input.prevStone);
  const prevOther = w3(input.prevOther);
  const prevNet = w3(input.prevNet);
  const prevFine = w3(input.prevFine);
  const prevAcqCost = m2(input.prevAcqCost);
  const soldNet = w3(input.soldNet);
  const soldPieces = Math.max(1, Math.trunc(Number(input.soldPieces ?? 1)));
  const isUncountedBulk = Boolean(input.isUncountedBulk);

  if (!soldNet.isFinite() || soldNet.lte(0)) {
    throw new BulkLotConflictError(
      `Invalid sold net weight (${soldNet.toFixed(3)}g) for bulk lot '${input.itemLabel}'.`
    );
  }

  if (soldNet.gt(prevNet)) {
    throw new BulkLotConflictError(
      `Double-Selling Conflict: Requested ${soldNet.toFixed(3)}g of '${input.itemLabel}' exceeds remaining bulk net weight ${prevNet.toFixed(3)}g.`
    );
  }

  if (!isUncountedBulk && input.prevPieces != null) {
    if (soldPieces > input.prevPieces) {
      throw new BulkLotConflictError(
        `Double-Selling Conflict: Requested ${soldPieces} pcs of '${input.itemLabel}' exceeds remaining ${input.prevPieces} pcs.`
      );
    }
  }

  const rawRemainingNet = prevNet.minus(soldNet).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  // Branch A: Complete depletion (remaining <= 0.005g)
  if (rawRemainingNet.lte(BULK_DEPLETION_EPSILON)) {
    const sweep = rawRemainingNet.gt(0) ? rawRemainingNet : new Decimal("0.000");
    return {
      isDepleted: true,
      nextStatus: "SOLD",
      soldNet,
      residualSweepGrams: sweep,
      nextNet: new Decimal("0.000"),
      nextStone: new Decimal("0.000"),
      nextOther: new Decimal("0.000"),
      nextGross: new Decimal("0.000"),
      nextFine: new Decimal("0.000"),
      nextAcqCost: new Decimal("0.00"),
      consumedFine: prevFine,
      consumedCost: prevAcqCost,
      nextPieces: input.prevPieces != null ? 0 : null,
      movementNote: sweep.gt(0)
        ? `Bulk Lot depleted (sold ${soldNet.toFixed(3)}g + ${sweep.toFixed(3)}g scale dust depletion sweep)`
        : `Bulk Lot depleted (sold ${soldNet.toFixed(3)}g)`,
    };
  }

  // Branch B: Partial deduction (remaining > 0.005g)
  if (!isUncountedBulk && input.prevPieces != null && input.prevPieces - soldPieces < 1) {
    throw new BulkLotConflictError(
      `Double-Selling Conflict: Cannot leave ${rawRemainingNet.toFixed(3)}g remaining on counted lot '${input.itemLabel}' with 0 pieces left.`
    );
  }

  const ratio = rawRemainingNet.div(prevNet);
  const nextNet = rawRemainingNet;
  const nextStone = prevStone.times(ratio).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  const nextOther = prevOther.times(ratio).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  // Strict weight invariant: Gross === Net + Stone + Other
  const nextGross = nextNet.plus(nextStone).plus(nextOther).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  const nextFine = prevFine.times(ratio).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  const nextAcqCost = prevAcqCost.times(ratio).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const consumedFine = prevFine.minus(nextFine).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  const consumedCost = prevAcqCost.minus(nextAcqCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const nextPieces =
    input.prevPieces != null ? Math.max(0, input.prevPieces - soldPieces) : null;

  return {
    isDepleted: false,
    nextStatus: "IN_SHOWCASE",
    soldNet,
    residualSweepGrams: new Decimal("0.000"),
    nextNet,
    nextStone,
    nextOther,
    nextGross,
    nextFine,
    nextAcqCost,
    consumedFine,
    consumedCost,
    nextPieces,
    movementNote: `Bulk Lot partial sale (-${soldNet.toFixed(3)}g net, ${nextNet.toFixed(3)}g net / ${nextGross.toFixed(3)}g gross left)`,
  };
}
