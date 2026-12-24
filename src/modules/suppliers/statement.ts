import Decimal from "decimal.js";
import type { SupplierStatementEntry, SupplierStatementSummary } from "./types";

function dec2(val: unknown): Decimal {
  return new Decimal(String(val ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

function dec3(val: unknown): Decimal {
  return new Decimal(String(val ?? 0)).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function isSafeClientDocumentUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/api/media/")) {
    return trimmed.length > "/api/media/".length && !trimmed.includes("..") && !trimmed.includes("\\");
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function buildSupplierStatement(
  supplier: {
    id: string;
    name: string;
    outstandingBalanceINR?: number;
    outstandingDue?: unknown;
    fineGoldBalanceGrams?: number;
    fineGoldBalance?: unknown;
    fineSilverBalanceGrams?: number;
    fineSilverBalance?: unknown;
  },
  purchases: Array<any>,
  payments: Array<any>
): SupplierStatementSummary {
  const rawEvents: Array<{
    sortAt: number;
    entry: Omit<SupplierStatementEntry, "runningBalanceINR">;
  }> = [];

  let totalInvoicedINR = new Decimal(0);
  let totalPaidAtPurchaseINR = new Decimal(0);
  let totalPaymentsPostedINR = new Decimal(0);
  let totalPaymentsReversedINR = new Decimal(0);

  for (const p of purchases) {
    if (p.supplierId !== supplier.id) continue;
    const grandTotal = dec2(p.grandTotal);
    const amountPaid = dec2(p.amountPaid);
    const balanceDue = dec2(p.balanceDue);
    totalInvoicedINR = totalInvoicedINR.plus(grandTotal);
    totalPaidAtPurchaseINR = totalPaidAtPurchaseINR.plus(amountPaid);

    const dateStr = p.invoiceDate
      ? new Date(p.invoiceDate).toISOString().split("T")[0]
      : new Date().toISOString().split("T")[0];
    const sortAt = new Date(p.createdAt || p.invoiceDate || Date.now()).getTime();

    rawEvents.push({
      sortAt,
      entry: {
        id: `pur-${p.id}`,
        date: dateStr,
        type: "PURCHASE",
        reference: p.invoiceNumber,
        description: `Purchase Bill ${p.invoiceNumber} (Total ₹${grandTotal.toFixed(2)}, Paid ₹${amountPaid.toFixed(2)})`,
        debitINR: 0,
        creditINR: Number(balanceDue.toFixed(2)),
        status: p.status,
        documentUrl: p.documentUrl ?? null,
      },
    });
  }

  for (const pay of payments) {
    if (pay.supplierId !== supplier.id) continue;
    const amt = dec2(pay.amount);
    const isReversed = String(pay.status || "POSTED").toUpperCase() === "REVERSED";
    const dateStr = pay.date
      ? new Date(pay.date).toISOString().split("T")[0]
      : new Date().toISOString().split("T")[0];
    const sortAt = new Date(pay.date || Date.now()).getTime();

    totalPaymentsPostedINR = totalPaymentsPostedINR.plus(amt);
    rawEvents.push({
      sortAt,
      entry: {
        id: `pay-${pay.id}`,
        date: dateStr,
        type: "PAYMENT",
        reference: pay.voucherNumber || pay.referenceNo || pay.id,
        description: `Payment via ${pay.method}${pay.referenceNo ? ` (${pay.referenceNo})` : ""}`,
        debitINR: Number(amt.toFixed(2)),
        creditINR: 0,
        status: pay.status || "POSTED",
      },
    });

    if (isReversed) {
      totalPaymentsReversedINR = totalPaymentsReversedINR.plus(amt);
      const revDateStr = pay.reversedAt
        ? new Date(pay.reversedAt).toISOString().split("T")[0]
        : dateStr;
      const revSortAt = new Date(pay.reversedAt || sortAt + 1).getTime();
      rawEvents.push({
        sortAt: revSortAt,
        entry: {
          id: `rev-${pay.id}`,
          date: revDateStr,
          type: "PAYMENT_REVERSAL",
          reference: `REV-${pay.voucherNumber || pay.id}`,
          description: `Reversal of payment ${pay.voucherNumber || pay.id}`,
          debitINR: 0,
          creditINR: Number(amt.toFixed(2)),
          status: "REVERSED",
        },
      });
    }
  }

  rawEvents.sort((a, b) => a.sortAt - b.sortAt);

  let running = new Decimal(0);
  const entries: SupplierStatementEntry[] = rawEvents.map((ev) => {
    running = running.plus(ev.entry.creditINR).minus(ev.entry.debitINR).toDecimalPlaces(2);
    return {
      ...ev.entry,
      runningBalanceINR: Number(running.toFixed(2)),
    };
  });

  const currentOutstanding =
    supplier.outstandingBalanceINR !== undefined
      ? Number(dec2(supplier.outstandingBalanceINR).toFixed(2))
      : Number(dec2(supplier.outstandingDue).toFixed(2));
  const fineGold =
    supplier.fineGoldBalanceGrams !== undefined
      ? Number(dec3(supplier.fineGoldBalanceGrams).toFixed(3))
      : Number(dec3(supplier.fineGoldBalance).toFixed(3));
  const fineSilver =
    supplier.fineSilverBalanceGrams !== undefined
      ? Number(dec3(supplier.fineSilverBalanceGrams).toFixed(3))
      : Number(dec3(supplier.fineSilverBalance).toFixed(3));

  return {
    supplierId: supplier.id,
    supplierName: supplier.name,
    currentOutstandingINR: currentOutstanding,
    fineGoldBalanceGrams: fineGold,
    fineSilverBalanceGrams: fineSilver,
    totalInvoicedINR: Number(totalInvoicedINR.toFixed(2)),
    totalPaidAtPurchaseINR: Number(totalPaidAtPurchaseINR.toFixed(2)),
    totalPaymentsPostedINR: Number(totalPaymentsPostedINR.toFixed(2)),
    totalPaymentsReversedINR: Number(totalPaymentsReversedINR.toFixed(2)),
    entries,
  };
}
