import { AccountType, Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";

export const STANDARD_COA_ACCOUNTS: Array<{
  code: string;
  name: string;
  type: AccountType;
  openingBalance: number;
}> = [
  { code: "1010", name: "Cash in Counter Drawer", type: AccountType.ASSET, openingBalance: 50000 },
  { code: "1020", name: "HDFC Bank Current Account", type: AccountType.ASSET, openingBalance: 250000 },
  { code: "1030", name: "ICICI Merchant UPI / QR", type: AccountType.ASSET, openingBalance: 0 },
  { code: "1040", name: "Fine Bullion & Old Gold Safe", type: AccountType.ASSET, openingBalance: 0 },
  { code: "1050", name: "Customer Credit Receivables", type: AccountType.ASSET, openingBalance: 0 },
  { code: "1060", name: "Girvi Loan Book (Pawn Receivables)", type: AccountType.ASSET, openingBalance: 0 },
  { code: "1070", name: "Staff Advances & Loans Receivable", type: AccountType.ASSET, openingBalance: 0 },
  { code: "2010", name: "Wholesale Supplier Payables", type: AccountType.LIABILITY, openingBalance: 0 },
  { code: "2020", name: "Karigar Labour & Making Due", type: AccountType.LIABILITY, openingBalance: 0 },
  { code: "2030", name: "Customer Booking Advances", type: AccountType.LIABILITY, openingBalance: 0 },
  { code: "2040", name: "GST Output Payable Pool", type: AccountType.LIABILITY, openingBalance: 0 },
  { code: "2050", name: "Customer Credit Notes Payable", type: AccountType.LIABILITY, openingBalance: 0 },
  { code: "2060", name: "Staff Salaries Payable", type: AccountType.LIABILITY, openingBalance: 0 },
  { code: "2910", name: "Owner's Capital / Equity", type: AccountType.EQUITY, openingBalance: 300000 },
  { code: "3010", name: "Retail Jewellery Sales Revenue", type: AccountType.REVENUE, openingBalance: 0 },
  { code: "3020", name: "Making Charges & Service Income", type: AccountType.REVENUE, openingBalance: 0 },
  { code: "3030", name: "Girvi Loan Interest Income", type: AccountType.REVENUE, openingBalance: 0 },
  { code: "4010", name: "Showroom Refreshments & General Expenses", type: AccountType.EXPENSE, openingBalance: 0 },
  { code: "4020", name: "BIS Hallmarking & Assaying Charges", type: AccountType.EXPENSE, openingBalance: 0 },
  { code: "4030", name: "Presentation Boxes & Packaging", type: AccountType.EXPENSE, openingBalance: 0 },
  { code: "4040", name: "Showroom Utilities & Maintenance", type: AccountType.EXPENSE, openingBalance: 0 },
  { code: "4050", name: "Staff Salaries & Incentives", type: AccountType.EXPENSE, openingBalance: 0 },
  { code: "4060", name: "Karigar Making & Labour Expense", type: AccountType.EXPENSE, openingBalance: 0 },
  { code: "4070", name: "Cash Shortage & Excess", type: AccountType.EXPENSE, openingBalance: 0 },
  { code: "4080", name: "Purchase Rounding & Price Variance", type: AccountType.EXPENSE, openingBalance: 0 },
];

export async function seedDefaultAccountsForBusiness(
  tx: Prisma.TransactionClient,
  businessId: string
) {
  await tx.account.createMany({
    data: STANDARD_COA_ACCOUNTS.map((acc) => ({
      businessId,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      currentBalance: acc.openingBalance,
    })),
    skipDuplicates: true,
  });
}

export function resolveCashBankAccountCode(paymentMethod?: string | null): "1010" | "1020" | "1030" {
  const lower = String(paymentMethod || "Cash").trim().toLowerCase();
  if (lower.includes("upi")) return "1030";
  if (
    lower.includes("bank") ||
    lower.includes("neft") ||
    lower.includes("rtgs") ||
    lower.includes("imps") ||
    lower.includes("card") ||
    lower.includes("cheque")
  ) {
    return "1020";
  }
  return "1010";
}

export interface JournalLineInput {
  accountCode?: string;
  accountId?: string;
  debit?: number | string | Decimal | Prisma.Decimal;
  credit?: number | string | Decimal | Prisma.Decimal;
}

export interface PostJournalParams {
  voucherNumber?: string;
  voucherPrefix?: string;
  description: string;
  date?: Date;
  lines: JournalLineInput[];
  idempotencyKey?: string;
  createdById?: string;
  reversesEntryId?: string;
  branchId?: string | null;
  branchScopeKey?: string;
  transactionType?: string;
}

export function resolveBranchScopeKey(branchId?: string | null): string {
  const trimmed = typeof branchId === "string" ? branchId.trim() : "";
  return trimmed ? trimmed.slice(0, 60) : "HEAD_OFFICE";
}

function toMoneyDecimal(val: number | string | Decimal | Prisma.Decimal | undefined): Decimal {
  if (val === undefined || val === null || val === "") return new Decimal(0);
  const d = new Decimal(val.toString());
  if (!d.isFinite()) {
    throw new Error(`Invalid non-finite monetary amount: ${String(val)}`);
  }
  if (d.isNegative()) {
    throw new Error(`Journal line amounts cannot be negative (received ${d.toFixed(2)}).`);
  }
  return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/**
 * Single authoritative double-entry ledger writer:
 * 1. Normalizes all amounts to 2 decimal places using Decimal.js (ROUND_HALF_UP).
 * 2. Requires exact Debit === Credit equality (0.00 discrepancy, zero rounding tolerance).
 * 3. Supports idempotencyKey replay prevention without double-posting.
 * 4. Resolves accounts in canonical lexicographical lock order to prevent deadlocks.
 * 5. Inserts immutable JournalEntry + JournalLine records and updates Account balances atomically.
 */
export async function postBalancedJournalEntry(
  tx: Prisma.TransactionClient,
  businessId: string,
  params: PostJournalParams
) {
  const {
    voucherPrefix = "VCH",
    description,
    date = new Date(),
    lines,
    idempotencyKey,
    createdById,
    reversesEntryId,
    branchId,
    branchScopeKey,
    transactionType,
  } = params;

  const anyTx = tx as any;

  if (idempotencyKey && typeof anyTx.journalEntry?.findFirst === "function") {
    const existing = await anyTx.journalEntry.findFirst({
      where: { businessId, idempotencyKey: String(idempotencyKey) },
      include: { lines: true },
    });
    if (existing) {
      return existing;
    }
  }

  const normalizedLines = lines
    .map((l) => {
      const debit = toMoneyDecimal(l.debit);
      const credit = toMoneyDecimal(l.credit);
      if (debit.gt(0) && credit.gt(0)) {
        throw new Error(
          `Double-Entry Accounting Violation: A single journal line cannot carry both debit (${debit.toFixed(2)}) and credit (${credit.toFixed(2)}).`
        );
      }
      return {
        accountCode: l.accountCode ? String(l.accountCode).trim() : undefined,
        accountId: l.accountId ? String(l.accountId).trim() : undefined,
        debit,
        credit,
      };
    })
    .filter((l) => l.debit.gt(0) || l.credit.gt(0));

  if (normalizedLines.length < 2) {
    throw new Error(
      "Double-Entry Accounting Violation: A journal entry requires at least 2 active monetary lines."
    );
  }

  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  for (const l of normalizedLines) {
    if (!l.accountCode && !l.accountId) {
      throw new Error("Chart of Accounts Error: Each journal line requires accountCode or accountId.");
    }
    totalDebit = totalDebit.plus(l.debit);
    totalCredit = totalCredit.plus(l.credit);
  }

  if (!totalDebit.equals(totalCredit)) {
    throw new Error(
      `Double-Entry Accounting Violation: Total Debits (₹${totalDebit.toFixed(2)}) must equal Total Credits (₹${totalCredit.toFixed(2)}).`
    );
  }

  // Canonical lookup in sorted order prevents lock-order inversions under concurrent writes.
  const codeSet = Array.from(
    new Set(normalizedLines.map((l) => l.accountCode).filter((c): c is string => Boolean(c)))
  ).sort();
  const idSet = Array.from(
    new Set(normalizedLines.map((l) => l.accountId).filter((id): id is string => Boolean(id)))
  ).sort();

  const byCode = new Map<string, any>();
  const byId = new Map<string, any>();

  if (typeof anyTx.account?.findMany === "function") {
    if (codeSet.length > 0) {
      const found = await anyTx.account.findMany({
        where: { businessId, code: { in: codeSet } },
        orderBy: { code: "asc" },
      });
      for (const acc of found) {
        byCode.set(acc.code, acc);
        byId.set(acc.id, acc);
      }
    }
    if (idSet.length > 0) {
      const foundById = await anyTx.account.findMany({
        where: { businessId, id: { in: idSet } },
        orderBy: { code: "asc" },
      });
      for (const acc of foundById) {
        byCode.set(acc.code, acc);
        byId.set(acc.id, acc);
      }
    }
  }

  // Auto-seed standard Chart of Accounts once if any requested standard code is missing.
  const missingStandardCodes = codeSet.filter((c) => !byCode.has(c));
  if (missingStandardCodes.length > 0 && typeof anyTx.account?.createMany === "function") {
    await seedDefaultAccountsForBusiness(tx, businessId);
    const refreshed = await anyTx.account.findMany({
      where: { businessId, code: { in: codeSet } },
      orderBy: { code: "asc" },
    });
    for (const acc of refreshed) {
      byCode.set(acc.code, acc);
      byId.set(acc.id, acc);
    }
  }

  const netDeltasByAccountId = new Map<string, Decimal>();
  const resolvedLines: Array<{
    accountId: string;
    debitAmount: Prisma.Decimal;
    creditAmount: Prisma.Decimal;
  }> = [];

  for (const line of normalizedLines) {
    let account = line.accountId
      ? byId.get(line.accountId)
      : line.accountCode
      ? byCode.get(line.accountCode)
      : null;

    if (!account && typeof anyTx.account?.findUnique === "function" && line.accountCode) {
      account = await anyTx.account.findUnique({
        where: { businessId_code: { businessId, code: line.accountCode } },
      });
      if (!account) {
        await seedDefaultAccountsForBusiness(tx, businessId);
        account = await anyTx.account.findUnique({
          where: { businessId_code: { businessId, code: line.accountCode } },
        });
      }
    }

    if (!account && typeof anyTx.account?.findFirst === "function" && line.accountId) {
      account = await anyTx.account.findFirst({
        where: { id: line.accountId, businessId },
      });
    }

    if (!account) {
      throw new Error(
        `Chart of Accounts Error: Account '${line.accountCode || line.accountId}' does not exist in business ${businessId}.`
      );
    }
    byCode.set(account.code, account);
    byId.set(account.id, account);

    const delta =
      account.type === AccountType.ASSET || account.type === AccountType.EXPENSE
        ? line.debit.minus(line.credit)
        : line.credit.minus(line.debit);

    const prevDelta = netDeltasByAccountId.get(account.id) || new Decimal(0);
    netDeltasByAccountId.set(account.id, prevDelta.plus(delta));

    resolvedLines.push({
      accountId: account.id,
      debitAmount: new Prisma.Decimal(line.debit.toFixed(2)),
      creditAmount: new Prisma.Decimal(line.credit.toFixed(2)),
    });
  }

  const resolvedVoucherNumber =
    params.voucherNumber && String(params.voucherNumber).trim()
      ? String(params.voucherNumber).trim().slice(0, 50)
      : await allocateFySequenceNumber(tx, businessId, voucherPrefix, date);

  // Update balances in sorted account ID order using atomic DB increments.
  const sortedAccountIds = Array.from(netDeltasByAccountId.keys()).sort();
  for (const accountId of sortedAccountIds) {
    const netDelta = netDeltasByAccountId.get(accountId)!;
    if (!netDelta.isZero()) {
      await tx.account.update({
        where: { id: accountId },
        data: { currentBalance: { increment: new Prisma.Decimal(netDelta.toFixed(2)) } },
      });
    }
  }

  const effectiveBranchScopeKey = branchScopeKey || resolveBranchScopeKey(branchId);
  const entryData: Record<string, any> = {
    businessId,
    branchId: branchId || null,
    branchScopeKey: effectiveBranchScopeKey,
    transactionType: transactionType ? String(transactionType).trim().slice(0, 40) : null,
    voucherNumber: resolvedVoucherNumber,
    description,
    date,
    lines: {
      create: resolvedLines,
    },
  };
  if (idempotencyKey !== undefined) entryData.idempotencyKey = idempotencyKey;
  if (createdById !== undefined) entryData.createdById = createdById;
  if (reversesEntryId !== undefined) entryData.reversesEntryId = reversesEntryId;

  return tx.journalEntry.create({
    data: entryData as any,
    include: { lines: true },
  });
}

/**
 * Reverses a previously posted JournalEntry by creating an exact mirror contra entry
 * (debits <-> credits) and linking both entries immutably. Never deletes posted history.
 */
export async function reverseJournalEntry(
  tx: Prisma.TransactionClient,
  businessId: string,
  targetEntryId: string,
  params: {
    reason: string;
    date?: Date;
    idempotencyKey?: string;
    createdById?: string;
    voucherPrefix?: string;
    transactionType?: string;
  }
) {
  const anyTx = tx as any;

  if (params.idempotencyKey && typeof anyTx.journalEntry?.findFirst === "function") {
    const replay = await anyTx.journalEntry.findFirst({
      where: { businessId, idempotencyKey: params.idempotencyKey },
      include: { lines: true },
    });
    if (replay) return replay;
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "journal_entries" WHERE id = ${targetEntryId} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const target = await tx.journalEntry.findFirst({
    where: { id: targetEntryId, businessId },
    include: { lines: true },
  });
  if (!target) {
    throw new Error("NOT_FOUND: Target journal entry not found in showroom ledger.");
  }
  if ((target as any).status === "REVERSED" || (target as any).reversedEntryId) {
    throw new Error(
      `REVERSAL_CONFLICT: Journal voucher ${target.voucherNumber} has already been reversed.`
    );
  }

  const mirrorLines: JournalLineInput[] = (target.lines || []).map((line) => ({
    accountId: line.accountId,
    debit: line.creditAmount,
    credit: line.debitAmount,
  }));

  const reversal = await postBalancedJournalEntry(tx, businessId, {
    voucherPrefix: params.voucherPrefix || "REV",
    description: `REVERSAL of ${target.voucherNumber}: ${params.reason}`,
    date: params.date || new Date(),
    lines: mirrorLines,
    idempotencyKey: params.idempotencyKey,
    createdById: params.createdById,
    reversesEntryId: target.id,
    branchId: (target as any).branchId || null,
    branchScopeKey: (target as any).branchScopeKey || "HEAD_OFFICE",
    transactionType: params.transactionType || "REVERSAL",
  });

  await tx.journalEntry.update({
    where: { id: target.id },
    data: {
      status: "REVERSED",
      reversedEntryId: reversal.id,
    } as any,
  });

  return reversal;
}
