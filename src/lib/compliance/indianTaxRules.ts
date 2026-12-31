import Decimal from "decimal.js";
import { getIstDayBoundsUtc } from "@/lib/datePolicy";

/**
 * Statutory Indian Jewellery Compliance Rules aligned with:
 * - Income-tax Act, 2025 (effective 1 April 2026):
 *   - Section 186 (penalty under Section 451): ₹2,00,000 cash receipt ceiling
 *     across single bill, split cash payments, or same-day linked receipts.
 *   - Section 36(4): ₹10,000 per-day cash disallowance threshold for expenses/buybacks.
 * - Income-tax Rules, 2026:
 *   - Rule 159 / Form 97: Mandatory PAN (or Form 97 declaration) for goods sales > ₹2,00,000.
 * - PMLA (Prevention of Money Laundering Act): ₹10,00,000 linked cash reporting alert.
 */
export const STATUTORY_LIMITS = {
  CASH_RECEIPT_CEILING_INR: 200000, // Section 186, Income-tax Act 2025
  PAN_RULE159_THRESHOLD_INR: 200000, // Rule 159 / Form 97
  CASH_EXPENSE_SECTION_36_4_INR: 10000, // Section 36(4)
  PMLA_CASH_ALERT_INR: 1000000, // ₹10 Lakh PMLA cash alert
} as const;

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function isValidPanFormat(pan?: string | null): boolean {
  if (!pan) return false;
  return PAN_REGEX.test(String(pan).trim().toUpperCase());
}

export function extractCashPaymentTotal(payments: Array<{ method?: string; amount?: number | string }>): number {
  let sum = new Decimal(0);
  for (const p of payments || []) {
    const method = String(p?.method || "").trim().toUpperCase();
    if (method === "CASH") {
      const amt = new Decimal(String(p?.amount ?? 0));
      if (amt.isFinite() && amt.gt(0)) {
        sum = sum.plus(amt);
      }
    }
  }
  return sum.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

export interface CashReceiptComplianceInput {
  cashOnThisInvoice: number;
  priorSameDayCashForCustomer?: number;
}

export function evaluateCashReceiptLimit(input: CashReceiptComplianceInput): {
  allowed: boolean;
  totalCombinedCash: number;
  pmlaAlert: boolean;
  reason?: string;
} {
  const currentCash = Math.max(0, Number(input.cashOnThisInvoice || 0));
  const priorCash = Math.max(0, Number(input.priorSameDayCashForCustomer || 0));
  const totalCombinedCash = new Decimal(currentCash)
    .plus(priorCash)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();

  if (totalCombinedCash >= STATUTORY_LIMITS.CASH_RECEIPT_CEILING_INR) {
    return {
      allowed: false,
      totalCombinedCash,
      pmlaAlert: totalCombinedCash >= STATUTORY_LIMITS.PMLA_CASH_ALERT_INR,
      reason: `Statutory Block (Section 186 / Penalty Sec 451, Income-tax Act 2025): Combined cash receipt ₹${totalCombinedCash.toLocaleString("en-IN")} reaches or exceeds the ₹2,00,000 limit. Collect balance via UPI, Card, NEFT, or RTGS.`,
    };
  }

  return {
    allowed: true,
    totalCombinedCash,
    pmlaAlert: totalCombinedCash >= STATUTORY_LIMITS.PMLA_CASH_ALERT_INR,
  };
}

export function evaluatePanOrForm97Requirement(input: {
  grandTotal: number;
  customerPan?: string | null;
  form97Submitted?: boolean;
  form97Reference?: string | null;
}): {
  required: boolean;
  satisfied: boolean;
  reason?: string;
} {
  const required = Number(input.grandTotal || 0) > STATUTORY_LIMITS.PAN_RULE159_THRESHOLD_INR;
  if (!required) {
    return { required: false, satisfied: true };
  }
  const hasPan = isValidPanFormat(input.customerPan);
  const hasForm97 = Boolean(
    input.form97Submitted || (input.form97Reference && String(input.form97Reference).trim().length >= 3)
  );
  if (hasPan || hasForm97) {
    return { required: true, satisfied: true };
  }
  return {
    required: true,
    satisfied: false,
    reason:
      "Statutory Requirement (Rule 159 / Form 97, Income-tax Rules 2026): Sales exceeding ₹2,00,000 require valid 10-character customer PAN or Form 97 declaration.",
  };
}

export function evaluateCashOutflowThreshold(input: {
  paymentMode?: string | null;
  amount: number;
}): {
  exceedsSection36_4: boolean;
  exceedsPmla: boolean;
  warningMessage?: string;
} {
  const isCash = String(input.paymentMode || "").trim().toUpperCase() === "CASH";
  const amt = Number(input.amount || 0);
  if (!isCash || !Number.isFinite(amt)) {
    return { exceedsSection36_4: false, exceedsPmla: false };
  }
  const exceedsSection36_4 = amt > STATUTORY_LIMITS.CASH_EXPENSE_SECTION_36_4_INR;
  const exceedsPmla = amt >= STATUTORY_LIMITS.PMLA_CASH_ALERT_INR;

  if (!exceedsSection36_4) {
    return { exceedsSection36_4: false, exceedsPmla: false };
  }
  return {
    exceedsSection36_4: true,
    exceedsPmla,
    warningMessage: `Section 36(4) Notice (Income-tax Act 2025): Cash expense/buyback of ₹${amt.toLocaleString("en-IN")} exceeds ₹10,000 per-day disallowance threshold.${exceedsPmla ? " PMLA ₹10L linked-cash flag active." : ""}`,
  };
}

export async function sumCustomerSameDayCashInTx(
  tx: any,
  params: {
    businessId: string;
    customerId?: string;
    customerPhone?: string;
    invoiceDate: Date;
  }
): Promise<number> {
  if (typeof tx?.invoice?.findMany !== "function") return 0;
  if (!params.customerId && (!params.customerPhone || params.customerPhone.length < 5)) {
    return 0;
  }
  const { startUtc, endUtc } = getIstDayBoundsUtc(
    params.invoiceDate.toISOString().slice(0, 10)
  );
  const orFilters: any[] = [];
  if (params.customerId) orFilters.push({ customerId: params.customerId });
  if (params.customerPhone && params.customerPhone.length >= 5) {
    orFilters.push({ customerPhone: params.customerPhone });
  }
  const priorInvoices = await tx.invoice.findMany({
    where: {
      businessId: params.businessId,
      status: { not: "CANCELLED" },
      invoiceDate: { gte: startUtc, lt: endUtc },
      OR: orFilters,
    },
    include: { payments: true },
  });
  let total = new Decimal(0);
  for (const inv of priorInvoices || []) {
    for (const p of inv.payments || []) {
      if (String(p.method || "").toUpperCase() === "CASH") {
        total = total.plus(new Decimal(String(p.amount ?? 0)));
      }
    }
  }
  return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}
