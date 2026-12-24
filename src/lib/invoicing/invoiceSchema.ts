import { z } from "zod";
import crypto from "node:crypto";

export const INVOICE_SCHEMA_VERSION = "1.0" as const;

const finiteNonNegative = (label: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? 0 : typeof v === "string" ? Number(v) : v),
    z
      .number({ message: `Validation Error: ${label} must be a valid number.` })
      .finite({ message: `Validation Error: ${label} must be finite.` })
      .min(0, { message: `Validation Error: ${label} cannot be negative.` })
  );

const finiteNumber = (label: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? 0 : typeof v === "string" ? Number(v) : v),
    z
      .number({ message: `Validation Error: ${label} must be a valid number.` })
      .finite({ message: `Validation Error: ${label} must be finite.` })
  );

const optionalFiniteNonNegative = (label: string) =>
  z
    .preprocess(
      (v) => (v === undefined || v === null || v === "" ? undefined : typeof v === "string" ? Number(v) : v),
      z
        .number({ message: `Validation Error: ${label} must be a valid number.` })
        .finite({ message: `Validation Error: ${label} must be finite.` })
        .min(0, { message: `Validation Error: ${label} cannot be negative.` })
        .optional()
    );

export const InvoiceItemInputSchema = z
  .object({
    stockItemId: z.string().trim().min(1).optional().nullable(),
    barcode: z.string().trim().min(1).optional().nullable(),
    description: z.string().trim().max(150).optional(),
    title: z.string().trim().max(150).optional(),
    name: z.string().trim().max(150).optional(),
    metal: z.string().trim().optional().default("GOLD"),
    purityKey: z.string().trim().max(15).optional(),
    purity: z.string().trim().max(15).optional(),
    grossWeight: finiteNonNegative("item grossWeight"),
    netWeight: optionalFiniteNonNegative("item netWeight"),
    stoneWeight: optionalFiniteNonNegative("item stoneWeight"),
    metalRate: optionalFiniteNonNegative("item metalRate"),
    effectiveRatePerGram: optionalFiniteNonNegative("item effectiveRatePerGram"),
    metalValue: optionalFiniteNonNegative("item metalValue"),
    makingType: z.string().trim().optional(),
    makingRate: optionalFiniteNonNegative("item makingRate"),
    makingCharges: optionalFiniteNonNegative("item makingCharges"),
    stoneValue: optionalFiniteNonNegative("item stoneValue"),
    discount: optionalFiniteNonNegative("item discount"),
    itemSubtotal: optionalFiniteNonNegative("item itemSubtotal"),
    totalBeforeTax: optionalFiniteNonNegative("item totalBeforeTax"),
    totalPrice: optionalFiniteNonNegative("item totalPrice"),
    soldPieces: optionalFiniteNonNegative("item soldPieces"),
    wastagePercent: optionalFiniteNonNegative("item wastagePercent"),
    wastageGrams: optionalFiniteNonNegative("item wastageGrams"),
    manualRateOverride: z.boolean().optional(),
    overrideReason: z.string().trim().max(250).optional(),
  })
  .passthrough();

export const InvoicePaymentInputSchema = z
  .object({
    method: z.string().trim().min(1, "Validation Error: Payment method is required."),
    amount: finiteNonNegative("payment amount"),
    referenceNo: z.string().trim().max(100).optional().nullable(),
    transactionRef: z.string().trim().max(100).optional().nullable(),
  })
  .passthrough();

export const OldGoldExchangeInputSchema = z
  .object({
    description: z.string().trim().min(1).max(150).optional(),
    metal: z.string().trim().optional().default("gold"),
    grossWeight: optionalFiniteNonNegative("oldGold grossWeight"),
    netWeight: finiteNonNegative("oldGold netWeight"),
    assessedPurityPercentage: optionalFiniteNonNegative("oldGold assessedPurityPercentage"),
    ratePerGram: optionalFiniteNonNegative("oldGold ratePerGram"),
    totalExchangeCredit: finiteNonNegative("oldGold totalExchangeCredit"),
    scrapLotId: z.string().trim().optional(),
  })
  .passthrough();

export const CreateInvoiceRequestSchema = z
  .object({
    schemaVersion: z.literal(INVOICE_SCHEMA_VERSION).optional().default(INVOICE_SCHEMA_VERSION),
    businessId: z.string().trim().min(1).optional(),
    branchId: z.string().trim().min(1).optional().nullable(),
    invoiceNumber: z.string().trim().max(50).optional(),
    type: z
      .enum(["RETAIL_GST", "WHOLESALE_GST", "CASH_MEMO", "ESTIMATE", "OLD_GOLD_PURCHASE"])
      .optional()
      .default("RETAIL_GST"),
    invoiceDate: z.union([z.string(), z.date()]).optional(),
    customerId: z.string().trim().min(1).optional().nullable(),
    customerName: z
      .string({ message: "Validation Error: customerName is required." })
      .trim()
      .min(1, "Validation Error: customerName is required.")
      .max(100),
    customerPhone: z.string().trim().max(25).optional().default(""),
    customerCity: z.string().trim().max(50).optional(),
    customerState: z.string().trim().max(50).optional(),
    customerGstin: z.string().trim().max(25).optional().nullable(),
    customerPan: z.string().trim().max(20).optional().nullable(),
    items: z
      .array(InvoiceItemInputSchema, { message: "Validation Error: items must be an array." })
      .min(1, "Validation Error: At least one invoice item is required."),
    payments: z.array(InvoicePaymentInputSchema).optional().default([]),
    oldGoldExchange: z.array(OldGoldExchangeInputSchema).optional().default([]),
    subtotal: optionalFiniteNonNegative("subtotal"),
    makingTotal: optionalFiniteNonNegative("makingTotal"),
    discountTotal: optionalFiniteNonNegative("discountTotal"),
    taxableAmount: optionalFiniteNonNegative("taxableAmount"),
    gstPercentage: optionalFiniteNonNegative("gstPercentage"),
    cgstAmount: optionalFiniteNonNegative("cgstAmount"),
    sgstAmount: optionalFiniteNonNegative("sgstAmount"),
    igstAmount: optionalFiniteNonNegative("igstAmount"),
    roundOff: finiteNumber("roundOff").optional(),
    grandTotal: optionalFiniteNonNegative("grandTotal"),
    oldGoldDeduction: optionalFiniteNonNegative("oldGoldDeduction"),
    bookingOrderId: z.string().trim().min(1).optional().nullable(),
    redeemBookingId: z.string().trim().min(1).optional().nullable(),
    bookingAdvanceApplied: optionalFiniteNonNegative("bookingAdvanceApplied"),
    netPayable: optionalFiniteNonNegative("netPayable"),
    totalPaid: optionalFiniteNonNegative("totalPaid"),
    balanceDue: optionalFiniteNonNegative("balanceDue"),
    allowAdvanceCredit: z.boolean().optional().default(false),
    manualRateOverride: z.boolean().optional().default(false),
    manualOverrideReason: z.string().trim().max(250).optional(),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
    createdById: z.string().trim().min(1).optional(),
  })
  .passthrough();

export type ValidatedInvoiceRequest = z.infer<typeof CreateInvoiceRequestSchema>;

/**
 * Computes a deterministic SHA-256 hash of the canonical financial/inventory intent
 * so idempotency replay checks reject payload tampering cleanly.
 */
export function computeCanonicalInvoiceRequestHash(payload: any): string {
  const canonical = {
    schemaVersion: payload?.schemaVersion || INVOICE_SCHEMA_VERSION,
    type: payload?.type || "RETAIL_GST",
    branchId: payload?.branchId || null,
    customerId: payload?.customerId || null,
    customerName: String(payload?.customerName || "").trim(),
    customerPhone: String(payload?.customerPhone || "").trim(),
    discountTotal: Number(payload?.discountTotal || 0),
    oldGoldDeduction: Number(payload?.oldGoldDeduction || 0),
    bookingOrderId: payload?.bookingOrderId || payload?.redeemBookingId || null,
    bookingAdvanceApplied: Number(payload?.bookingAdvanceApplied || 0),
    items: (Array.isArray(payload?.items) ? payload.items : []).map((it: any) => ({
      stockItemId: it?.stockItemId || null,
      barcode: it?.barcode || null,
      metal: String(it?.metal || "GOLD").toUpperCase(),
      purityKey: String(it?.purityKey || it?.purity || "22K"),
      grossWeight: Number(it?.grossWeight || 0),
      netWeight: Number(it?.netWeight ?? it?.grossWeight ?? 0),
      effectiveRatePerGram: Number(it?.effectiveRatePerGram ?? it?.metalRate ?? 0),
      makingCharges: Number(it?.makingCharges || 0),
      stoneValue: Number(it?.stoneValue || 0),
      discount: Number(it?.discount || 0),
      soldPieces: Math.max(1, Number(it?.soldPieces || 1)),
    })),
    payments: (Array.isArray(payload?.payments) ? payload.payments : []).map((p: any) => ({
      method: String(p?.method || "CASH").toUpperCase(),
      amount: Number(p?.amount || 0),
    })),
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
