export type JobCardStatus =
  | "created"
  | "in_production"
  | "hallmarking"
  | "completed"
  | "delivered"
  | "cancelled";

export interface JobCard {
  id: string;
  jobCardNumber: string; // e.g. "JC-2026-001"
  karigarId: string;
  karigarName: string;
  customerName?: string;
  customerPhone?: string;
  category: string; // "Bangles" | "Necklace" | "Ring" | "Chains" | "Earrings" | "Kundan Meena"
  title: string;
  description: string;
  metal: "gold" | "silver";
  targetGrossWeight: number; // in grams
  targetNetWeight: number; // in grams
  purity: string; // "22K (916)" | "18K (750)" | "24K (999)"
  issuedFineWeightGrams: number;
  returnedFineWeightGrams?: number;
  expectedDeliveryDate: string; // YYYY-MM-DD
  status: JobCardStatus;
  labourRate: number; // ₹ per gram or fixed ₹
  labourType: "per_gram" | "fixed";
  allowedWastagePercent: number; // e.g. 1.2%
  huid?: string; // Bureau of Indian Standards 6-digit alphanumeric
  notes?: string;
  createdAt: string;
  completedAt?: string;
}

export interface CreateJobCardInput {
  karigarId: string;
  karigarName: string;
  customerName?: string;
  customerPhone?: string;
  category: string;
  title: string;
  description: string;
  metal: "gold" | "silver";
  targetGrossWeight: number;
  targetNetWeight: number;
  purity: string;
  issuedFineWeightGrams: number;
  expectedDeliveryDate: string;
  labourRate: number;
  labourType: "per_gram" | "fixed";
  allowedWastagePercent: number;
  sourceStockItemId?: string;
  recordInitialIssue?: boolean;
  notes?: string;
  idempotencyKey?: string;
}

export interface Karigar {
  id: string;
  name: string;
  phone: string;
  workshopCity: string;
  specialty: string; // e.g. "Plain Gold Bangles", "Kundan Meena", "Casting & Chains", "Diamond Setting"
  pureGoldBalanceGrams: number; // positive = karigar owes gold to shop
  pureSilverBalanceGrams: number;
  labourBalanceDue: number; // ₹ shop owes to karigar for labour (negative = cash advance)
  status: "active" | "inactive";
  notes?: string;
}

export type KarigarTransactionType =
  | "issue_metal"
  | "receive_ornament"
  | "labour_payment"
  | "return_scrap"
  | "wastage_adjustment";

export interface KarigarTransaction {
  id: string;
  karigarId: string;
  karigarName: string;
  date: string;
  type: KarigarTransactionType;
  metal: "gold" | "silver";
  ornamentName?: string;
  jobCardId?: string;
  grossWeight?: number;
  netWeight?: number;
  fineWeightDelta: number; // positive = metal issued to karigar, negative = fine metal settled/returned
  wastageGrams?: number;
  wastageApprovedById?: string;
  huid?: string;
  purity?: string;
  labourAmount?: number;
  paymentAmount?: number;
  paymentMode?: string;
  voucherNumber?: string;
  notes?: string;
}

export interface IssueMetalInput {
  karigarId: string;
  metal: "gold" | "silver";
  grossWeight: number;
  purity: string;
  fineness?: number | string;
  fineWeight: number;
  ornamentOrderName: string;
  sourceStockItemId?: string;
  jobCardId?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface ReceiveOrnamentInput {
  karigarId: string;
  metal: "gold" | "silver";
  ornamentName: string;
  grossWeight: number;
  stoneWeight?: number;
  otherDeductions?: number;
  netWeight: number;
  purity: string;
  fineness?: number | string;
  fineWeightDeducted: number;
  fineReturned?: number;
  wastageGrams?: number;
  wastageApprovedById?: string;
  makingValue?: number;
  labourCharges: number;
  trayLocation?: string;
  jobCardId?: string;
  huid?: string;
  barcode?: string;
  sku?: string;
  category?: string;
  inwardToStock?: boolean;
  isFinalBatch?: boolean;
  notes?: string;
  idempotencyKey?: string;
}

export interface ReturnScrapInput {
  karigarId: string;
  metal: "gold" | "silver";
  grossWeight: number;
  netWeight?: number;
  purity: string;
  fineness?: number | string;
  fineWeight?: number;
  jobCardId?: string;
  targetStockItemId?: string;
  ornamentName?: string;
  markCompleted?: boolean;
  notes?: string;
  idempotencyKey?: string;
}

export interface WastageAdjustmentInput {
  karigarId: string;
  metal: "gold" | "silver";
  wastageGrams: number;
  jobCardId?: string;
  wastageApprovedById?: string;
  ornamentName?: string;
  markCompleted?: boolean;
  notes?: string;
  idempotencyKey?: string;
}

export interface PayLabourInput {
  karigarId: string;
  amount: number;
  paymentMethod: "Cash" | "UPI" | "Bank";
  paymentMode?: string;
  paymentType?: "LABOUR_SETTLEMENT" | "CASH_ADVANCE";
  notes?: string;
  idempotencyKey?: string;
}

export interface MetalCustodyReconciliation {
  metal: "gold" | "silver";
  issuedFineGrams: number;
  finishedOrnamentFineGrams: number;
  scrapReturnedFineGrams: number;
  approvedWastageGrams: number;
  totalSettledFineGrams: number;
  computedRemainingCustodyGrams: number;
  ledgerBalanceGrams: number;
  unreconciledVarianceGrams: number;
}

export interface JobCardOverdueInfo {
  isOverdue: boolean;
  daysOverdue: number;
  daysRemaining: number;
  severity: "on_track" | "due_soon" | "overdue" | "critical";
}

export interface JobCardReconciliationSummary {
  jobCardId: string;
  jobCardNumber: string;
  title: string;
  karigarId: string;
  karigarName: string;
  metal: "gold" | "silver";
  status: JobCardStatus;
  issuedFineGrams: number;
  finishedOrnamentFineGrams: number;
  scrapReturnedFineGrams: number;
  approvedWastageGrams: number;
  returnedFineGrams: number;
  remainingCustodyGrams: number;
  allowedWastagePercent: number;
  allowedWastageGrams: number;
  wastagePercentUsed: number;
  batchCount: number;
  expectedDeliveryDate: string;
  overdue: JobCardOverdueInfo;
}

export interface KarigarReconciliationStatement {
  karigarId: string;
  karigarName: string;
  gold: MetalCustodyReconciliation;
  silver: MetalCustodyReconciliation;
  totalLabourAccruedINR: number;
  totalLabourSettledINR: number;
  totalCashAdvanceINR: number;
  labourBalanceDueINR: number;
  activeJobCardsCount: number;
  overdueJobCardsCount: number;
  jobCards: JobCardReconciliationSummary[];
}

/**
 * Purity touch ratios based on standard Indian Sarafa conventions
 */
export const STANDARD_PURITY_TOUCH: Record<string, number> = {
  "24K": 0.999,
  "22K": 0.9167,
  "18K": 0.75,
  "14K": 0.585,
  "999 Fine Silver": 0.999,
  "925 Sterling Silver": 0.925,
};

/**
 * Generates formatted WhatsApp text statement for Karigar Ledger (कारीगर पर्चा / हिसाब)
 */
export function generateKarigarWhatsAppText(
  karigar: Karigar,
  shopName: string,
  recentTxns: KarigarTransaction[] = []
): string {
  const dateStr = new Date().toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const lines = [
    `⚖️ *${shopName.toUpperCase()} — KARIGAR HISAB PARCHA (कारीगर हिसाब पर्चा)*`,
    `📅 Date: ${dateStr}`,
    `👤 Artisan / Karigar: *${karigar.name}*`,
    `📍 Workshop: ${karigar.workshopCity} | 📞 ${karigar.phone}`,
    `----------------------------------------`,
    `🪙 *CURRENT BULLION BALANCES IN HAND (धातु बाकी):*`,
    `• Fine Gold Balance: *${karigar.pureGoldBalanceGrams.toFixed(3)} g* ${karigar.pureGoldBalanceGrams > 0 ? "(उधार / With Karigar)" : "(Nil)"}`,
    `• Fine Silver Balance: *${karigar.pureSilverBalanceGrams.toFixed(3)} g*`,
    ``,
    `💵 *LABOUR CHARGES SUMMARY (मजदूरी हिसाब):*`,
    `• Total Making Charges Due: *₹${karigar.labourBalanceDue.toLocaleString("en-IN")}*`,
    `----------------------------------------`,
  ];

  if (recentTxns.length > 0) {
    lines.push(`📋 *RECENT ENTRIES (हालिया लेन-देन):*`);
    recentTxns.slice(0, 5).forEach((t) => {
      const typeLabel =
        t.type === "issue_metal"
          ? "Metal Issued (+)"
          : t.type === "receive_ornament"
          ? "Ornament Received (-)"
          : t.type === "return_scrap"
          ? "Scrap Returned (-)"
          : t.type === "wastage_adjustment"
          ? "Wastage Approved (-)"
          : "Labour Paid (₹)";
      lines.push(
        `• ${new Date(t.date).toLocaleDateString("en-IN")}: ${t.ornamentName || "Bullion"} | ${typeLabel} ${
          t.fineWeightDelta !== 0
            ? `${t.fineWeightDelta > 0 ? "+" : ""}${t.fineWeightDelta.toFixed(3)}g`
            : `₹${(t.paymentAmount || t.labourAmount || 0).toLocaleString("en-IN")}`
        }`
      );
    });
    lines.push(`----------------------------------------`);
  }

  lines.push(`_Please cross-verify this ledger with your workshop bahi/record. Thank you!_`);
  return lines.join("\n");
}
