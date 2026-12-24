import crypto from "node:crypto";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import { postBalancedJournalEntry } from "@/lib/accounting/journalService";

export class BankReconError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "BANK_RECON_ERROR") {
    super(message);
    this.name = "BankReconError";
    this.status = status;
    this.code = code;
  }
}

export interface ParsedStatementRow {
  txnDate: Date;
  valueDate?: Date;
  narration: string;
  referenceNumber: string | null;
  direction: "CREDIT" | "DEBIT";
  amount: number;
}

function dec2(v: any): Decimal {
  const d = new Decimal(v === null || v === undefined || v === "" ? 0 : String(v));
  return d.isFinite() ? d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : new Decimal(0);
}

function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function extractReferenceNumber(narration: string, explicitRef?: string | null): string | null {
  const rawExplicit = String(explicitRef || "").trim();
  if (rawExplicit && rawExplicit !== "-" && rawExplicit !== "NA" && rawExplicit.length >= 4) {
    return rawExplicit.toUpperCase().slice(0, 100);
  }
  const text = String(narration || "");
  // Match common Indian UPI/IMPS/NEFT/RTGS/Razorpay refs
  const patterns = [
    /(?:UPI|IMPS|NEFT|RTGS|UTR|RRN|CHQ)[\/:\-\s]+([A-Z0-9]{8,30})/i,
    /\b(\d{12,22})\b/,
    /\b(pay_[A-Za-z0-9]{8,24})\b/,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m?.[1]) return m[1].toUpperCase().slice(0, 100);
  }
  return null;
}

function parseFlexibleDate(raw: string): Date {
  const s = String(raw || "").trim();
  if (!s) throw new BankReconError("Statement row is missing transaction date.", 400, "VALIDATION_ERROR");

  // ISO yyyy-mm-dd
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d;
  }

  // Indian dd/mm/yyyy or dd-mm-yyyy
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]) - 1;
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const d = new Date(Date.UTC(year, month, day, 12, 0, 0));
    if (!Number.isNaN(d.getTime())) return d;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  throw new BankReconError(`Invalid statement date '${s}'.`, 400, "VALIDATION_ERROR");
}

function cleanAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹,\s]/g, "").trim();
  if (!cleaned || cleaned === "-") return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? new Decimal(n).toDecimalPlaces(2).toNumber() : 0;
}

export function parseBankStatementCsv(csvText: string): ParsedStatementRow[] {
  const stripped = String(csvText || "").replace(/^\uFEFF/, "").trim();
  if (!stripped) {
    throw new BankReconError("Bank statement CSV is empty.", 400, "VALIDATION_ERROR");
  }
  const lines = stripped.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new BankReconError(
      "Bank statement CSV must include a header row and at least one transaction line.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const headers = parseCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const dateCol = findCol(["txndate", "transactiondate", "date", "valuedate"]);
  const valueDateCol = findCol(["valuedate", "settlementdate"]);
  const narrationCol = findCol(["narration", "description", "particulars", "remarks", "details"]);
  const refCol = findCol(["referencenumber", "refno", "chqrefno", "utr", "rrn", "reference", "transactionid"]);
  const creditCol = findCol(["credit", "deposit", "cramt", "creditamount"]);
  const debitCol = findCol(["debit", "withdrawal", "dramt", "debitamount"]);
  const amountCol = findCol(["amount", "txnamount"]);
  const typeCol = findCol(["type", "drcr", "direction"]);

  if (dateCol === -1 || (creditCol === -1 && debitCol === -1 && amountCol === -1)) {
    throw new BankReconError(
      "Unrecognized CSV headers. Required: Date, Narration/Description, and Credit/Debit or Amount.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const rows: ParsedStatementRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvRow(lines[i]);
    if (cols.every((c) => !c)) continue;

    const txnDate = parseFlexibleDate(cols[dateCol]);
    const valueDate =
      valueDateCol !== -1 && cols[valueDateCol] ? parseFlexibleDate(cols[valueDateCol]) : undefined;
    const narration = narrationCol !== -1 && cols[narrationCol] ? cols[narrationCol] : "Bank Statement Line";
    const explicitRef = refCol !== -1 ? cols[refCol] : null;
    const referenceNumber = extractReferenceNumber(narration, explicitRef);

    let direction: "CREDIT" | "DEBIT" = "CREDIT";
    let amount = 0;

    const cr = creditCol !== -1 ? cleanAmount(cols[creditCol]) : 0;
    const dr = debitCol !== -1 ? cleanAmount(cols[debitCol]) : 0;

    if (cr > 0) {
      direction = "CREDIT";
      amount = cr;
    } else if (dr > 0) {
      direction = "DEBIT";
      amount = dr;
    } else if (amountCol !== -1) {
      const rawAmt = cleanAmount(cols[amountCol]);
      const rawType = typeCol !== -1 ? String(cols[typeCol] || "").toUpperCase() : "";
      if (rawAmt < 0 || rawType.includes("DR") || rawType.includes("DEBIT")) {
        direction = "DEBIT";
        amount = Math.abs(rawAmt);
      } else {
        direction = "CREDIT";
        amount = Math.abs(rawAmt);
      }
    }

    if (amount <= 0) continue;

    rows.push({
      txnDate,
      valueDate,
      narration,
      referenceNumber,
      direction,
      amount,
    });
  }

  if (rows.length === 0) {
    throw new BankReconError("No valid positive statement transactions found in CSV.", 400, "VALIDATION_ERROR");
  }

  return rows;
}

export function computeStatementLineFingerprint(input: {
  accountCode: string;
  txnDate: Date;
  direction: string;
  amount: number;
  referenceNumber: string | null;
  narration: string;
}): string {
  const canonical = [
    input.accountCode.trim(),
    input.txnDate.toISOString().slice(0, 10),
    input.direction.toUpperCase(),
    new Decimal(input.amount).toFixed(2),
    (input.referenceNumber || "").toUpperCase(),
    input.narration.trim().toLowerCase().replace(/\s+/g, " "),
  ].join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

interface ReconCandidate {
  targetType: "INVOICE_PAYMENT" | "SERVICE_PAYMENT" | "SUPPLIER_PAYMENT";
  targetId: string;
  direction: "CREDIT" | "DEBIT";
  amount: number;
  date: Date;
  referenceNo: string | null;
  label: string;
}

export async function loadReconCandidatesInTx(tx: any, businessId: string): Promise<ReconCandidate[]> {
  const candidates: ReconCandidate[] = [];

  if (tx.payment?.findMany) {
    const invPayments = await tx.payment.findMany({
      where: {
        invoice: { businessId },
        method: { in: ["UPI", "CARD", "BANK_TRANSFER"] },
      },
      include: { invoice: { select: { invoiceNumber: true, customerName: true } } },
      orderBy: { paymentDate: "desc" },
      take: 300,
    });
    for (const p of invPayments) {
      candidates.push({
        targetType: "INVOICE_PAYMENT",
        targetId: p.id,
        direction: "CREDIT",
        amount: dec2(p.amount).toNumber(),
        date: new Date(p.paymentDate),
        referenceNo: p.referenceNo ? String(p.referenceNo).trim().toUpperCase() : null,
        label: `Invoice ${p.invoice?.invoiceNumber || p.invoiceId} (${p.method} · ${p.invoice?.customerName || ""})`,
      });
    }
  }

  if (tx.servicePayment?.findMany) {
    const svcPayments = await tx.servicePayment.findMany({
      where: {
        businessId,
        paymentMode: { not: "Cash" },
      },
      orderBy: { paidAt: "desc" },
      take: 200,
    });
    for (const sp of svcPayments) {
      candidates.push({
        targetType: "SERVICE_PAYMENT",
        targetId: sp.id,
        direction: sp.paymentType === "REFUND" ? "DEBIT" : "CREDIT",
        amount: dec2(sp.amount).toNumber(),
        date: new Date(sp.paidAt),
        referenceNo: sp.voucherNumber ? String(sp.voucherNumber).trim().toUpperCase() : null,
        label: `${sp.entityType} ${sp.paymentType} (${sp.voucherNumber || sp.id})`,
      });
    }
  }

  if (tx.supplierPayment?.findMany) {
    const supPayments = await tx.supplierPayment.findMany({
      where: { businessId },
      orderBy: { paymentDate: "desc" },
      take: 200,
    });
    for (const sp of supPayments) {
      candidates.push({
        targetType: "SUPPLIER_PAYMENT",
        targetId: sp.id,
        direction: "DEBIT",
        amount: dec2(sp.amount).toNumber(),
        date: new Date(sp.paymentDate),
        referenceNo: sp.referenceNo ? String(sp.referenceNo).trim().toUpperCase() : null,
        label: `Supplier Payment (${sp.paymentMode}${sp.referenceNo ? ` · ${sp.referenceNo}` : ""})`,
      });
    }
  }

  return candidates;
}

export async function importBankStatementCsvInTx(
  tx: any,
  input: {
    businessId: string;
    branchId?: string | null;
    accountCode?: string;
    csvText: string;
    importedById?: string | null;
  }
) {
  const accountCode = String(input.accountCode || "1020").slice(0, 20);
  const parsedRows = parseBankStatementCsv(input.csvText);
  const batchId = `stmt-${Date.now()}`;

  let insertedCount = 0;
  let skippedDuplicateCount = 0;
  const createdIds: string[] = [];

  for (const row of parsedRows) {
    const fingerprint = computeStatementLineFingerprint({
      accountCode,
      txnDate: row.txnDate,
      direction: row.direction,
      amount: row.amount,
      referenceNumber: row.referenceNumber,
      narration: row.narration,
    });

    const existing = await tx.bankStatementLine.findUnique({
      where: { businessId_fingerprint: { businessId: input.businessId, fingerprint } },
      select: { id: true },
    });
    if (existing) {
      skippedDuplicateCount++;
      continue;
    }

    const line = await tx.bankStatementLine.create({
      data: {
        businessId: input.businessId,
        branchId: input.branchId || null,
        accountCode,
        txnDate: row.txnDate,
        valueDate: row.valueDate || null,
        narration: row.narration,
        referenceNumber: row.referenceNumber,
        direction: row.direction,
        amount: new Prisma.Decimal(row.amount.toFixed(2)),
        matchedAmount: new Prisma.Decimal(0),
        fingerprint,
        status: "UNMATCHED",
        importBatchId: batchId,
        importedById: input.importedById || null,
      },
    });
    insertedCount++;
    createdIds.push(line.id);
  }

  const autoMatchSummary = await autoMatchStatementLinesInTx(tx, input.businessId, {
    onlyLineIds: createdIds.length > 0 ? createdIds : undefined,
    actorId: input.importedById || null,
  });

  return {
    batchId,
    totalRowsParsed: parsedRows.length,
    insertedCount,
    skippedDuplicateCount,
    autoMatchSummary,
  };
}

export async function autoMatchStatementLinesInTx(
  tx: any,
  businessId: string,
  options?: { onlyLineIds?: string[]; actorId?: string | null }
) {
  const lineWhere: any = {
    businessId,
    status: { in: ["UNMATCHED", "SUGGESTED", "AMBIGUOUS"] },
  };
  if (options?.onlyLineIds && options.onlyLineIds.length > 0) {
    lineWhere.id = { in: options.onlyLineIds };
  }

  const lines = await tx.bankStatementLine.findMany({
    where: lineWhere,
    orderBy: { txnDate: "asc" },
  });
  const candidates = await loadReconCandidatesInTx(tx, businessId);

  const existingMatches = await tx.bankReconciliationMatch.findMany({
    where: { businessId },
    select: { targetType: true, targetId: true, matchedAmount: true },
  });
  const usedTargetIds = new Set<string>(
    existingMatches.map((m: any) => `${m.targetType}:${m.targetId}`)
  );

  let matchedCount = 0;
  let suggestedCount = 0;
  let ambiguousCount = 0;

  for (const line of lines) {
    const lineAmt = dec2(line.amount);
    const lineDateMs = new Date(line.txnDate).getTime();
    const lineRef = line.referenceNumber ? String(line.referenceNumber).toUpperCase() : null;

    const dirCandidates = candidates.filter(
      (c) =>
        c.direction === line.direction &&
        !usedTargetIds.has(`${c.targetType}:${c.targetId}`)
    );

    // 1. Exact UTR/Ref + matching amount (within ₹1)
    if (lineRef) {
      const refMatches = dirCandidates.filter(
        (c) =>
          c.referenceNo &&
          (c.referenceNo === lineRef ||
            lineRef.includes(c.referenceNo) ||
            c.referenceNo.includes(lineRef)) &&
          Math.abs(c.amount - lineAmt.toNumber()) <= 1
      );

      if (refMatches.length === 1) {
        const chosen = refMatches[0];
        usedTargetIds.add(`${chosen.targetType}:${chosen.targetId}`);

        await tx.bankReconciliationMatch.create({
          data: {
            businessId,
            statementLineId: line.id,
            targetType: chosen.targetType,
            targetId: chosen.targetId,
            matchedAmount: new Prisma.Decimal(lineAmt.toFixed(2)),
            confidenceScore: 100,
            matchMethod: "AUTO_UTR",
            notes: `Auto-matched by reference ${lineRef}: ${chosen.label}`,
            matchedById: options?.actorId || null,
          },
        });
        await tx.bankStatementLine.update({
          where: { id: line.id },
          data: {
            matchedAmount: new Prisma.Decimal(lineAmt.toFixed(2)),
            status: "MATCHED",
          },
        });
        matchedCount++;
        continue;
      }
      if (refMatches.length > 1) {
        await tx.bankStatementLine.update({
          where: { id: line.id },
          data: { status: "AMBIGUOUS" },
        });
        ambiguousCount++;
        continue;
      }
    }

    // 2. Exact amount + date window (±3 days) without UTR -> SUGGESTED or AMBIGUOUS
    const dateAmountMatches = dirCandidates.filter((c) => {
      const dayDiff = Math.abs(c.date.getTime() - lineDateMs) / 86400000;
      return dayDiff <= 3 && Math.abs(c.amount - lineAmt.toNumber()) <= 1;
    });

    if (dateAmountMatches.length === 1) {
      await tx.bankStatementLine.update({
        where: { id: line.id },
        data: { status: "SUGGESTED" },
      });
      suggestedCount++;
    } else if (dateAmountMatches.length > 1) {
      await tx.bankStatementLine.update({
        where: { id: line.id },
        data: { status: "AMBIGUOUS" },
      });
      ambiguousCount++;
    }
  }

  return { matchedCount, suggestedCount, ambiguousCount };
}

export async function confirmReconciliationMatchInTx(
  tx: any,
  input: {
    businessId: string;
    statementLineId: string;
    targetType: "INVOICE_PAYMENT" | "SERVICE_PAYMENT" | "SUPPLIER_PAYMENT" | "JOURNAL_ENTRY";
    targetId: string;
    matchedAmount?: number;
    matchedById?: string | null;
    notes?: string;
  }
) {
  const line = await tx.bankStatementLine.findFirst({
    where: { id: input.statementLineId, businessId: input.businessId },
  });
  if (!line) {
    throw new BankReconError("Bank statement line not found.", 404, "NOT_FOUND");
  }

  // Verify target exists inside businessId
  let owned = false;
  if (input.targetType === "INVOICE_PAYMENT" && tx.payment?.findFirst) {
    owned = Boolean(
      await tx.payment.findFirst({
        where: { id: input.targetId, invoice: { businessId: input.businessId } },
        select: { id: true },
      })
    );
  } else if (input.targetType === "SERVICE_PAYMENT" && tx.servicePayment?.findFirst) {
    owned = Boolean(
      await tx.servicePayment.findFirst({
        where: { id: input.targetId, businessId: input.businessId },
        select: { id: true },
      })
    );
  } else if (input.targetType === "SUPPLIER_PAYMENT" && tx.supplierPayment?.findFirst) {
    owned = Boolean(
      await tx.supplierPayment.findFirst({
        where: { id: input.targetId, businessId: input.businessId },
        select: { id: true },
      })
    );
  } else if (input.targetType === "JOURNAL_ENTRY" && tx.journalEntry?.findFirst) {
    owned = Boolean(
      await tx.journalEntry.findFirst({
        where: { id: input.targetId, businessId: input.businessId },
        select: { id: true },
      })
    );
  }
  if (!owned) {
    throw new BankReconError(
      `Referenced ${input.targetType} was not found in this business.`,
      404,
      "NOT_FOUND"
    );
  }

  const lineTotal = dec2(line.amount);
  const alreadyMatched = dec2(line.matchedAmount);
  const remaining = lineTotal.minus(alreadyMatched).toDecimalPlaces(2);
  const applyAmt =
    input.matchedAmount !== undefined && input.matchedAmount !== null
      ? dec2(input.matchedAmount)
      : remaining;

  if (applyAmt.lte(0)) {
    throw new BankReconError("Matched amount must be positive.", 400, "VALIDATION_ERROR");
  }
  if (applyAmt.gt(remaining.plus("0.01"))) {
    throw new BankReconError(
      `Matched amount ₹${applyAmt.toFixed(2)} exceeds remaining unmatched line amount ₹${remaining.toFixed(2)}.`,
      409,
      "CONFLICT"
    );
  }

  const match = await tx.bankReconciliationMatch.create({
    data: {
      businessId: input.businessId,
      statementLineId: line.id,
      targetType: input.targetType,
      targetId: input.targetId,
      matchedAmount: new Prisma.Decimal(applyAmt.toFixed(2)),
      confidenceScore: 100,
      matchMethod: "MANUAL_CONFIRMED",
      notes: input.notes || "Manually matched by finance reviewer",
      matchedById: input.matchedById || null,
    },
  });

  const nextMatched = alreadyMatched.plus(applyAmt).toDecimalPlaces(2);
  const nextStatus = nextMatched.gte(lineTotal.minus("0.01")) ? "MATCHED" : "PARTIAL";

  const updatedLine = await tx.bankStatementLine.update({
    where: { id: line.id },
    data: {
      matchedAmount: new Prisma.Decimal(nextMatched.toFixed(2)),
      status: nextStatus,
    },
    include: { matches: true },
  });

  return { match, line: updatedLine };
}

export async function recordBankFeeOrDisputeInTx(
  tx: any,
  input: {
    businessId: string;
    statementLineId: string;
    action: "bank_fee_adjustment" | "mark_disputed";
    feeAmount?: number;
    actorId?: string | null;
    actorRole?: string | null;
    notes: string;
  }
) {
  const roleUpper = String(input.actorRole || "").toUpperCase();
  if (roleUpper && !["OWNER", "ADMIN", "MANAGER", "ACCOUNTANT"].includes(roleUpper)) {
    throw new BankReconError(
      `Forbidden: Role '${roleUpper}' is not authorized to adjust or dispute bank reconciliation lines.`,
      403,
      "FORBIDDEN"
    );
  }

  const line = await tx.bankStatementLine.findFirst({
    where: { id: input.statementLineId, businessId: input.businessId },
  });
  if (!line) {
    throw new BankReconError("Bank statement line not found.", 404, "NOT_FOUND");
  }

  if (input.action === "mark_disputed") {
    return tx.bankStatementLine.update({
      where: { id: line.id },
      data: { status: "DISPUTED" },
      include: { matches: true },
    });
  }

  const remaining = dec2(line.amount).minus(dec2(line.matchedAmount)).toDecimalPlaces(2);
  const feeDec =
    input.feeAmount !== undefined && input.feeAmount !== null
      ? dec2(input.feeAmount)
      : remaining;
  if (feeDec.lte(0) || feeDec.gt(remaining.plus("0.01"))) {
    throw new BankReconError(
      `Adjustment amount ₹${feeDec.toFixed(2)} must be between ₹0.01 and ₹${remaining.toFixed(2)}.`,
      400,
      "VALIDATION_ERROR"
    );
  }

  const voucherNumber = await allocateFySequenceNumber(tx, input.businessId, "BNK");
  const bankAcct = line.accountCode === "1030" ? "1030" : "1020";

  await postBalancedJournalEntry(tx, input.businessId, {
    voucherNumber,
    description: `Bank/MDR Charge Settlement (${line.referenceNumber || line.id}): ${input.notes}`,
    date: new Date(line.txnDate),
    branchId: line.branchId || null,
    transactionType: "BANK_FEE_ADJUSTMENT",
    idempotencyKey: `bnk-fee:${line.id}:${voucherNumber}`,
    createdById: input.actorId || undefined,
    lines: [
      { accountCode: "4040", debit: feeDec, credit: 0 },
      { accountCode: bankAcct, debit: 0, credit: feeDec },
    ],
  });

  await tx.bankReconciliationMatch.create({
    data: {
      businessId: input.businessId,
      statementLineId: line.id,
      targetType: "BANK_FEE_ADJUSTMENT",
      targetId: voucherNumber,
      matchedAmount: new Prisma.Decimal(feeDec.toFixed(2)),
      confidenceScore: 100,
      matchMethod: "MANUAL_CONFIRMED",
      notes: input.notes,
      matchedById: input.actorId || null,
      glVoucherNumber: voucherNumber,
    },
  });

  const nextMatched = dec2(line.matchedAmount).plus(feeDec).toDecimalPlaces(2);
  return tx.bankStatementLine.update({
    where: { id: line.id },
    data: {
      matchedAmount: new Prisma.Decimal(nextMatched.toFixed(2)),
      status: nextMatched.gte(dec2(line.amount).minus("0.01")) ? "MATCHED" : "PARTIAL",
    },
    include: { matches: true },
  });
}
