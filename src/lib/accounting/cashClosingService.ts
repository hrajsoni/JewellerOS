import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { toIstDateString } from "@/lib/datePolicy";
import { allocateNextSequence } from "@/lib/accounting/sequenceService";
import {
  postBalancedJournalEntry,
  reverseJournalEntry,
  seedDefaultAccountsForBusiness,
} from "@/lib/accounting/journalService";

export const HEAD_OFFICE_BRANCH_SCOPE = "HEAD_OFFICE";

export function toBranchScopeKey(branchId?: string | null): string {
  const trimmed = typeof branchId === "string" ? branchId.trim() : "";
  return trimmed ? trimmed.slice(0, 60) : HEAD_OFFICE_BRANCH_SCOPE;
}

export interface CashClosingSummary {
  branchScopeKey: string;
  istDate: string;
  shiftLabel: string;
  effectiveStartAt: Date;
  effectiveEndAt: Date;
  openingCash: Decimal;
  cashSales: Decimal;
  cashAdvances: Decimal;
  supplierCashPaid: Decimal;
  karigarCashPaid: Decimal;
  cashExpenses: Decimal;
  expectedCash: Decimal;
  priorClosingId: string | null;
  priorClosingSequence: number;
}

function classifyCashOutflowBucket(description: string, voucherNumber: string):
  | "cashAdvances"
  | "supplierCashPaid"
  | "karigarCashPaid"
  | "cashExpenses" {
  const hay = `${voucherNumber} ${description}`.toLowerCase();
  if (
    hay.includes("staff") ||
    hay.includes("salary") ||
    hay.includes("advance") ||
    hay.includes("girvi") ||
    hay.includes("loan") ||
    hay.includes("stf") ||
    hay.includes("grv")
  ) {
    return "cashAdvances";
  }
  if (hay.includes("supplier") || hay.includes("purchase") || hay.includes("pur-") || hay.includes("spay")) {
    return "supplierCashPaid";
  }
  if (hay.includes("karigar") || hay.includes("labour") || hay.includes("kgr") || hay.includes("klay")) {
    return "karigarCashPaid";
  }
  return "cashExpenses";
}

function dec2(val: number | string | Decimal | Prisma.Decimal | null | undefined): Decimal {
  if (val === undefined || val === null || val === "") return new Decimal(0);
  return new Decimal(val.toString()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Computes expected cash strictly from posted GL Account 1010 movements over the
 * continuous shift window (priorLockedClosing.effectiveEndAt, targetEndAt].
 */
export async function computeServerCashWindowSummary(
  tx: Prisma.TransactionClient,
  businessId: string,
  params: {
    branchId?: string | null;
    shiftLabel?: string;
    targetEndAt?: Date;
  } = {}
): Promise<CashClosingSummary> {
  const branchScopeKey = toBranchScopeKey(params.branchId);
  const shiftLabel = (params.shiftLabel || "FULL_DAY").trim().toUpperCase().slice(0, 30);
  const targetEndAt = params.targetEndAt ? new Date(params.targetEndAt) : new Date();
  if (Number.isNaN(targetEndAt.getTime())) {
    throw new Error("VALIDATION_ERROR: Invalid targetEndAt timestamp supplied for cash closing.");
  }
  const istDate = toIstDateString(targetEndAt);

  const anyTx = tx as any;
  let cashAccount = await tx.account.findUnique({
    where: { businessId_code: { businessId, code: "1010" } },
  });
  if (!cashAccount && typeof anyTx.account?.createMany === "function") {
    await seedDefaultAccountsForBusiness(tx, businessId);
    cashAccount = await tx.account.findUnique({
      where: { businessId_code: { businessId, code: "1010" } },
    });
  }
  if (!cashAccount) {
    throw new Error("Chart of Accounts Error: Cash account (1010) is not initialized.");
  }

  const prior = await tx.dailyCashClosing.findFirst({
    where: {
      businessId,
      branchScopeKey,
      status: "LOCKED",
    } as any,
    orderBy: { closingSequence: "desc" } as any,
  });

  const effectiveStartAt = prior ? new Date((prior as any).effectiveEndAt) : new Date(0);
  if (targetEndAt.getTime() <= effectiveStartAt.getTime()) {
    throw new Error(
      `VALIDATION_ERROR: Closing timestamp (${targetEndAt.toISOString()}) must be strictly after prior locked shift end (${effectiveStartAt.toISOString()}).`
    );
  }

  const windowLines = await tx.journalLine.findMany({
    where: {
      accountId: cashAccount.id,
      journalEntry: {
        businessId,
        status: "POSTED",
        date: {
          gt: effectiveStartAt,
          lte: targetEndAt,
        },
      } as any,
    },
    include: {
      journalEntry: {
        select: { id: true, description: true, voucherNumber: true, date: true },
      },
    },
  });

  let cashSales = new Decimal(0);
  let cashAdvances = new Decimal(0);
  let supplierCashPaid = new Decimal(0);
  let karigarCashPaid = new Decimal(0);
  let cashExpenses = new Decimal(0);

  for (const line of windowLines) {
    const debit = dec2(line.debitAmount);
    const credit = dec2(line.creditAmount);
    if (debit.gt(0)) {
      cashSales = cashSales.plus(debit);
    }
    if (credit.gt(0)) {
      const bucket = classifyCashOutflowBucket(
        line.journalEntry?.description || "",
        line.journalEntry?.voucherNumber || ""
      );
      if (bucket === "cashAdvances") cashAdvances = cashAdvances.plus(credit);
      else if (bucket === "supplierCashPaid") supplierCashPaid = supplierCashPaid.plus(credit);
      else if (bucket === "karigarCashPaid") karigarCashPaid = karigarCashPaid.plus(credit);
      else cashExpenses = cashExpenses.plus(credit);
    }
  }

  let openingCash: Decimal;
  if (prior) {
    openingCash = dec2(prior.physicalCash);
  } else {
    // Derive exact initial Day-1 cash float before any posted historical 1010 movements.
    const allPostedLines = await tx.journalLine.findMany({
      where: {
        accountId: cashAccount.id,
        journalEntry: {
          businessId,
          status: "POSTED",
        } as any,
      },
      select: { debitAmount: true, creditAmount: true },
    });
    let netHistoricalPosted = new Decimal(0);
    for (const l of allPostedLines) {
      netHistoricalPosted = netHistoricalPosted.plus(dec2(l.debitAmount)).minus(dec2(l.creditAmount));
    }
    openingCash = dec2(cashAccount.currentBalance).minus(netHistoricalPosted).toDecimalPlaces(2);
  }

  const totalOutflows = cashAdvances.plus(supplierCashPaid).plus(karigarCashPaid).plus(cashExpenses);
  const expectedCash = openingCash.plus(cashSales).minus(totalOutflows).toDecimalPlaces(2);

  return {
    branchScopeKey,
    istDate,
    shiftLabel,
    effectiveStartAt,
    effectiveEndAt: targetEndAt,
    openingCash,
    cashSales,
    cashAdvances,
    supplierCashPaid,
    karigarCashPaid,
    cashExpenses,
    expectedCash,
    priorClosingId: prior ? prior.id : null,
    priorClosingSequence: prior ? Number((prior as any).closingSequence || 0) : 0,
  };
}

export async function recordDailyCashClosing(
  tx: Prisma.TransactionClient,
  businessId: string,
  params: {
    branchId?: string | null;
    shiftLabel?: string;
    targetEndAt?: Date | string;
    physicalCash: number | string | Decimal;
    denominations?: Record<string, unknown>;
    closedBy?: string;
    approvedById?: string;
    varianceReason?: string;
    notes?: string;
  }
) {
  const targetEndAt = params.targetEndAt ? new Date(params.targetEndAt) : new Date();
  if (Number.isNaN(targetEndAt.getTime())) {
    throw new Error("VALIDATION_ERROR: Invalid targetEndAt date.");
  }
  if (targetEndAt.getTime() > Date.now() + 60_000) {
    throw new Error("VALIDATION_ERROR: Cash closing cutoff cannot be in the future.");
  }

  const branchScopeKey = toBranchScopeKey(params.branchId);
  const shiftLabel = (params.shiftLabel || "FULL_DAY").trim().toUpperCase().slice(0, 30);

  // Serialize closing sequence per counter/branch scope without blocking other operations.
  const closingSequence = await allocateNextSequence(
    tx,
    businessId,
    `CLOSE-${branchScopeKey}`.slice(0, 40)
  );

  const summary = await computeServerCashWindowSummary(tx, businessId, {
    branchId: params.branchId,
    shiftLabel,
    targetEndAt,
  });

  const existingActive = await tx.dailyCashClosing.findFirst({
    where: {
      businessId,
      branchScopeKey,
      date: summary.istDate,
      shiftLabel,
      status: "LOCKED",
    } as any,
  });
  if (existingActive) {
    throw new Error(
      `CONFLICT_CLOSING: Cash closing for ${summary.istDate} (${shiftLabel} / ${branchScopeKey}) is already LOCKED. Supervisor reversal is required before re-closing.`
    );
  }

  const physical = dec2(params.physicalCash);
  if (physical.isNegative()) {
    throw new Error("VALIDATION_ERROR: Physical cash count cannot be negative.");
  }

  const discrepancy = physical.minus(summary.expectedCash).toDecimalPlaces(2);
  let varianceVoucherNote = "";

  if (!discrepancy.isZero()) {
    const reason = String(params.varianceReason || params.notes || "").trim();
    if (!params.approvedById || reason.length < 3) {
      throw new Error(
        `DISCREPANCY_APPROVAL_REQUIRED: Cash discrepancy of ₹${discrepancy.toFixed(2)} requires supervisor approval (approvedById) and varianceReason.`
      );
    }
    const absVariance = discrepancy.abs();
    const isExcess = discrepancy.gt(0);
    // Dated exactly at targetEndAt so subsequent shift (> targetEndAt) never double-counts this adjustment.
    const varianceEntry = await postBalancedJournalEntry(tx, businessId, {
      voucherPrefix: "CLS",
      description: `Cash Closing Variance (${summary.istDate} ${shiftLabel}): ${isExcess ? "Excess" : "Shortage"} ₹${absVariance.toFixed(2)} — ${reason}`,
      date: targetEndAt,
      createdById: params.approvedById,
      idempotencyKey: `cash-closing-var:${businessId}:${branchScopeKey}:${closingSequence}`,
      lines: isExcess
        ? [
            { accountCode: "1010", debit: absVariance, credit: 0 },
            { accountCode: "4070", debit: 0, credit: absVariance },
          ]
        : [
            { accountCode: "4070", debit: absVariance, credit: 0 },
            { accountCode: "1010", debit: 0, credit: absVariance },
          ],
    });
    varianceVoucherNote = ` [Variance JV ${varianceEntry.voucherNumber}]`;
  }

  const created = await tx.dailyCashClosing.create({
    data: {
      businessId,
      branchId: params.branchId || null,
      branchScopeKey,
      date: summary.istDate,
      shiftLabel,
      closingSequence,
      effectiveStartAt: summary.effectiveStartAt,
      effectiveEndAt: summary.effectiveEndAt,
      openingCash: new Prisma.Decimal(summary.openingCash.toFixed(2)),
      cashSales: new Prisma.Decimal(summary.cashSales.toFixed(2)),
      cashAdvances: new Prisma.Decimal(summary.cashAdvances.toFixed(2)),
      supplierCashPaid: new Prisma.Decimal(summary.supplierCashPaid.toFixed(2)),
      karigarCashPaid: new Prisma.Decimal(summary.karigarCashPaid.toFixed(2)),
      cashExpenses: new Prisma.Decimal(summary.cashExpenses.toFixed(2)),
      expectedCash: new Prisma.Decimal(summary.expectedCash.toFixed(2)),
      physicalCash: new Prisma.Decimal(physical.toFixed(2)),
      discrepancy: new Prisma.Decimal(discrepancy.toFixed(2)),
      status: "LOCKED",
      isLocked: true,
      approvedById: params.approvedById || null,
      varianceReason: params.varianceReason || null,
      denominations: (params.denominations || {}) as Prisma.InputJsonValue,
      closedBy: params.closedBy || "Owner",
      closedAt: targetEndAt,
      notes: `${params.notes || ""}${varianceVoucherNote}`.trim() || undefined,
    } as any,
  });

  return created;
}

export async function reverseDailyCashClosing(
  tx: Prisma.TransactionClient,
  businessId: string,
  params: {
    closingId: string;
    reversedById: string;
    reason: string;
  }
) {
  if (!params.reason || params.reason.trim().length < 3) {
    throw new Error("VALIDATION_ERROR: A reversal reason is required.");
  }

  const target = await tx.dailyCashClosing.findFirst({
    where: { id: params.closingId, businessId },
  });
  if (!target) {
    throw new Error("NOT_FOUND: Cash closing record not found.");
  }
  if (target.status === "REVERSED") {
    throw new Error("CONFLICT_CLOSING: Cash closing is already reversed.");
  }

  const latestLocked = await tx.dailyCashClosing.findFirst({
    where: {
      businessId,
      branchScopeKey: (target as any).branchScopeKey || HEAD_OFFICE_BRANCH_SCOPE,
      status: "LOCKED",
    } as any,
    orderBy: { closingSequence: "desc" } as any,
  });

  if (latestLocked && latestLocked.id !== target.id) {
    throw new Error(
      "CONFLICT_CLOSING: Only the most recent LOCKED cash closing in this counter chain can be reversed."
    );
  }

  const seq = Number((target as any).closingSequence || 1);
  const scope = (target as any).branchScopeKey || HEAD_OFFICE_BRANCH_SCOPE;
  const varianceKey = `cash-closing-var:${businessId}:${scope}:${seq}`;
  const varianceEntry = await tx.journalEntry.findFirst({
    where: { businessId, idempotencyKey: varianceKey } as any,
  });
  if (varianceEntry && (varianceEntry as any).status !== "REVERSED") {
    await reverseJournalEntry(tx, businessId, varianceEntry.id, {
      reason: `Cash closing reopened (${target.date} ${(target as any).shiftLabel}): ${params.reason}`,
      idempotencyKey: `rev:${varianceKey}`,
      createdById: params.reversedById,
    });
  }

  return tx.dailyCashClosing.update({
    where: { id: target.id },
    data: {
      status: "REVERSED",
      isLocked: false,
      reversedById: params.reversedById,
      reversedAt: new Date(),
      notes: `${target.notes || ""}\n[REVERSED: ${params.reason.trim()}]`.trim(),
    } as any,
  });
}
