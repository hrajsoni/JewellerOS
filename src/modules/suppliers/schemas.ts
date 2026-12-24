import { z } from "zod";
import Decimal from "decimal.js";
import net from "node:net";

export class PurchaseValidationError extends Error {
  constructor(message: string) {
    super(message.startsWith("VALIDATION_ERROR:") ? message : `VALIDATION_ERROR: ${message}`);
    this.name = "PurchaseValidationError";
  }
}

const PURITY_FACTORS: Record<string, number> = {
  "24K": 1,
  "999": 0.999,
  "995": 0.995,
  "23K": 23 / 24,
  "22K": 22 / 24,
  "916": 0.916,
  "18K": 0.75,
  "750": 0.75,
  "14K": 14 / 24,
  "585": 0.585,
  "925": 0.925,
  "800": 0.8,
};

export function resolvePurityFactor(purity: string): number {
  const key = String(purity || "24K").trim().toUpperCase();
  if (PURITY_FACTORS[key] !== undefined) return PURITY_FACTORS[key];
  const numeric = Number(key.replace(/[^0-9.]/g, ""));
  if (Number.isFinite(numeric) && numeric > 0 && numeric <= 100) {
    return numeric > 1 ? numeric / 100 : numeric;
  }
  return 1;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;
  if (host === "::" || host === "::1") return true;
  if (host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("ff")) {
    return true;
  }
  const v4Mapped = host.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4Mapped) {
    return isPrivateOrReservedIpv4(v4Mapped[1]);
  }
  return true; // Reject raw IPv6 literals for external document attachments by default
}

/**
 * Validates supplier invoice / assay document URLs.
 * Allows only:
 * - empty / null / undefined -> null
 * - relative `/api/media/...` storage proxy keys (without traversal)
 * - public `https://` URLs (rejects `javascript:`, `data:`, `http:`, credentials, localhost, and private/metadata IPs)
 */
export function validateSafeDocumentUrl(rawUrl: unknown): string | null {
  if (rawUrl === undefined || rawUrl === null) return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return null;
  if (trimmed.length > 2048) {
    throw new PurchaseValidationError("documentUrl exceeds maximum length of 2048 characters.");
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new PurchaseValidationError("documentUrl contains invalid control characters.");
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("file:") ||
    lower.startsWith("blob:")
  ) {
    throw new PurchaseValidationError("documentUrl scheme is forbidden.");
  }

  if (trimmed.startsWith("/")) {
    if (
      !trimmed.startsWith("/api/media/") ||
      trimmed === "/api/media/" ||
      trimmed.startsWith("//") ||
      trimmed.includes("\\") ||
      trimmed.includes("..") ||
      lower.includes("%2e") ||
      lower.includes("@") ||
      /\s/.test(trimmed)
    ) {
      throw new PurchaseValidationError(
        "Relative documentUrl must be a safe '/api/media/<key>' path without traversal."
      );
    }
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new PurchaseValidationError(
      "documentUrl must be a valid https:// URL or relative /api/media/ key."
    );
  }

  if (parsed.protocol !== "https:") {
    throw new PurchaseValidationError("documentUrl must use https:// or a relative /api/media/ key.");
  }
  if (parsed.username || parsed.password) {
    throw new PurchaseValidationError("documentUrl must not embed user credentials.");
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new PurchaseValidationError("documentUrl hostname is missing.");
  }

  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".arpa") ||
    hostname === "metadata" ||
    hostname === "metadata.google.internal"
  ) {
    throw new PurchaseValidationError("documentUrl cannot target localhost or internal hostnames.");
  }

  // Reject single-label hostnames and integer/hex/octal obfuscated IP literals
  if (!hostname.includes(".") && net.isIP(hostname) === 0) {
    throw new PurchaseValidationError("documentUrl must use a public fully-qualified domain name.");
  }
  if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    throw new PurchaseValidationError("documentUrl cannot use obfuscated numeric IP addresses.");
  }
  if (net.isIPv4(hostname) && isPrivateOrReservedIpv4(hostname)) {
    throw new PurchaseValidationError("documentUrl cannot target private, loopback, or metadata IPv4 ranges.");
  }
  // Detect dotted octal/hex IPv4 tricks like 0177.0.0.1 or 0x7f.0.0.1
  if (/^[0-9a-fx]+\.[0-9a-fx]+\.[0-9a-fx]+\.[0-9a-fx]+$/i.test(hostname)) {
    const octets = hostname.split(".");
    const parsedOctets = octets.map((o) => Number(o));
    if (parsedOctets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      throw new PurchaseValidationError("documentUrl contains a malformed IP address.");
    }
    if (isPrivateOrReservedIpv4(parsedOctets.join("."))) {
      throw new PurchaseValidationError("documentUrl cannot target private, loopback, or metadata IP ranges.");
    }
  }
  if ((net.isIPv6(hostname) || hostname.includes(":")) && isPrivateOrReservedIpv6(hostname)) {
    throw new PurchaseValidationError("documentUrl cannot target private, loopback, or link-local IPv6 ranges.");
  }

  return parsed.toString();
}

const finiteNonNegative = (label: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? 0 : typeof v === "string" ? Number(v) : v),
    z
      .number({ message: `VALIDATION_ERROR: ${label} must be a valid number.` })
      .finite({ message: `VALIDATION_ERROR: ${label} must be finite.` })
      .min(0, { message: `VALIDATION_ERROR: ${label} cannot be negative.` })
  );

const optionalFiniteNonNegative = (label: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === "" ? undefined : typeof v === "string" ? Number(v) : v),
    z
      .number({ message: `VALIDATION_ERROR: ${label} must be a valid number.` })
      .finite({ message: `VALIDATION_ERROR: ${label} must be finite.` })
      .min(0, { message: `VALIDATION_ERROR: ${label} cannot be negative.` })
      .optional()
  );

export const PurchaseItemInputSchema = z
  .object({
    description: z.string().trim().max(150).optional(),
    title: z.string().trim().max(150).optional(),
    name: z.string().trim().max(150).optional(),
    category: z.string().trim().max(50).optional().default("Bullion"),
    metal: z.string().trim().optional().default("GOLD"),
    purity: z.string().trim().max(15).optional().default("24K"),
    grossWeight: finiteNonNegative("item grossWeight"),
    stoneWeight: optionalFiniteNonNegative("item stoneWeight"),
    otherDeductions: optionalFiniteNonNegative("item otherDeductions"),
    netWeight: optionalFiniteNonNegative("item netWeight"),
    fineWeight: optionalFiniteNonNegative("item fineWeight"),
    metalRate: optionalFiniteNonNegative("item metalRate"),
    makingRate: optionalFiniteNonNegative("item makingRate"),
    makingCharges: optionalFiniteNonNegative("item makingCharges"),
    stoneValue: optionalFiniteNonNegative("item stoneValue"),
    subtotal: optionalFiniteNonNegative("item subtotal"),
    totalPrice: optionalFiniteNonNegative("item totalPrice"),
    trayLocation: z.string().trim().max(50).optional().default("Safe Vault #1"),
    stockMode: z.enum(["single", "bulk_weight"]).optional(),
    isSerialized: z.boolean().optional(),
    quantity: z.preprocess(
      (v) => (v === undefined || v === null || v === "" ? undefined : Number(v)),
      z.number().int().min(1, "VALIDATION_ERROR: item quantity must be at least 1.").max(500).optional()
    ),
    pieceCount: z.preprocess(
      (v) => (v === undefined || v === null || v === "" ? undefined : Number(v)),
      z.number().int().min(0, "VALIDATION_ERROR: pieceCount cannot be negative.").optional()
    ),
    isUncountedBulk: z.boolean().optional(),
    barcode: z.string().trim().max(50).optional(),
    sku: z.string().trim().max(50).optional(),
    huid: z.string().trim().max(20).optional(),
  })
  .passthrough();

export const PurchaseSplitPaymentSchema = z.object({
  method: z.string().trim().min(1, "VALIDATION_ERROR: Payment split method is required.").max(30),
  amount: finiteNonNegative("payment split amount"),
  referenceNo: z.string().trim().max(100).optional().nullable(),
});

export const CreatePurchaseInvoiceSchema = z
  .object({
    businessId: z.string().trim().min(1).optional(),
    supplierId: z
      .string({ message: "VALIDATION_ERROR: supplierId is required." })
      .trim()
      .min(1, "VALIDATION_ERROR: supplierId is required."),
    invoiceNumber: z
      .string({ message: "VALIDATION_ERROR: invoiceNumber is required." })
      .trim()
      .min(1, "VALIDATION_ERROR: invoiceNumber is required.")
      .max(50, "VALIDATION_ERROR: invoiceNumber cannot exceed 50 characters."),
    supplierName: z.string().trim().max(100).optional(),
    invoiceDate: z.union([z.string(), z.date()]).optional(),
    itemsSubtotal: optionalFiniteNonNegative("itemsSubtotal"),
    totalMaking: optionalFiniteNonNegative("totalMaking"),
    totalGst: optionalFiniteNonNegative("totalGst"),
    grandTotal: finiteNonNegative("grandTotal"),
    amountPaid: optionalFiniteNonNegative("amountPaid"),
    balanceDue: optionalFiniteNonNegative("balanceDue"),
    paymentMethod: z.string().trim().max(30).optional().default("Cash"),
    payments: z.array(PurchaseSplitPaymentSchema).optional(),
    paymentRef: z.string().trim().max(100).optional().nullable(),
    inputTaxEligible: z.boolean().optional().default(true),
    itcAccountCode: z.enum(["2040", "1080"]).optional(),
    documentUrl: z.string().optional().nullable(),
    fineMetalCreditedGrams: optionalFiniteNonNegative("fineMetalCreditedGrams"),
    fineMetalType: z.string().trim().optional(),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
    notes: z.string().trim().max(500).optional(),
    items: z
      .array(PurchaseItemInputSchema, { message: "VALIDATION_ERROR: items must be an array." })
      .min(1, "VALIDATION_ERROR: At least one purchase item is required."),
  })
  .passthrough();

export interface NormalizedPurchaseUnit {
  barcode?: string;
  sku?: string;
  grossWeight: Decimal;
  stoneWeight: Decimal;
  otherDeductions: Decimal;
  netWeight: Decimal;
  fineWeight: Decimal;
  acquisitionCost: Decimal;
}

export interface NormalizedPurchaseItem {
  description: string;
  category: string;
  metal: "GOLD" | "SILVER";
  purity: string;
  grossWeight: Decimal;
  stoneWeight: Decimal;
  otherDeductions: Decimal;
  netWeight: Decimal;
  fineWeight: Decimal;
  metalRate: Decimal;
  makingRate: Decimal;
  subtotal: Decimal;
  allocatedAcquisitionCost: Decimal;
  trayLocation: string;
  stockMode: "single" | "bulk_weight";
  quantity: number;
  pieceCount?: number;
  isUncountedBulk: boolean;
  barcode?: string;
  sku?: string;
  huid?: string;
  units: NormalizedPurchaseUnit[];
}

export interface NormalizedPurchasePayload {
  supplierId: string;
  invoiceNumber: string;
  supplierName?: string;
  invoiceDate: Date;
  itemsSubtotal: Decimal;
  totalMaking: Decimal;
  totalGst: Decimal;
  grandTotal: Decimal;
  amountPaid: Decimal;
  balanceDue: Decimal;
  paymentMethod: string;
  immediatePayments: Array<{ method: string; accountCode: "1010" | "1020" | "1030"; amount: Decimal; referenceNo?: string }>;
  inputTaxEligible: boolean;
  itcAccountCode?: "2040" | "1080";
  inventoryDebitTotal: Decimal;
  gstItcDebitTotal: Decimal;
  documentUrl: string | null;
  fineMetalCreditedGrams: Decimal;
  fineMetalType: "GOLD" | "SILVER";
  idempotencyKey?: string;
  items: NormalizedPurchaseItem[];
}

function dec2(v: number | string | Decimal | undefined | null): Decimal {
  return new Decimal(String(v ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

function dec3(v: number | string | Decimal | undefined | null): Decimal {
  return new Decimal(String(v ?? 0)).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

function isCreditMethod(method: string): boolean {
  const m = method.trim().toLowerCase();
  return m === "credit" || m.includes("udhar") || m.includes("payable");
}

function resolveSettlementChannelCode(method: string): "1010" | "1020" | "1030" {
  const lower = method.trim().toLowerCase();
  if (lower.includes("upi") || lower.includes("qr") || lower.includes("gpay") || lower.includes("phonepe")) {
    return "1030";
  }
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

function splitDecimalAcrossCount(total: Decimal, count: number, decimals: number): Decimal[] {
  if (count <= 1) return [total.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)];
  const base = total.div(count).toDecimalPlaces(decimals, Decimal.ROUND_DOWN);
  const parts: Decimal[] = [];
  let running = new Decimal(0);
  for (let i = 0; i < count - 1; i++) {
    parts.push(base);
    running = running.plus(base);
  }
  parts.push(total.minus(running).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP));
  return parts;
}

/**
 * Proportionally allocates `totalInventoryCost` across purchase line items using `Decimal.js`,
 * putting any fractional rounding delta onto the final item so sum(allocated) === totalInventoryCost.
 */
export function allocateAcquisitionCosts(
  bases: Decimal[],
  totalInventoryCost: Decimal
): Decimal[] {
  if (bases.length === 0) return [];
  const target = totalInventoryCost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (bases.length === 1) return [target];

  const sumBases = bases.reduce((acc, b) => acc.plus(b), new Decimal(0));
  const weights = sumBases.gt(0) ? bases : bases.map(() => new Decimal(1));
  const weightSum = weights.reduce((acc, w) => acc.plus(w), new Decimal(0));

  const allocated: Decimal[] = [];
  let running = new Decimal(0);
  for (let i = 0; i < weights.length - 1; i++) {
    const share = target.times(weights[i]).div(weightSum).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    allocated.push(share);
    running = running.plus(share);
  }
  const remainder = target.minus(running).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  allocated.push(remainder);
  return allocated;
}

export function validateAndNormalizePurchasePayload(raw: unknown): NormalizedPurchasePayload {
  const parsed = CreatePurchaseInvoiceSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PurchaseValidationError(issue?.message || "Invalid purchase invoice payload.");
  }

  const data = parsed.data;
  const documentUrl = validateSafeDocumentUrl(data.documentUrl);

  const invoiceDate = data.invoiceDate ? new Date(data.invoiceDate) : new Date();
  if (Number.isNaN(invoiceDate.getTime())) {
    throw new PurchaseValidationError("Invalid invoiceDate supplied.");
  }

  const makingDec = dec2(data.totalMaking ?? 0);
  const gstDec = dec2(data.totalGst ?? 0);
  const totalDec = dec2(data.grandTotal);
  if (totalDec.lte(0)) {
    throw new PurchaseValidationError("grandTotal must be positive.");
  }

  // Normalize line items and weight math first
  const interimItems = data.items.map((it, idx) => {
    const desc = (it.description || it.title || it.name || "").trim();
    if (!desc) {
      throw new PurchaseValidationError(`Item #${idx + 1} description is required.`);
    }
    const gross = dec3(it.grossWeight);
    if (gross.lte(0)) {
      throw new PurchaseValidationError(`Item #${idx + 1} grossWeight must be greater than 0.`);
    }
    const stone = dec3(it.stoneWeight ?? 0);
    const otherDed = dec3(it.otherDeductions ?? 0);
    const totalDeductions = stone.plus(otherDed).toDecimalPlaces(3);
    if (totalDeductions.gt(gross)) {
      throw new PurchaseValidationError(
        `Item #${idx + 1} stoneWeight + otherDeductions (${totalDeductions.toFixed(3)}g) cannot exceed grossWeight (${gross.toFixed(3)}g).`
      );
    }

    const expectedNet = gross.minus(totalDeductions).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    const net = it.netWeight !== undefined ? dec3(it.netWeight) : expectedNet;
    if (net.minus(expectedNet).abs().gt("0.005")) {
      throw new PurchaseValidationError(
        `Item #${idx + 1} netWeight (${net.toFixed(3)}g) must equal grossWeight - deductions (${expectedNet.toFixed(3)}g).`
      );
    }

    const purity = (it.purity || "24K").trim();
    const purityFactor = resolvePurityFactor(purity);
    const computedFine = net.times(purityFactor).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    const fine = it.fineWeight !== undefined ? dec3(it.fineWeight) : computedFine;
    if (fine.gt(net.plus("0.005"))) {
      throw new PurchaseValidationError(
        `Item #${idx + 1} fineWeight (${fine.toFixed(3)}g) cannot exceed netWeight (${net.toFixed(3)}g).`
      );
    }

    const subtotal = dec2(it.subtotal ?? it.totalPrice ?? 0);
    const stockMode: "single" | "bulk_weight" =
      it.stockMode === "bulk_weight" || it.isSerialized === false ? "bulk_weight" : "single";
    const quantity = stockMode === "bulk_weight" ? 1 : it.quantity ?? 1;

    return {
      description: desc,
      category: (it.category || "Bullion").trim(),
      metal: (String(it.metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD") as "GOLD" | "SILVER",
      purity,
      grossWeight: gross,
      stoneWeight: stone,
      otherDeductions: otherDed,
      netWeight: net,
      fineWeight: fine,
      metalRate: dec2(it.metalRate ?? 0),
      makingRate: dec2(it.makingRate ?? 0),
      subtotal,
      trayLocation: (it.trayLocation || "Safe Vault #1").trim(),
      stockMode,
      quantity,
      pieceCount: it.pieceCount,
      isUncountedBulk: Boolean(it.isUncountedBulk),
      barcode: it.barcode?.trim() || undefined,
      sku: it.sku?.trim() || undefined,
      huid: it.huid?.trim() || undefined,
    };
  });

  const sumItemSubtotals = interimItems.reduce((s, it) => s.plus(it.subtotal), new Decimal(0)).toDecimalPlaces(2);
  const subtotalDec =
    data.itemsSubtotal !== undefined ? dec2(data.itemsSubtotal) : sumItemSubtotals;

  if (sumItemSubtotals.gt(0) && subtotalDec.gt(0) && sumItemSubtotals.minus(subtotalDec).abs().gt(2)) {
    throw new PurchaseValidationError(
      `itemsSubtotal mismatch: sum of line item subtotals = ₹${sumItemSubtotals.toFixed(2)}, received ₹${subtotalDec.toFixed(2)}.`
    );
  }

  // Allow grandTotal = itemsSubtotal + totalMaking + totalGst OR itemsSubtotal + totalGst (when making is already embedded in item subtotals)
  const expectedWithMaking = subtotalDec.plus(makingDec).plus(gstDec).toDecimalPlaces(2);
  const expectedEmbeddedMaking = subtotalDec.plus(gstDec).toDecimalPlaces(2);
  if (
    subtotalDec.gt(0) &&
    totalDec.minus(expectedWithMaking).abs().gt(2) &&
    totalDec.minus(expectedEmbeddedMaking).abs().gt(2)
  ) {
    throw new PurchaseValidationError(
      `Purchase grandTotal mismatch. itemsSubtotal + making + GST = ₹${expectedWithMaking.toFixed(2)}, received ₹${totalDec.toFixed(2)}.`
    );
  }

  if (gstDec.gt(totalDec)) {
    throw new PurchaseValidationError("totalGst cannot exceed grandTotal.");
  }

  // Settlement / Split payments reconciliation
  const immediatePayments: Array<{
    method: string;
    accountCode: "1010" | "1020" | "1030";
    amount: Decimal;
    referenceNo?: string;
  }> = [];
  let explicitCreditFromSplits = new Decimal(0);
  let hasExplicitCreditSplit = false;

  if (Array.isArray(data.payments) && data.payments.length > 0) {
    for (const p of data.payments) {
      const pAmt = dec2(p.amount);
      if (isCreditMethod(p.method)) {
        hasExplicitCreditSplit = true;
        explicitCreditFromSplits = explicitCreditFromSplits.plus(pAmt);
      } else if (pAmt.gt(0)) {
        immediatePayments.push({
          method: p.method,
          accountCode: resolveSettlementChannelCode(p.method),
          amount: pAmt,
          referenceNo: p.referenceNo || undefined,
        });
      }
    }
  }

  const splitImmediateTotal = immediatePayments
    .reduce((s, p) => s.plus(p.amount), new Decimal(0))
    .toDecimalPlaces(2);

  const paidDec =
    data.amountPaid !== undefined
      ? dec2(data.amountPaid)
      : immediatePayments.length > 0
      ? splitImmediateTotal
      : new Decimal(0);

  if (immediatePayments.length > 0 && data.amountPaid !== undefined && !splitImmediateTotal.equals(paidDec)) {
    throw new PurchaseValidationError(
      `Split immediate payments sum (₹${splitImmediateTotal.toFixed(2)}) must equal amountPaid (₹${paidDec.toFixed(2)}).`
    );
  }

  if (paidDec.isNegative() || paidDec.gt(totalDec)) {
    throw new PurchaseValidationError(
      `amountPaid (₹${paidDec.toFixed(2)}) must be between ₹0.00 and grandTotal (₹${totalDec.toFixed(2)}).`
    );
  }

  const derivedDueDec = totalDec.minus(paidDec).toDecimalPlaces(2);
  const explicitDueDec = data.balanceDue !== undefined ? dec2(data.balanceDue) : derivedDueDec;
  if (!explicitDueDec.equals(derivedDueDec)) {
    throw new PurchaseValidationError(
      `amountPaid (₹${paidDec.toFixed(2)}) + balanceDue (₹${explicitDueDec.toFixed(2)}) must equal grandTotal (₹${totalDec.toFixed(2)}).`
    );
  }
  if (hasExplicitCreditSplit && !explicitCreditFromSplits.toDecimalPlaces(2).equals(derivedDueDec)) {
    throw new PurchaseValidationError(
      `Credit split amount (₹${explicitCreditFromSplits.toFixed(2)}) must equal balanceDue (₹${derivedDueDec.toFixed(2)}).`
    );
  }

  // Fallback single payment method if split array was not provided
  if (immediatePayments.length === 0 && paidDec.gt(0)) {
    if (isCreditMethod(data.paymentMethod)) {
      throw new PurchaseValidationError(
        "paymentMethod cannot be 'Credit' when amountPaid > 0 unless split payments specify Cash/Bank/UPI."
      );
    }
    immediatePayments.push({
      method: data.paymentMethod,
      accountCode: resolveSettlementChannelCode(data.paymentMethod),
      amount: paidDec,
      referenceNo: data.paymentRef || undefined,
    });
  }

  const effectivePaymentMethod =
    immediatePayments.length > 1 || (immediatePayments.length >= 1 && derivedDueDec.gt(0))
      ? "SPLIT"
      : immediatePayments.length === 1
      ? immediatePayments[0].method.slice(0, 30)
      : "Credit";

  // Tax treatment: ITC eligible -> Dr 1040 (ex-GST) + Dr ITC(2040/1080) (GST)
  // Non-ITC eligible -> Dr 1040 (grandTotal including GST)
  const inputTaxEligible = data.inputTaxEligible !== false;
  const inventoryDebitTotal = inputTaxEligible
    ? Decimal.max(0, totalDec.minus(gstDec)).toDecimalPlaces(2)
    : totalDec;
  const gstItcDebitTotal = inputTaxEligible ? gstDec : new Decimal(0);

  // Allocate inventoryDebitTotal across line items
  const allocBases = interimItems.map((it) =>
    it.subtotal.gt(0) ? it.subtotal : it.fineWeight.gt(0) ? it.fineWeight : it.netWeight
  );
  const allocatedCosts = allocateAcquisitionCosts(allocBases, inventoryDebitTotal);

  const items: NormalizedPurchaseItem[] = interimItems.map((it, idx) => {
    const lineAlloc = allocatedCosts[idx];
    const count = it.stockMode === "bulk_weight" ? 1 : it.quantity;
    const unitGross = splitDecimalAcrossCount(it.grossWeight, count, 3);
    const unitStone = splitDecimalAcrossCount(it.stoneWeight, count, 3);
    const unitOther = splitDecimalAcrossCount(it.otherDeductions, count, 3);
    const unitNet = unitGross.map((g, i) => g.minus(unitStone[i]).minus(unitOther[i]).toDecimalPlaces(3));
    const unitFine = splitDecimalAcrossCount(it.fineWeight, count, 3);
    const unitCost = splitDecimalAcrossCount(lineAlloc, count, 2);

    const units: NormalizedPurchaseUnit[] = Array.from({ length: count }, (_, uIdx) => ({
      barcode: it.barcode ? (count > 1 ? `${it.barcode}-${uIdx + 1}` : it.barcode) : undefined,
      sku: it.sku ? (count > 1 ? `${it.sku}-${uIdx + 1}` : it.sku) : undefined,
      grossWeight: unitGross[uIdx],
      stoneWeight: unitStone[uIdx],
      otherDeductions: unitOther[uIdx],
      netWeight: unitNet[uIdx],
      fineWeight: unitFine[uIdx],
      acquisitionCost: unitCost[uIdx],
    }));

    return {
      ...it,
      allocatedAcquisitionCost: lineAlloc,
      units,
    };
  });

  const fineMetalCreditedGrams = dec3(data.fineMetalCreditedGrams ?? 0);
  const fineMetalType =
    String(data.fineMetalType || items[0]?.metal || "GOLD").toUpperCase() === "SILVER"
      ? "SILVER"
      : "GOLD";

  return {
    supplierId: data.supplierId,
    invoiceNumber: data.invoiceNumber,
    supplierName: data.supplierName?.trim() || undefined,
    invoiceDate,
    itemsSubtotal: subtotalDec,
    totalMaking: makingDec,
    totalGst: gstDec,
    grandTotal: totalDec,
    amountPaid: paidDec,
    balanceDue: derivedDueDec,
    paymentMethod: effectivePaymentMethod,
    immediatePayments,
    inputTaxEligible,
    itcAccountCode: data.itcAccountCode,
    inventoryDebitTotal,
    gstItcDebitTotal,
    documentUrl,
    fineMetalCreditedGrams,
    fineMetalType,
    idempotencyKey: data.idempotencyKey,
    items,
  };
}

export const PurchaseReturnSchema = z
  .object({
    action: z.literal("purchase_return"),
    purchaseId: z
      .string({ message: "VALIDATION_ERROR: purchaseId is required." })
      .trim()
      .min(1, "VALIDATION_ERROR: purchaseId is required."),
    stockItemIds: z.array(z.string().trim().min(1)).optional().default([]),
    partialReturnWeights: z
      .record(
        z.string(),
        z.object({
          grossWeight: finiteNonNegative("partial return grossWeight"),
          netWeight: optionalFiniteNonNegative("partial return netWeight"),
          fineWeight: optionalFiniteNonNegative("partial return fineWeight"),
        })
      )
      .optional(),
    returnAmount: finiteNonNegative("returnAmount"),
    gstReversed: optionalFiniteNonNegative("gstReversed"),
    refundMode: z.string().trim().max(30).optional().default("PAYABLE_CREDIT"),
    reason: z.string().trim().min(3, "VALIDATION_ERROR: Return reason must be at least 3 characters.").max(250).optional().default("Supplier quality/rate return"),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
  })
  .passthrough();

export const CreateSupplierSchema = z.object({
  name: z
    .string({ message: "VALIDATION_ERROR: Supplier name is required." })
    .trim()
    .min(1, "VALIDATION_ERROR: Supplier name is required.")
    .max(100),
  contactPerson: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(20).optional().default(""),
  city: z.string().trim().max(50).optional().default("Jaipur"),
  gstin: z.string().trim().max(15).optional().nullable(),
  metalSupplied: z.string().trim().optional().default("GOLD"),
  openingBalanceINR: optionalFiniteNonNegative("openingBalanceINR"),
  openingFineGoldGrams: optionalFiniteNonNegative("openingFineGoldGrams"),
});

export const SupplierPaymentSchema = z
  .object({
    supplierId: z
      .string({ message: "VALIDATION_ERROR: supplierId is required to record payment." })
      .trim()
      .min(1, "VALIDATION_ERROR: supplierId is required to record payment."),
    settlementMode: z.string().trim().optional().default("CASH_BANK"),
    amount: optionalFiniteNonNegative("amount"),
    fineGrams: optionalFiniteNonNegative("fineGrams"),
    bhavRatePerGram: optionalFiniteNonNegative("bhavRatePerGram"),
    method: z.string().trim().max(30).optional().default("Cash"),
    metal: z.string().trim().optional().default("GOLD"),
    paymentDate: z.union([z.string(), z.date()]).optional(),
    allowAdvance: z.boolean().optional().default(false),
    purchaseInvoiceId: z.string().trim().min(1).optional(),
    referenceNo: z.string().trim().max(100).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
  })
  .passthrough();

export const ReverseSupplierPaymentSchema = z
  .object({
    action: z.literal("reverse_payment"),
    paymentId: z
      .string({ message: "VALIDATION_ERROR: paymentId is required to reverse a supplier payment." })
      .trim()
      .min(1, "VALIDATION_ERROR: paymentId is required to reverse a supplier payment."),
    reason: z
      .string()
      .trim()
      .min(3, "VALIDATION_ERROR: Reversal reason must be at least 3 characters.")
      .max(250)
      .optional()
      .default("Supplier payment reversed"),
    idempotencyKey: z.string().trim().min(1).max(100).optional(),
  })
  .passthrough();
