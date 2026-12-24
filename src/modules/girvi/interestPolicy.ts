import Decimal from "decimal.js";
import type { GirviInterestPolicy, InterestAccrualResult } from "./types";

/**
 * Documented Girvi Interest Accrual Policy (Indian Sarafa Pawn Convention)
 *
 * 1. Day & Month Count:
 *    - `daysElapsed = max(0, floor((asOfDate - startDate) / 86_400_000))`
 *    - `monthsElapsed = max(1, ceil(daysElapsed / 30))`
 *      (Minimum 1 billable month even for same-day redemption; every 30-day cycle
 *      or fraction thereof is billed as a full month.)
 *
 * 2. Principal Base (Anti-Overcharging Guarantee):
 *    - Interest is ALWAYS calculated exclusively on `remainingPrincipal`:
 *      `remainingPrincipal = max(0, principalAmount - principalRepaid)`
 *    - Already-repaid principal is NEVER included in future interest accrual.
 *
 * 3. Supported Policies:
 *    - `SIMPLE_MONTHLY`:
 *        `accrued = remainingPrincipal * (monthlyInterestRate / 100) * monthsElapsed`
 *    - `COMPOUND_MONTHLY`:
 *        `accrued = remainingPrincipal * ((1 + monthlyInterestRate / 100) ^ monthsElapsed - 1)`
 *
 * 4. Settlement Balance:
 *    - `unpaidInterest = max(0, totalAccruedInterest - totalInterestPaid)`
 *    - `netPayableToRelease = remainingPrincipal + unpaidInterest`
 *
 * All monetary steps use `Decimal.js` with `ROUND_HALF_UP` to 2 decimal places.
 */
export const GIRVI_ACCRUAL_POLICY_DOCS = {
  SIMPLE_MONTHLY: "Monthly simple interest on remaining unpaid principal (min 1 month, 30-day cycles).",
  COMPOUND_MONTHLY: "Monthly compound interest on remaining unpaid principal (min 1 month, 30-day cycles).",
} as const;

export class GirviPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GirviPolicyError";
  }
}

export function normalizeInterestPolicy(
  interestPolicy?: string | null,
  interestType?: string | null
): GirviInterestPolicy {
  const raw = (interestPolicy ?? interestType ?? "").toString().trim();
  if (!raw) return "SIMPLE_MONTHLY";

  const upper = raw.toUpperCase();
  if (upper === "SIMPLE_MONTHLY" || upper === "SIMPLE") {
    return "SIMPLE_MONTHLY";
  }
  if (upper === "COMPOUND_MONTHLY" || upper === "COMPOUND") {
    return "COMPOUND_MONTHLY";
  }

  throw new GirviPolicyError(
    `VALIDATION_ERROR: Unsupported interestPolicy '${raw}'. Allowed values are SIMPLE_MONTHLY or COMPOUND_MONTHLY.`
  );
}

export function toLegacyInterestType(policy: GirviInterestPolicy): "simple" | "compound" {
  return policy === "COMPOUND_MONTHLY" ? "compound" : "simple";
}

function toDec2(val: number | string | Decimal | { toString(): string } | null | undefined): Decimal {
  if (val === null || val === undefined || val === "") return new Decimal(0);
  const d = new Decimal(val.toString());
  if (!d.isFinite()) {
    throw new GirviPolicyError(`VALIDATION_ERROR: Invalid non-finite numeric value '${String(val)}'.`);
  }
  return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export interface GirviAccrualInput {
  principalAmount: number | string | Decimal | { toString(): string };
  principalRepaid?: number | string | Decimal | { toString(): string } | null;
  monthlyInterestRate: number | string | Decimal | { toString(): string };
  totalInterestPaid?: number | string | Decimal | { toString(): string } | null;
  startDate: string | Date;
  interestPolicy?: string | null;
  interestType?: string | null;
}

export interface GirviAccrualBreakdown extends InterestAccrualResult {
  remainingPrincipal: number;
  unpaidInterest: number;
  monthlyInterestOnRemaining: number;
  interestPolicy: GirviInterestPolicy;
}

/**
 * Pure Decimal.js interest accrual calculator for Girvi loans.
 * Computes interest ONLY on remaining unpaid principal (`principalAmount - principalRepaid`).
 */
export function computeGirviAccrual(
  loan: GirviAccrualInput,
  asOfDate: Date = new Date()
): GirviAccrualBreakdown {
  const policy = normalizeInterestPolicy(loan.interestPolicy, loan.interestType);
  const start = loan.startDate instanceof Date ? loan.startDate : new Date(loan.startDate);
  const startMs = Number.isNaN(start.getTime()) ? asOfDate.getTime() : start.getTime();
  const diffMs = Math.max(0, asOfDate.getTime() - startMs);
  const daysElapsed = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const monthsElapsed = Math.max(1, Math.ceil(daysElapsed / 30));

  const principal = Decimal.max(0, toDec2(loan.principalAmount));
  const repaid = Decimal.max(0, toDec2(loan.principalRepaid));
  const remainingPrincipal = Decimal.max(0, principal.minus(repaid)).toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP
  );

  const ratePct = Decimal.max(0, new Decimal(loan.monthlyInterestRate.toString()));
  const rateFraction = ratePct.div(100);
  const interestPaid = Decimal.max(0, toDec2(loan.totalInterestPaid));

  let totalAccrued = new Decimal(0);
  if (remainingPrincipal.gt(0) && rateFraction.gt(0)) {
    if (policy === "COMPOUND_MONTHLY") {
      const compoundFactor = new Decimal(1).plus(rateFraction).pow(monthsElapsed).minus(1);
      totalAccrued = remainingPrincipal
        .times(compoundFactor)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    } else {
      totalAccrued = remainingPrincipal
        .times(rateFraction)
        .times(monthsElapsed)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    }
  }

  const monthlyInterestOnRemaining = remainingPrincipal
    .times(rateFraction)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const unpaidInterest = Decimal.max(0, totalAccrued.minus(interestPaid)).toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP
  );
  const netPayableToRelease = remainingPrincipal
    .plus(unpaidInterest)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return {
    monthsElapsed,
    daysElapsed,
    totalAccruedInterest: totalAccrued.toNumber(),
    netPayableToRelease: netPayableToRelease.toNumber(),
    remainingPrincipal: remainingPrincipal.toNumber(),
    unpaidInterest: unpaidInterest.toNumber(),
    monthlyInterestOnRemaining: monthlyInterestOnRemaining.toNumber(),
    interestPolicy: policy,
  };
}
