import Decimal from "decimal.js";
import { ROLE_PERMISSIONS } from "../auth/permissions";
import type { RoleType } from "../auth/types";
import type {
  JobCard,
  JobCardOverdueInfo,
  JobCardReconciliationSummary,
  Karigar,
  KarigarReconciliationStatement,
  KarigarTransaction,
  MetalCustodyReconciliation,
} from "./types";

export const CUSTODY_EPSILON = new Decimal("0.001");

export function toWeightDecimal(value: number | string | Decimal | null | undefined): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal("0.000");
  const d = new Decimal(value.toString());
  if (!d.isFinite()) {
    throw new Error(`VALIDATION_ERROR: Invalid non-finite weight value '${String(value)}'.`);
  }
  return d.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function toMoneyDecimal(value: number | string | Decimal | null | undefined): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal("0.00");
  const d = new Decimal(value.toString());
  if (!d.isFinite()) {
    throw new Error(`VALIDATION_ERROR: Invalid non-finite monetary value '${String(value)}'.`);
  }
  return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function normalizeMetalType(metal?: string | null): "GOLD" | "SILVER" {
  return String(metal || "GOLD").trim().toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
}

/**
 * Resolves a purity/fineness specification into a normalized decimal ratio in (0, 1].
 * Supports:
 * - Explicit fineness: 0.9167 (ratio), 91.67 (percent), or 916.7 (permille)
 * - Standard Gold karats: 24K (1.0 / 0.999 if explicit 99.9 / 995), 22K (0.9167), 20K (0.8333), 18K (0.75), 14K (0.5833)
 * - Standard Silver fineness: 999 (0.999), 925 / Sterling (0.925), 800 (0.8)
 */
export function resolveMetalFineness(params: {
  metal?: "gold" | "silver" | string | null;
  purity?: string | null;
  fineness?: number | string | Decimal | null;
}): Decimal {
  const { metal, purity, fineness } = params;

  if (fineness !== undefined && fineness !== null && String(fineness).trim() !== "") {
    const raw = new Decimal(fineness.toString());
    if (!raw.isFinite() || raw.lte(0) || raw.gt(1000)) {
      throw new Error(`VALIDATION_ERROR: Fineness '${String(fineness)}' must be between 0 and 1000.`);
    }
    if (raw.lte(1)) return raw;
    if (raw.lte(100)) return raw.div(100);
    return raw.div(1000);
  }

  const purityStr = String(purity || "").trim().toUpperCase();
  const isSilver = normalizeMetalType(metal) === "SILVER";

  if (!purityStr) {
    return isSilver ? new Decimal("0.999") : new Decimal("0.9167");
  }

  if (purityStr.includes("24K")) {
    if (purityStr.includes("995") || purityStr.includes("99.5")) return new Decimal("0.995");
    if (isSilver) return new Decimal("0.999");
    return new Decimal("1");
  }
  if (purityStr.includes("22K") || purityStr.includes("916")) {
    return new Decimal("0.9167");
  }
  if (purityStr.includes("20K") || purityStr.includes("833")) {
    return new Decimal("0.8333");
  }
  if (purityStr.includes("18K") || purityStr.includes("750")) {
    return new Decimal("0.75");
  }
  if (purityStr.includes("14K") || purityStr.includes("585")) {
    return new Decimal("0.5833");
  }
  if (purityStr.includes("925") || purityStr.includes("STERLING")) {
    return new Decimal("0.925");
  }
  if (purityStr.includes("999")) {
    return new Decimal("0.999");
  }
  if (purityStr.includes("995")) {
    return new Decimal("0.995");
  }
  if (purityStr.includes("800")) {
    return new Decimal("0.8");
  }

  const pctMatch = purityStr.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const pct = new Decimal(pctMatch[1]);
    if (pct.gt(0) && pct.lte(100)) {
      return pct.div(100);
    }
  }

  const numericMatch = purityStr.match(/^(\d+(?:\.\d+)?)$/);
  if (numericMatch) {
    const num = new Decimal(numericMatch[1]);
    if (num.gt(0) && num.lte(1)) return num;
    if (num.gt(1) && num.lte(100)) return num.div(100);
    if (num.gt(100) && num.lte(1000)) return num.div(1000);
  }

  throw new Error(`VALIDATION_ERROR: Unrecognized purity/fineness '${String(purity)}'.`);
}

/**
 * Converts physical metal weight (grams) into pure fine-metal equivalent (grams)
 * using exact Decimal.js arithmetic rounded to 3 decimal places.
 */
export function computeFineWeight(
  actualWeightGrams: number | string | Decimal,
  fineness: number | string | Decimal
): Decimal {
  const wt = toWeightDecimal(actualWeightGrams);
  if (wt.isNegative()) {
    throw new Error(`VALIDATION_ERROR: Metal weight cannot be negative (${wt.toFixed(3)}g).`);
  }
  const ratio = new Decimal(fineness.toString());
  if (!ratio.isFinite() || ratio.lte(0) || ratio.gt(1)) {
    throw new Error(`VALIDATION_ERROR: Invalid fineness ratio '${ratio.toString()}'.`);
  }
  return wt.times(ratio).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

/**
 * Separates and validates physical ornament weights and computes fine-metal weight.
 */
export function computePhysicalToFine(params: {
  metal?: "gold" | "silver" | string | null;
  grossWeight?: number | string | null;
  stoneWeight?: number | string | null;
  otherDeductions?: number | string | null;
  netWeight?: number | string | null;
  purity?: string | null;
  fineness?: number | string | Decimal | null;
}) {
  const stoneWeight = toWeightDecimal(params.stoneWeight ?? 0);
  const otherDeductions = toWeightDecimal(params.otherDeductions ?? 0);
  if (stoneWeight.isNegative() || otherDeductions.isNegative()) {
    throw new Error("VALIDATION_ERROR: Stone weight and other deductions cannot be negative.");
  }

  const hasGross =
    params.grossWeight !== undefined && params.grossWeight !== null && String(params.grossWeight) !== "";
  const hasNet =
    params.netWeight !== undefined && params.netWeight !== null && String(params.netWeight) !== "";

  const grossWeight = hasGross
    ? toWeightDecimal(params.grossWeight)
    : hasNet
    ? toWeightDecimal(params.netWeight).plus(stoneWeight).plus(otherDeductions)
    : new Decimal("0.000");

  const netWeight = hasNet
    ? toWeightDecimal(params.netWeight)
    : Decimal.max(0, grossWeight.minus(stoneWeight).minus(otherDeductions)).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP
      );

  if (netWeight.isNegative() || grossWeight.isNegative()) {
    throw new Error("VALIDATION_ERROR: Gross weight and net weight cannot be negative.");
  }

  const totalPhysical = netWeight.plus(stoneWeight).plus(otherDeductions);
  if (totalPhysical.gt(grossWeight.plus("0.001"))) {
    throw new Error(
      "VALIDATION_ERROR: Ornament netWeight + stoneWeight + otherDeductions cannot exceed grossWeight."
    );
  }

  const fineness = resolveMetalFineness({
    metal: params.metal,
    purity: params.purity,
    fineness: params.fineness,
  });
  const fineWeight = computeFineWeight(netWeight, fineness);

  return {
    grossWeight,
    stoneWeight,
    otherDeductions,
    netWeight,
    fineness,
    fineWeight,
  };
}

/**
 * Computes monetary labour valuation independently from physical/fine metal weights.
 */
export function computeLabourValuation(params: {
  netWeight: number | string | Decimal;
  labourRate?: number | string | Decimal | null;
  labourType?: "per_gram" | "fixed" | string | null;
  explicitLabourCharges?: number | string | Decimal | null;
}): Decimal {
  if (
    params.explicitLabourCharges !== undefined &&
    params.explicitLabourCharges !== null &&
    String(params.explicitLabourCharges).trim() !== ""
  ) {
    const explicit = toMoneyDecimal(params.explicitLabourCharges);
    if (explicit.isNegative()) {
      throw new Error("VALIDATION_ERROR: Labour charges cannot be negative.");
    }
    return explicit;
  }

  const rate = toMoneyDecimal(params.labourRate ?? 0);
  if (rate.isNegative()) {
    throw new Error("VALIDATION_ERROR: Labour rate cannot be negative.");
  }
  if (rate.isZero()) return new Decimal("0.00");

  const type = String(params.labourType || "per_gram").toLowerCase();
  if (type === "fixed") {
    return rate;
  }
  const net = toWeightDecimal(params.netWeight);
  return net.times(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function computeAllowedWastageGrams(
  issuedFineWeightGrams: number | string | Decimal,
  allowedWastagePercent: number | string | Decimal
): Decimal {
  const issued = toWeightDecimal(issuedFineWeightGrams);
  const pct = new Decimal(allowedWastagePercent?.toString() || "0");
  if (issued.lte(0) || pct.lte(0)) return new Decimal("0.000");
  return issued.times(pct).div(100).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function hasSupervisorWastageApprovalPermission(session?: {
  role?: string;
  permissions?: string[];
}): boolean {
  if (!session) return false;
  if (Array.isArray(session.permissions) && session.permissions.length > 0) {
    return (
      session.permissions.includes("OVERRIDE_MAKING_CHARGES") ||
      session.permissions.includes("MANAGE_EMPLOYEES")
    );
  }
  const role = (session.role || "SALESPERSON").toUpperCase() as RoleType;
  const rolePerms = ROLE_PERMISSIONS[role];
  if (!rolePerms) return false;
  return Boolean(rolePerms.OVERRIDE_MAKING_CHARGES || rolePerms.MANAGE_EMPLOYEES);
}

/**
 * Enforces JobCard allowed wastage percentage unless an authorized supervisor/manager
 * (OVERRIDE_MAKING_CHARGES or MANAGE_EMPLOYEES) provides explicit wastageApprovedById.
 */
export function evaluateWastageApproval(params: {
  issuedFineWeightGrams: number | string | Decimal;
  allowedWastagePercent: number | string | Decimal;
  existingWastageGrams?: number | string | Decimal;
  newWastageGrams: number | string | Decimal;
  session?: { role?: string; permissions?: string[]; id?: string };
  wastageApprovedById?: string | null;
}) {
  const allowedWastageGrams = computeAllowedWastageGrams(
    params.issuedFineWeightGrams,
    params.allowedWastagePercent
  );
  const existingWastage = toWeightDecimal(params.existingWastageGrams ?? 0);
  const newWastage = toWeightDecimal(params.newWastageGrams);
  const cumulativeWastageGrams = existingWastage
    .plus(newWastage)
    .toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  const exceedsAllowed = cumulativeWastageGrams.gt(allowedWastageGrams);
  const approverId = params.wastageApprovedById ? String(params.wastageApprovedById).trim() : "";

  if (exceedsAllowed) {
    if (!hasSupervisorWastageApprovalPermission(params.session)) {
      throw new Error(
        `Security Exception: Wastage ${cumulativeWastageGrams.toFixed(3)}g exceeds allowed limit ${allowedWastageGrams.toFixed(3)}g (${params.allowedWastagePercent}%). Supervisor permission (OVERRIDE_MAKING_CHARGES or MANAGE_EMPLOYEES) is required.`
      );
    }
    if (!approverId) {
      throw new Error(
        `VALIDATION_ERROR: Excess wastage (${cumulativeWastageGrams.toFixed(3)}g > ${allowedWastageGrams.toFixed(3)}g) requires explicit supervisor approval ID (wastageApprovedById).`
      );
    }
  }

  return {
    allowedWastageGrams,
    existingWastage,
    newWastage,
    cumulativeWastageGrams,
    exceedsAllowed,
    approvedById: approverId || undefined,
  };
}

function toUtcDayEpoch(input: string | Date): number {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return 0;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Evaluates overdue work status for a manufacturing Job Card.
 */
export function computeJobCardOverdueStatus(
  jobCard: Pick<JobCard, "status" | "expectedDeliveryDate">,
  asOfDate: Date = new Date()
): JobCardOverdueInfo {
  if (
    jobCard.status === "completed" ||
    jobCard.status === "delivered" ||
    jobCard.status === "cancelled"
  ) {
    return { isOverdue: false, daysOverdue: 0, daysRemaining: 0, severity: "on_track" };
  }

  const dueEpoch = toUtcDayEpoch(jobCard.expectedDeliveryDate);
  const asOfEpoch = toUtcDayEpoch(asOfDate);
  if (!dueEpoch || !asOfEpoch) {
    return { isOverdue: false, daysOverdue: 0, daysRemaining: 0, severity: "on_track" };
  }

  const msPerDay = 86_400_000;
  const diffDays = Math.round((asOfEpoch - dueEpoch) / msPerDay);

  if (diffDays > 0) {
    return {
      isOverdue: true,
      daysOverdue: diffDays,
      daysRemaining: 0,
      severity: diffDays > 7 ? "critical" : "overdue",
    };
  }

  const daysRemaining = Math.abs(diffDays);
  return {
    isOverdue: false,
    daysOverdue: 0,
    daysRemaining,
    severity: daysRemaining <= 2 ? "due_soon" : "on_track",
  };
}

function summarizeTxnListForMetal(txns: KarigarTransaction[], metal: "gold" | "silver") {
  let issued = new Decimal("0.000");
  let finished = new Decimal("0.000");
  let scrap = new Decimal("0.000");
  let wastage = new Decimal("0.000");

  for (const t of txns) {
    if (t.metal !== metal) continue;
    const delta = toWeightDecimal(t.fineWeightDelta ?? 0);
    const txnWastage = toWeightDecimal(t.wastageGrams ?? 0);

    if (t.type === "issue_metal") {
      if (delta.gt(0)) issued = issued.plus(delta);
    } else if (t.type === "receive_ornament") {
      const settled = delta.abs();
      const inlineWastage = txnWastage.gt(0) ? Decimal.min(settled, txnWastage) : new Decimal("0.000");
      finished = finished.plus(settled.minus(inlineWastage));
      wastage = wastage.plus(inlineWastage);
    } else if (t.type === "return_scrap") {
      scrap = scrap.plus(delta.abs());
    } else if (t.type === "wastage_adjustment") {
      const w = txnWastage.gt(0) ? txnWastage : delta.abs();
      wastage = wastage.plus(w);
    }
  }

  const totalSettled = finished.plus(scrap).plus(wastage).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  const remaining = issued.minus(totalSettled).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  return {
    issued: issued.toDecimalPlaces(3, Decimal.ROUND_HALF_UP),
    finished: finished.toDecimalPlaces(3, Decimal.ROUND_HALF_UP),
    scrap: scrap.toDecimalPlaces(3, Decimal.ROUND_HALF_UP),
    wastage: wastage.toDecimalPlaces(3, Decimal.ROUND_HALF_UP),
    totalSettled,
    remaining,
  };
}

export function buildJobCardReconciliation(
  jobCard: JobCard,
  allTxns: KarigarTransaction[],
  asOfDate: Date = new Date()
): JobCardReconciliationSummary {
  const jcTxns = allTxns.filter((t) => t.jobCardId === jobCard.id);
  const summary = summarizeTxnListForMetal(jcTxns, jobCard.metal);

  const jcIssued = toWeightDecimal(jobCard.issuedFineWeightGrams);
  const issuedFine = jcIssued.gt(0) ? jcIssued : summary.issued;

  const jcReturned =
    jobCard.returnedFineWeightGrams !== undefined && jobCard.returnedFineWeightGrams !== null
      ? toWeightDecimal(jobCard.returnedFineWeightGrams)
      : summary.totalSettled;

  const remainingCustody = Decimal.max(
    0,
    issuedFine.minus(jcReturned)
  ).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  const allowedWastageGrams = computeAllowedWastageGrams(
    issuedFine,
    jobCard.allowedWastagePercent
  );
  const wastagePercentUsed = issuedFine.gt(0)
    ? summary.wastage.div(issuedFine).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
    : 0;

  const batchCount = jcTxns.filter(
    (t) => t.type === "receive_ornament" || t.type === "return_scrap"
  ).length;

  return {
    jobCardId: jobCard.id,
    jobCardNumber: jobCard.jobCardNumber,
    title: jobCard.title,
    karigarId: jobCard.karigarId,
    karigarName: jobCard.karigarName,
    metal: jobCard.metal,
    status: jobCard.status,
    issuedFineGrams: issuedFine.toNumber(),
    finishedOrnamentFineGrams: summary.finished.toNumber(),
    scrapReturnedFineGrams: summary.scrap.toNumber(),
    approvedWastageGrams: summary.wastage.toNumber(),
    returnedFineGrams: jcReturned.toNumber(),
    remainingCustodyGrams: remainingCustody.toNumber(),
    allowedWastagePercent: jobCard.allowedWastagePercent,
    allowedWastageGrams: allowedWastageGrams.toNumber(),
    wastagePercentUsed,
    batchCount,
    expectedDeliveryDate: jobCard.expectedDeliveryDate,
    overdue: computeJobCardOverdueStatus(jobCard, asOfDate),
  };
}

function buildMetalReconciliation(
  txns: KarigarTransaction[],
  metal: "gold" | "silver",
  ledgerBalance: number
): MetalCustodyReconciliation {
  const s = summarizeTxnListForMetal(txns, metal);
  const ledger = toWeightDecimal(ledgerBalance);
  const variance = ledger.minus(s.remaining).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  return {
    metal,
    issuedFineGrams: s.issued.toNumber(),
    finishedOrnamentFineGrams: s.finished.toNumber(),
    scrapReturnedFineGrams: s.scrap.toNumber(),
    approvedWastageGrams: s.wastage.toNumber(),
    totalSettledFineGrams: s.totalSettled.toNumber(),
    computedRemainingCustodyGrams: s.remaining.toNumber(),
    ledgerBalanceGrams: ledger.toNumber(),
    unreconciledVarianceGrams: variance.toNumber(),
  };
}

/**
 * Builds a complete artisan reconciliation statement:
 * Issued vs (Finished Ornaments + Scrap Returned + Approved Wastage) = Remaining Custody,
 * plus Labour Accrued vs Settled vs Advances and Overdue Work-Order counts.
 */
export function buildKarigarReconciliationStatement(
  karigar: Karigar,
  allTxns: KarigarTransaction[],
  allJobCards: JobCard[],
  asOfDate: Date = new Date()
): KarigarReconciliationStatement {
  const kTxns = allTxns.filter((t) => t.karigarId === karigar.id);
  const kJobCards = allJobCards.filter((jc) => jc.karigarId === karigar.id);

  let accrued = new Decimal("0.00");
  let settled = new Decimal("0.00");
  let advance = new Decimal("0.00");

  for (const t of kTxns) {
    if (t.type === "receive_ornament" && t.labourAmount) {
      accrued = accrued.plus(toMoneyDecimal(t.labourAmount));
    } else if (t.type === "labour_payment" && t.paymentAmount) {
      const amt = toMoneyDecimal(t.paymentAmount);
      const isAdvance =
        String(t.notes || "").toUpperCase().includes("[CASH ADVANCE]") ||
        String(t.notes || "").toUpperCase().includes("CASH_ADVANCE");
      if (isAdvance) {
        advance = advance.plus(amt);
      } else {
        settled = settled.plus(amt);
      }
    }
  }

  const jobCardReconciliations = kJobCards.map((jc) =>
    buildJobCardReconciliation(jc, kTxns, asOfDate)
  );
  const activeJobCardsCount = jobCardReconciliations.filter(
    (jc) => jc.status !== "completed" && jc.status !== "delivered" && jc.status !== "cancelled"
  ).length;
  const overdueJobCardsCount = jobCardReconciliations.filter((jc) => jc.overdue.isOverdue).length;

  return {
    karigarId: karigar.id,
    karigarName: karigar.name,
    gold: buildMetalReconciliation(kTxns, "gold", karigar.pureGoldBalanceGrams),
    silver: buildMetalReconciliation(kTxns, "silver", karigar.pureSilverBalanceGrams),
    totalLabourAccruedINR: accrued.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    totalLabourSettledINR: settled.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    totalCashAdvanceINR: advance.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    labourBalanceDueINR: toMoneyDecimal(karigar.labourBalanceDue).toNumber(),
    activeJobCardsCount,
    overdueJobCardsCount,
    jobCards: jobCardReconciliations,
  };
}

export function buildAllKarigarReconciliations(
  karigars: Karigar[],
  transactions: KarigarTransaction[],
  jobCards: JobCard[],
  asOfDate: Date = new Date()
): KarigarReconciliationStatement[] {
  return karigars.map((k) =>
    buildKarigarReconciliationStatement(k, transactions, jobCards, asOfDate)
  );
}
