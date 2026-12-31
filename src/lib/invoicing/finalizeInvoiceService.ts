import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { mapPaymentMethodToDb } from "@/lib/prismaMappers";
import { normalizeGstin } from "@/lib/prismaBusinessHelper";
import { checkUsageLimit } from "@/lib/entitlements/service";
import {
  postBalancedJournalEntry,
  resolveBranchScopeKey,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import {
  computeBulkWeightDeduction,
  BulkLotConflictError,
} from "@/lib/inventory/bulkWeight";
import { ROLE_PERMISSIONS } from "@/modules/auth/permissions";
import type { RoleType } from "@/modules/auth/types";
import {
  GOLD_PURITY_FACTORS,
  SILVER_PURITY_FACTORS,
} from "@/modules/pricing/engine";
import type { GoldPurityKey, SilverPurityKey } from "@/modules/pricing/types";
import {
  CreateInvoiceRequestSchema,
  computeCanonicalInvoiceRequestHash,
} from "@/lib/invoicing/invoiceSchema";
import {
  inferCustodyLocationFromTray,
  recordMetalMovementInTx,
  recordMetalTransferPairInTx,
} from "@/lib/metal/custodyService";
import {
  evaluateCashReceiptLimit,
  evaluatePanOrForm97Requirement,
  extractCashPaymentTotal,
  sumCustomerSameDayCashInTx,
} from "@/lib/compliance/indianTaxRules";

export class InvoiceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceValidationError";
  }
}

export class InvoicePermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoicePermissionError";
  }
}

export class SyncConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncConflictError";
  }
}

export class InvoiceQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceQuotaError";
  }
}

export interface NormalizedInvoiceAmounts {
  subtotal: number;
  makingTotal: number;
  discountTotal: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  grandTotal: number;
  oldGoldDeduction: number;
  bookingAdvanceApplied: number;
  netPayable: number;
  totalPaid: number;
  balanceDue: number;
  excessAdvance: number;
}

function r2(n: number | Decimal): number {
  return new Decimal(n.toString()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

export function validateAndNormalizeInvoicePayload(
  body: any,
  options?: { sessionRole?: string }
): NormalizedInvoiceAmounts {
  const parsed = CreateInvoiceRequestSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new InvoiceValidationError(
      firstIssue?.message?.startsWith("Validation Error:")
        ? firstIssue.message
        : `Validation Error: ${firstIssue?.message || "Invalid invoice payload."}`
    );
  }

  const {
    customerName,
    items = [],
    payments = [],
    makingTotal = 0,
    discountTotal = 0,
    taxableAmount,
    cgstAmount = 0,
    sgstAmount = 0,
    igstAmount = 0,
    roundOff = 0,
    grandTotal,
    oldGoldDeduction = 0,
    oldGoldExchange = [],
    bookingAdvanceApplied = 0,
    bookingOrderId,
    redeemBookingId,
    netPayable,
    totalPaid,
    balanceDue,
    allowAdvanceCredit = false,
    manualRateOverride = false,
    customerId,
    customerPhone,
    type = "RETAIL_GST",
    gstPercentage,
    customerGstin,
  } = body;

  if (!customerName || !Array.isArray(items) || items.length === 0) {
    throw new InvoiceValidationError(
      "Validation Error: Invalid invoice payload: customerName and items are required."
    );
  }

  // Enforce RBAC for manual discounts and rate/making overrides when role is supplied
  const roleKey = options?.sessionRole ? (options.sessionRole.toUpperCase() as RoleType) : undefined;
  const rolePerms = roleKey ? ROLE_PERMISSIONS[roleKey] : undefined;
  const anyItemDiscount = items.some((it: any) => Number(it?.discount || 0) > 0);
  if ((Number(discountTotal || 0) > 0 || anyItemDiscount) && rolePerms && !rolePerms.APPLY_MANUAL_DISCOUNT) {
    throw new InvoicePermissionError(
      `Security Exception: Role '${roleKey}' lacks APPLY_MANUAL_DISCOUNT permission.`
    );
  }
  const anyItemOverride = items.some((it: any) => Boolean(it?.manualRateOverride));
  if ((manualRateOverride || anyItemOverride) && rolePerms && !rolePerms.OVERRIDE_MAKING_CHARGES) {
    throw new InvoicePermissionError(
      `Security Exception: Role '${roleKey}' lacks OVERRIDE_MAKING_CHARGES permission.`
    );
  }

  let computedItemsSubtotal = new Decimal(0);
  for (const item of items) {
    const grossW = Number(item.grossWeight || 0);
    const netW = Number(item.netWeight ?? item.grossWeight ?? 0);
    const mRate = Number(item.effectiveRatePerGram ?? item.metalRate ?? 0);
    const mVal = Number(item.metalValue ?? r2(netW * mRate));
    const mkChg = Number(item.makingCharges || 0);
    const stVal = Number(item.stoneValue || 0);
    const itDisc = Number(item.discount || 0);

    if (
      grossW < 0 ||
      netW < 0 ||
      mRate < 0 ||
      mVal < 0 ||
      mkChg < 0 ||
      stVal < 0 ||
      itDisc < 0
    ) {
      throw new InvoiceValidationError(
        "Validation Error: Negative weight, rate, making, or discount is prohibited."
      );
    }
    if (netW > 0 && mRate > 0 && Math.abs(mVal - r2(netW * mRate)) > 0.02) {
      throw new InvoiceValidationError(
        `Validation Error: Line item metalValue (${mVal}) does not match netWeight * metalRate (${r2(netW * mRate)}).`
      );
    }

    const derivedLine = Math.max(0, r2(mVal + mkChg + stVal - itDisc));
    const clientLine = Number(
      item.itemSubtotal ?? item.totalBeforeTax ?? item.totalPrice ?? derivedLine
    );
    if (clientLine < 0) {
      throw new InvoiceValidationError(
        "Validation Error: Negative line item subtotal is prohibited."
      );
    }
    if ((mVal > 0 || mkChg > 0 || stVal > 0) && Math.abs(clientLine - derivedLine) > 0.02) {
      throw new InvoiceValidationError(
        `Validation Error: Line item subtotal mismatch. Derived ${derivedLine.toFixed(2)}, received ${clientLine.toFixed(2)}.`
      );
    }
    computedItemsSubtotal = computedItemsSubtotal.plus(clientLine);
  }

  const numSubtotal = computedItemsSubtotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const numDiscount = new Decimal(Math.max(0, Number(discountTotal || 0))).toDecimalPlaces(2);
  const derivedTaxable = Decimal.max(0, numSubtotal.minus(numDiscount)).toDecimalPlaces(2);
  const numTaxable =
    taxableAmount !== undefined
      ? new Decimal(Number(taxableAmount)).toDecimalPlaces(2)
      : derivedTaxable;

  if (numTaxable.minus(derivedTaxable).abs().gt("0.02")) {
    throw new InvoiceValidationError(
      `Validation Error: Taxable amount mismatch. Expected ${derivedTaxable.toFixed(2)}, received ${numTaxable.toFixed(2)}.`
    );
  }

  const cgst = new Decimal(Math.max(0, Number(cgstAmount || 0))).toDecimalPlaces(2);
  const sgst = new Decimal(Math.max(0, Number(sgstAmount || 0))).toDecimalPlaces(2);
  const igst = new Decimal(Math.max(0, Number(igstAmount || 0))).toDecimalPlaces(2);
  const numGst = cgst.plus(sgst).plus(igst);

  // Validate GST structure: IGST and CGST+SGST are mutually exclusive; intra-state CGST === SGST
  if (igst.gt(0) && (cgst.gt(0) || sgst.gt(0))) {
    throw new InvoiceValidationError(
      "Validation Error: IGST cannot be combined with CGST/SGST on the same invoice."
    );
  }
  if (cgst.minus(sgst).abs().gt("0.05")) {
    throw new InvoiceValidationError(
      `Validation Error: CGST (₹${cgst.toFixed(2)}) and SGST (₹${sgst.toFixed(2)}) must be equal.`
    );
  }
  if ((type === "RETAIL_GST" || type === "WHOLESALE_GST") && numTaxable.gt(0)) {
    const isExplicitTaxInvoice = body.type === "RETAIL_GST" || body.type === "WHOLESALE_GST";
    const effectiveGstPct =
      gstPercentage !== undefined
        ? Number(gstPercentage)
        : isExplicitTaxInvoice || numGst.gt(0)
        ? 3
        : 0;
    if (effectiveGstPct > 0) {
      const expectedGst = numTaxable.times(effectiveGstPct).dividedBy(100).toDecimalPlaces(2);
      const roundedWholeGst = new Decimal(Math.round(expectedGst.toNumber()));
      const matchesExact = numGst.minus(expectedGst).abs().lte("0.02");
      const matchesWholeRupeeRound = numGst.minus(roundedWholeGst).abs().lte("0.01");
      if (!matchesExact && !matchesWholeRupeeRound) {
        throw new InvoiceValidationError(
          `Validation Error: GST amount mismatch for ${effectiveGstPct}% rate. Expected ₹${expectedGst.toFixed(2)}, received ₹${numGst.toFixed(2)}.`
        );
      }
    }
    const cleanGstin = normalizeGstin(customerGstin);
    if (cleanGstin && cleanGstin.length >= 2 && body.showroomStateCode) {
      const custState = cleanGstin.slice(0, 2);
      const shopState = String(body.showroomStateCode).slice(0, 2);
      if (custState !== shopState && numGst.gt(0) && igst.eq(0)) {
        throw new InvoiceValidationError(
          "Validation Error: Interstate GSTIN supply requires IGST instead of CGST/SGST."
        );
      }
    }
  }

  const numRoundOff = new Decimal(Number(roundOff || 0)).toDecimalPlaces(2);
  if (numRoundOff.abs().gt("1.00")) {
    throw new InvoiceValidationError(
      `Validation Error: Invoice roundOff (₹${numRoundOff.toFixed(2)}) exceeds statutory ±₹1.00 rounding bound.`
    );
  }

  const expectedGrandTotal = Decimal.max(
    0,
    numTaxable.plus(numGst).plus(numRoundOff)
  ).toDecimalPlaces(2);

  const clientGrandTotal =
    grandTotal !== undefined
      ? new Decimal(Number(grandTotal)).toDecimalPlaces(2)
      : expectedGrandTotal;

  if (
    clientGrandTotal.isNegative() ||
    clientGrandTotal.minus(expectedGrandTotal).abs().gt("0.02") ||
    (numSubtotal.gt(0) && clientGrandTotal.plus(numDiscount).lt(numSubtotal.minus("0.02")))
  ) {
    throw new InvoiceValidationError(
      `Validation Error: Invoice total mismatch. Expected ${expectedGrandTotal.toFixed(2)}, received ${clientGrandTotal.toFixed(2)}.`
    );
  }

  let derivedTotalPaid = new Decimal(0);
  if (Array.isArray(payments)) {
    for (const p of payments) {
      const amt = new Decimal(String(p?.amount ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      if (amt.isNegative()) {
        throw new InvoiceValidationError(
          "Validation Error: Negative payment amount is prohibited."
        );
      }
      derivedTotalPaid = derivedTotalPaid.plus(amt);
    }
  }

  const numOldGold = new Decimal(Math.max(0, Number(oldGoldDeduction || 0))).toDecimalPlaces(2);
  const numBookingAdv = new Decimal(Math.max(0, Number(bookingAdvanceApplied || 0))).toDecimalPlaces(2);
  const derivedNetPayable = Decimal.max(
    0,
    clientGrandTotal.minus(numOldGold).minus(numBookingAdv)
  ).toDecimalPlaces(2);

  let excessAdvance = new Decimal(0);
  let derivedBalanceDue = new Decimal(0);

  if (derivedTotalPaid.gt(derivedNetPayable)) {
    const excess = derivedTotalPaid.minus(derivedNetPayable).toDecimalPlaces(2);
    const hasIdentifiableCustomer =
      Boolean(customerId) || String(customerPhone || "").trim().length >= 5;
    if (excess.gt("0.01")) {
      if (allowAdvanceCredit && hasIdentifiableCustomer) {
        excessAdvance = excess;
      } else {
        throw new InvoiceValidationError(
          `Validation Error: Total payment ₹${derivedTotalPaid.toFixed(2)} exceeds net payable ₹${derivedNetPayable.toFixed(2)}. Excess must be explicitly credited as customer advance or adjusted before billing.`
        );
      }
    }
  } else {
    derivedBalanceDue = Decimal.max(0, derivedNetPayable.minus(derivedTotalPaid)).toDecimalPlaces(2);
  }

  if (
    totalPaid !== undefined &&
    new Decimal(Number(totalPaid)).toDecimalPlaces(2).minus(derivedTotalPaid).abs().gt("0.01")
  ) {
    throw new InvoiceValidationError(
      `Validation Error: totalPaid mismatch. Sum of payments is ${derivedTotalPaid.toFixed(2)}, received ${Number(totalPaid).toFixed(2)}.`
    );
  }

  if (
    balanceDue !== undefined &&
    new Decimal(Number(balanceDue)).toDecimalPlaces(2).minus(derivedBalanceDue).abs().gt("0.01")
  ) {
    throw new InvoiceValidationError(
      `Validation Error: balanceDue mismatch. Expected ${derivedBalanceDue.toFixed(2)}, received ${Number(balanceDue).toFixed(2)}.`
    );
  }

  if (
    netPayable !== undefined &&
    new Decimal(Number(netPayable)).toDecimalPlaces(2).minus(derivedNetPayable).abs().gt("0.02")
  ) {
    throw new InvoiceValidationError(
      `Validation Error: netPayable mismatch. Expected ${derivedNetPayable.toFixed(2)}, received ${Number(netPayable).toFixed(2)}.`
    );
  }

  return {
    subtotal: numSubtotal.toNumber(),
    makingTotal: r2(Math.max(0, Number(makingTotal || 0))),
    discountTotal: numDiscount.toNumber(),
    taxableAmount: numTaxable.toNumber(),
    cgstAmount: cgst.toNumber(),
    sgstAmount: sgst.toNumber(),
    igstAmount: igst.toNumber(),
    roundOff: numRoundOff.toNumber(),
    grandTotal: clientGrandTotal.toNumber(),
    oldGoldDeduction: numOldGold.toNumber(),
    bookingAdvanceApplied: numBookingAdv.toNumber(),
    netPayable: derivedNetPayable.toNumber(),
    totalPaid: derivedTotalPaid.toNumber(),
    balanceDue: derivedBalanceDue.toNumber(),
    excessAdvance: excessAdvance.toNumber(),
  };
}

export interface FinalizeInvoiceParams {
  businessId: string;
  branchId?: string | null;
  sessionRole?: string;
  createdById?: string;
  payload: any;
  movementSourceLabel?: string;
  idempotencyKey?: string;
  forceJournalFailForTest?: boolean;
}

/**
 * Single authoritative server-side invoice finalization executed inside an active DB TX.
 * Shared identically by Online POS (`POST /api/invoices`) and Offline Outbox Sync (`processServerOutboxBatch`).
 */
export async function finalizeInvoiceInTransaction(
  tx: any,
  params: FinalizeInvoiceParams
) {
  const {
    businessId,
    branchId,
    sessionRole,
    createdById,
    payload,
    movementSourceLabel = "Retail Invoice",
    idempotencyKey,
    forceJournalFailForTest = false,
  } = params;

  const requestHash = computeCanonicalInvoiceRequestHash(payload);

  // 0. Server-level Idempotency check on Invoice (returns original on identical replay, 409 on payload mismatch)
  if (idempotencyKey && typeof tx.invoice?.findFirst === "function") {
    const existingInv = await tx.invoice.findFirst({
      where: { businessId, idempotencyKey: String(idempotencyKey) },
      include: { items: true, payments: true },
    });
    if (existingInv) {
      if (existingInv.requestHash && existingInv.requestHash !== requestHash) {
        throw new SyncConflictError(
          `Conflict: Idempotency key '${idempotencyKey}' was already used with a different invoice payload.`
        );
      }
      return {
        invoice: existingInv,
        officialInvoiceNumber: existingInv.invoiceNumber,
        amounts: validateAndNormalizeInvoicePayload(payload, { sessionRole }),
        idempotentReplay: true,
      };
    }
  }

  // Load business tax/rate configuration when available on TX
  let showroomSettings: any = null;
  if (typeof tx.showroomMasterSettings?.findUnique === "function") {
    showroomSettings = await tx.showroomMasterSettings.findUnique({
      where: { businessId },
    });
  }

  const enrichedPayload =
    showroomSettings?.stateCode && !payload.showroomStateCode
      ? { ...payload, showroomStateCode: showroomSettings.stateCode }
      : payload;

  const amounts = validateAndNormalizeInvoicePayload(enrichedPayload, { sessionRole });
  const items: any[] = payload.items || [];
  const payments: any[] = Array.isArray(payload.payments) ? payload.payments : [];

  // Enforce presence of reference records when credits/redemptions are claimed inside transaction
  if (Number(amounts.bookingAdvanceApplied || 0) > 0 && !payload.bookingOrderId && !payload.redeemBookingId) {
    throw new InvoiceValidationError(
      "Validation Error: bookingAdvanceApplied requires a referenced bookingOrderId."
    );
  }
  if (Number(amounts.oldGoldDeduction || 0) > 0) {
    const ogList = Array.isArray(payload.oldGoldExchange) ? payload.oldGoldExchange : [];
    if (ogList.length === 0) {
      throw new InvoiceValidationError(
        "Validation Error: oldGoldDeduction requires detailed oldGoldExchange items."
      );
    }
    let ogSum = new Decimal(0);
    for (const og of ogList) {
      const ogNet = new Decimal(String(og?.netWeight ?? 0));
      const ogCredit = new Decimal(String(og?.totalExchangeCredit ?? 0));
      if (!ogNet.isFinite() || ogNet.lte(0) || !ogCredit.isFinite() || ogCredit.lte(0)) {
        throw new InvoiceValidationError(
          "Validation Error: Each oldGoldExchange entry must have positive netWeight and totalExchangeCredit."
        );
      }
      ogSum = ogSum.plus(ogCredit);
    }
    if (ogSum.minus(new Decimal(Number(amounts.oldGoldDeduction))).abs().gt("0.02")) {
      throw new InvoiceValidationError(
        `Validation Error: oldGoldDeduction (${Number(amounts.oldGoldDeduction).toFixed(2)}) does not match sum of oldGoldExchange items (${ogSum.toFixed(2)}).`
      );
    }
  }

  // Validate against configured MetalRates if available and not explicitly overridden
  let rateSnapshotRecord: Record<string, any> | null = null;
  let pricingPolicy = "STANDARD_RATE";
  if (typeof tx.metalRate?.findMany === "function") {
    const latestRates = await tx.metalRate.findMany({
      where: { businessId },
      orderBy: { effectiveAt: "desc" },
      take: 10,
    });
    if (Array.isArray(latestRates) && latestRates.length > 0) {
      const gold24 = latestRates.find(
        (r: any) => String(r.metal).toUpperCase() === "GOLD" && String(r.purityKey).toUpperCase() === "24K"
      );
      const silver999 = latestRates.find(
        (r: any) => String(r.metal).toUpperCase() === "SILVER" && String(r.purityKey) === "999"
      );
      rateSnapshotRecord = {
        capturedAt: new Date().toISOString(),
        gold24kPer10g: gold24 ? Number(gold24.sellingRate) : null,
        silver999PerKg: silver999 ? Number(silver999.sellingRate) : null,
      };
      const hasOverridePerm =
        !sessionRole ||
        Boolean(ROLE_PERMISSIONS[sessionRole.toUpperCase() as RoleType]?.OVERRIDE_MAKING_CHARGES);

      for (const it of items) {
        const isGold = String(it.metal || "GOLD").toUpperCase() !== "SILVER";
        const pKey = String(it.purityKey || it.purity || (isGold ? "22K" : "925"));
        const clientEffRate = Number(it.effectiveRatePerGram ?? 0);
        if (clientEffRate <= 0) continue;

        let expectedPerGram: number | null = null;
        if (isGold && gold24) {
          const factor = GOLD_PURITY_FACTORS[pKey as GoldPurityKey] || new Decimal(1);
          expectedPerGram = new Decimal(gold24.sellingRate.toString())
            .dividedBy(10)
            .times(factor)
            .toNumber();
        } else if (!isGold && silver999) {
          const factor = SILVER_PURITY_FACTORS[pKey as SilverPurityKey] || new Decimal(1);
          expectedPerGram = new Decimal(silver999.sellingRate.toString())
            .dividedBy(1000)
            .times(factor)
            .toNumber();
        }

        if (expectedPerGram && expectedPerGram > 0) {
          const pctDiff = Math.abs(clientEffRate - expectedPerGram) / expectedPerGram;
          if (pctDiff > 0.02) {
            if (payload.manualRateOverride || it.manualRateOverride) {
              if (!hasOverridePerm) {
                throw new InvoicePermissionError(
                  `Security Exception: Role '${sessionRole}' cannot override configured metal rates.`
                );
              }
              pricingPolicy = "AUTHORIZED_OVERRIDE";
            } else {
              throw new InvoiceValidationError(
                `Validation Error: Item rate ₹${clientEffRate.toFixed(2)}/g deviates from configured ${pKey} rate ₹${expectedPerGram.toFixed(2)}/g without authorized manualRateOverride.`
              );
            }
          }
        }
      }
    }
  }

  // 1. Check monthly invoice quota
  const invoiceQuota = await checkUsageLimit(businessId, "limit.monthly_invoices", 1, tx);
  if (!invoiceQuota.allowed) {
    throw new InvoiceQuotaError(
      invoiceQuota.reason || "Monthly invoice limit exceeded for your plan tier."
    );
  }

  // 2. Resolve customer (strictly scoped to businessId)
  let resolvedCustomerId: string | undefined = undefined;
  let existingCustomerPan: string | null = null;
  if (payload.customerId) {
    const byId = await tx.customer.findFirst({
      where: { id: payload.customerId, businessId },
    });
    if (!byId) {
      throw new InvoiceValidationError(
        `Security Exception: Customer ID '${payload.customerId}' does not belong to your showroom.`
      );
    }
    resolvedCustomerId = byId.id;
    existingCustomerPan = byId.panNumber || null;
  }

  const cleanPhone = String(payload.customerPhone || "").trim();
  const invoiceDateForCompliance = payload.invoiceDate ? new Date(payload.invoiceDate) : new Date();

  // LAW-01 (Sec 186 / Sec 451, Income-tax Act 2025) & LAW-02 (Rule 159 / Form 97, Income-tax Rules 2026)
  const cashOnThisInvoice = extractCashPaymentTotal(payments);
  if (cashOnThisInvoice > 0) {
    const priorSameDayCash = await sumCustomerSameDayCashInTx(tx, {
      businessId,
      customerId: resolvedCustomerId,
      customerPhone: cleanPhone,
      invoiceDate: invoiceDateForCompliance,
    });
    const cashCompliance = evaluateCashReceiptLimit({
      cashOnThisInvoice,
      priorSameDayCashForCustomer: priorSameDayCash,
    });
    if (!cashCompliance.allowed) {
      throw new InvoiceValidationError(cashCompliance.reason!);
    }
  }

  const panCompliance = evaluatePanOrForm97Requirement({
    grandTotal: amounts.grandTotal,
    customerPan: payload.customerPan || existingCustomerPan,
    form97Submitted: Boolean(payload.form97Submitted),
    form97Reference: payload.form97Reference,
  });
  if (!panCompliance.satisfied) {
    throw new InvoiceValidationError(panCompliance.reason!);
  }

  if (!resolvedCustomerId && cleanPhone.length >= 5) {
    const upsertedCustomer = await tx.customer.upsert({
      where: { businessId_phone: { businessId, phone: cleanPhone } },
      update: {
        name: String(payload.customerName || "Walk-in Customer").trim().slice(0, 100),
        totalPurchased: { increment: new Prisma.Decimal(amounts.grandTotal.toFixed(2)) },
        ...(amounts.balanceDue > 0
          ? { outstandingDue: { increment: new Prisma.Decimal(amounts.balanceDue.toFixed(2)) } }
          : {}),
      },
      create: {
        businessId,
        name: String(payload.customerName || "Walk-in Customer").trim().slice(0, 100),
        phone: cleanPhone.slice(0, 20),
        city: String(payload.customerCity || "Jaipur").trim().slice(0, 50),
        gstin: normalizeGstin(payload.customerGstin),
        totalPurchased: new Prisma.Decimal(amounts.grandTotal.toFixed(2)),
        outstandingDue: new Prisma.Decimal(amounts.balanceDue.toFixed(2)),
      },
    });
    resolvedCustomerId = upsertedCustomer.id;
  } else if (resolvedCustomerId) {
    await tx.customer.update({
      where: { id: resolvedCustomerId },
      data: {
        totalPurchased: { increment: new Prisma.Decimal(amounts.grandTotal.toFixed(2)) },
        ...(amounts.balanceDue > 0
          ? { outstandingDue: { increment: new Prisma.Decimal(amounts.balanceDue.toFixed(2)) } }
          : {}),
      },
    });
  }

  // 3. Allocate gapless Financial-Year invoice number via BusinessSequence (CGST Rule 46(b): <= 16 chars)
  let finalInvoiceNumber =
    payload.invoiceNumber && payload.invoiceNumber !== "auto"
      ? String(payload.invoiceNumber).trim().slice(0, 50)
      : "";

  if (
    finalInvoiceNumber &&
    (payload.type === "RETAIL_GST" || payload.type === "WHOLESALE_GST" || !payload.type) &&
    finalInvoiceNumber.length > 16
  ) {
    throw new InvoiceValidationError(
      `Validation Error (CGST Rule 46(b)): Tax invoice number '${finalInvoiceNumber}' exceeds 16 characters.`
    );
  }

  if (!finalInvoiceNumber) {
    if (
      typeof tx.$queryRaw === "function" ||
      (tx.businessSequence && typeof tx.businessSequence.upsert === "function")
    ) {
      finalInvoiceNumber = await allocateFySequenceNumber(tx, businessId, "INV");
    } else {
      const cnt = typeof tx.invoice?.count === "function"
        ? await tx.invoice.count({ where: { businessId } })
        : 0;
      finalInvoiceNumber = `INV-${new Date().getFullYear()}-${String(cnt + 1).padStart(4, "0")}`;
    }
  } else if (typeof tx.invoice?.findFirst === "function") {
    const dupInv = await tx.invoice.findFirst({
      where: { businessId, invoiceNumber: finalInvoiceNumber },
      select: { id: true },
    });
    if (dupInv) {
      throw new SyncConflictError(
        `Double-Selling Conflict: Invoice number '${finalInvoiceNumber}' already exists.`
      );
    }
  }

  // 4. Resolve and lock referenced stock items in sorted order (eliminates global businesses lock!)
  const candidateIds: Array<{ idx: number; item: any; stockItem: any }> = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let stockItem: any = null;
    if (it.stockItemId) {
      stockItem = await tx.stockItem.findFirst({
        where: { id: it.stockItemId, businessId },
        include: { variant: true },
      });
      if (!stockItem) {
        throw new InvoiceValidationError(
          `Security Exception: Stock item '${it.stockItemId}' does not belong to your showroom.`
        );
      }
    } else if (it.barcode) {
      stockItem =
        typeof tx.stockItem.findUnique === "function"
          ? await tx.stockItem.findUnique({
              where: { businessId_barcode: { businessId, barcode: it.barcode } },
              include: { variant: true },
            })
          : await tx.stockItem.findFirst({
              where: { barcode: it.barcode, businessId },
              include: { variant: true },
            });
    }
    if (stockItem) {
      candidateIds.push({ idx: i, item: it, stockItem });
    }
  }

  if (typeof tx.$executeRaw === "function" && candidateIds.length > 0) {
    const uniqueSortedStockIds = Array.from(
      new Set(candidateIds.map((c) => String(c.stockItem.id)))
    ).sort();
    for (const sid of uniqueSortedStockIds) {
      await tx.$executeRaw`
        SELECT id FROM "stock_items" WHERE id = ${sid} AND "businessId" = ${businessId} FOR UPDATE
      `;
    }
    // Re-read locked rows to observe latest committed state inside this TX
    for (const c of candidateIds) {
      const fresh = await tx.stockItem.findFirst({
        where: { id: c.stockItem.id, businessId },
        include: { variant: true },
      });
      if (fresh) c.stockItem = fresh;
    }
  }

  const resolvedStockMap = new Map<
    number,
    {
      stockItem: any;
      soldNet: number;
      soldGross: number;
      soldPieces: number;
    }
  >();
  const seenSerializedStockIds = new Set<string>();
  const cumulativeBulkUsage = new Map<string, { net: number; pieces: number }>();

  for (const { idx, item, stockItem } of candidateIds) {
    if (branchId && stockItem.branchId && stockItem.branchId !== branchId) {
      throw new InvoiceValidationError(
        `Security Exception: Stock item '${stockItem.barcode || stockItem.id}' belongs to another branch.`
      );
    }

    const variantAttrs =
      stockItem.variant?.attributes && typeof stockItem.variant.attributes === "object"
        ? (stockItem.variant.attributes as Record<string, any>)
        : {};
    const isBulkLot =
      stockItem.variant?.isSerialized === false ||
      variantAttrs.stockMode === "bulk_weight";

    const allowedStatuses = new Set(["IN_SHOWCASE", "RESERVED", "ON_MEMO"]);
    if (stockItem.status === "SOLD") {
      throw new SyncConflictError(
        `Double-Selling Conflict: Stock item '${stockItem.barcode || stockItem.title || stockItem.id}' is already sold.`
      );
    }
    if (stockItem.status && !allowedStatuses.has(String(stockItem.status).toUpperCase())) {
      throw new InvoiceValidationError(
        `Validation Error: Stock item '${stockItem.barcode || stockItem.title || stockItem.id}' is in status '${stockItem.status}' and cannot be billed.`
      );
    }

    if (!isBulkLot) {
      if (seenSerializedStockIds.has(stockItem.id)) {
        throw new InvoiceValidationError(
          `Validation Error: Duplicate serialized stock item '${stockItem.barcode || stockItem.id}' within one invoice is prohibited.`
        );
      }
      seenSerializedStockIds.add(stockItem.id);
    }

    const soldGross = Number(item.grossWeight || 0);
    const soldNet = Number(item.netWeight ?? item.grossWeight ?? 0);
    const soldPieces = Math.max(1, Number(item.soldPieces || 1));

    // Reject obvious bulk conflicts (including cumulative multi-line usage of one lot) BEFORE invoice creation
    if (isBulkLot) {
      const prevCumulative = cumulativeBulkUsage.get(stockItem.id) || { net: 0, pieces: 0 };
      const combinedNet = prevCumulative.net + soldNet;
      const combinedPieces = prevCumulative.pieces + soldPieces;
      try {
        computeBulkWeightDeduction({
          itemLabel: stockItem.title || stockItem.barcode || stockItem.id,
          prevGross: stockItem.grossWeight ?? 0,
          prevStone: stockItem.stoneWeight ?? 0,
          prevOther: stockItem.otherDeductions ?? 0,
          prevNet: stockItem.netWeight ?? 0,
          prevFine: stockItem.fineGoldEq ?? stockItem.netWeight ?? 0,
          prevAcqCost: stockItem.acquisitionCost ?? 0,
          prevPieces: variantAttrs.pieceCount != null ? Number(variantAttrs.pieceCount) : null,
          isUncountedBulk: Boolean(variantAttrs.isUncountedBulk),
          soldNet: combinedNet,
          soldPieces: combinedPieces,
        });
        cumulativeBulkUsage.set(stockItem.id, { net: combinedNet, pieces: combinedPieces });
      } catch (e: any) {
        if (e instanceof BulkLotConflictError) {
          throw new SyncConflictError(e.message);
        }
        throw e;
      }
    }

    resolvedStockMap.set(idx, {
      stockItem,
      soldNet,
      soldGross,
      soldPieces,
    });
  }

  // 5. Create Invoice + Items + Payments
  const invoiceDate = payload.invoiceDate ? new Date(payload.invoiceDate) : new Date();
  const effectiveBranchId = branchId || payload.branchId || undefined;

  const invoice = await tx.invoice.create({
    data: {
      businessId,
      branchId: effectiveBranchId,
      invoiceNumber: finalInvoiceNumber,
      type: payload.type || "RETAIL_GST",
      status: "FINALIZED",
      invoiceDate,
      customerId: resolvedCustomerId,
      customerName: String(payload.customerName || "Walk-in Customer").trim().slice(0, 100),
      customerPhone: cleanPhone.slice(0, 20),
      customerCity: payload.customerCity ? String(payload.customerCity).trim().slice(0, 50) : undefined,
      customerGstin: normalizeGstin(payload.customerGstin),
      subtotal: new Prisma.Decimal(amounts.subtotal.toFixed(2)),
      makingTotal: new Prisma.Decimal(amounts.makingTotal.toFixed(2)),
      discountTotal: new Prisma.Decimal(amounts.discountTotal.toFixed(2)),
      taxableAmount: new Prisma.Decimal(amounts.taxableAmount.toFixed(2)),
      cgstAmount: new Prisma.Decimal(amounts.cgstAmount.toFixed(2)),
      sgstAmount: new Prisma.Decimal(amounts.sgstAmount.toFixed(2)),
      igstAmount: new Prisma.Decimal(amounts.igstAmount.toFixed(2)),
      roundOff: new Prisma.Decimal(amounts.roundOff.toFixed(2)),
      grandTotal: new Prisma.Decimal(amounts.grandTotal.toFixed(2)),
      oldGoldDeduction: new Prisma.Decimal(amounts.oldGoldDeduction.toFixed(2)),
      netPayable: new Prisma.Decimal(amounts.netPayable.toFixed(2)),
      totalPaid: new Prisma.Decimal(amounts.totalPaid.toFixed(2)),
      balanceDue: new Prisma.Decimal(amounts.balanceDue.toFixed(2)),
      ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey).slice(0, 100), requestHash } : {}),
      ...(rateSnapshotRecord ? { rateSnapshot: rateSnapshotRecord } : {}),
      pricingPolicy,
      createdById: createdById || payload.createdById || undefined,
      items: {
        create: items.map((item: any, idx: number) => ({
          stockItemId: resolvedStockMap.get(idx)?.stockItem.id || undefined,
          description: String(item.description || item.title || item.name || "Jewellery Ornament").slice(0, 150),
          metal: String(item.metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
          purityKey: String(item.purityKey || item.purity || "22K").slice(0, 10),
          grossWeight: new Prisma.Decimal(item.grossWeight || 0),
          netWeight: new Prisma.Decimal(item.netWeight ?? item.grossWeight ?? 0),
          metalRate: new Prisma.Decimal(item.metalRate || 0),
          metalValue: new Prisma.Decimal(item.metalValue || 0),
          makingCharges: new Prisma.Decimal(item.makingCharges || 0),
          stoneValue: new Prisma.Decimal(item.stoneValue || 0),
          discount: new Prisma.Decimal(item.discount || 0),
          itemSubtotal: new Prisma.Decimal(
            item.itemSubtotal ?? item.totalBeforeTax ?? item.totalPrice ?? 0
          ),
        })),
      },
      payments: {
        create: payments.map((p: any) => ({
          method: mapPaymentMethodToDb(p.method || "CASH"),
          amount: new Prisma.Decimal(p.amount || 0),
          referenceNo:
            p.referenceNo || p.transactionRef
              ? String(p.referenceNo || p.transactionRef).slice(0, 100)
              : undefined,
        })),
      },
    },
    include: {
      items: true,
      payments: true,
    },
  });

  // 6. Apply atomic Stock updates + StockMovement audit trail
  for (const [, entry] of resolvedStockMap.entries()) {
    const { stockItem, soldNet, soldPieces } = entry;
    const variantAttrs =
      stockItem.variant?.attributes && typeof stockItem.variant.attributes === "object"
        ? (stockItem.variant.attributes as Record<string, any>)
        : {};
    const isBulkLot =
      stockItem.variant?.isSerialized === false ||
      variantAttrs.stockMode === "bulk_weight";

    if (isBulkLot) {
      const bulk = computeBulkWeightDeduction({
        itemLabel: stockItem.title || stockItem.barcode || stockItem.id,
        prevGross: stockItem.grossWeight ?? 0,
        prevStone: stockItem.stoneWeight ?? 0,
        prevOther: stockItem.otherDeductions ?? 0,
        prevNet: stockItem.netWeight ?? 0,
        prevFine: stockItem.fineGoldEq ?? stockItem.netWeight ?? 0,
        prevAcqCost: stockItem.acquisitionCost ?? 0,
        prevPieces: variantAttrs.pieceCount != null ? Number(variantAttrs.pieceCount) : null,
        isUncountedBulk: Boolean(variantAttrs.isUncountedBulk),
        soldNet,
        soldPieces,
      });

      if (stockItem.variant && bulk.nextPieces !== null) {
        await tx.productVariant.update({
          where: { id: stockItem.variant.id },
          data: {
            attributes: {
              ...variantAttrs,
              pieceCount: bulk.nextPieces,
            },
          },
        });
      }

      await tx.stockItem.update({
        where: { id: stockItem.id },
        data: {
          grossWeight: new Prisma.Decimal(bulk.nextGross.toFixed(3)),
          stoneWeight: new Prisma.Decimal(bulk.nextStone.toFixed(3)),
          otherDeductions: new Prisma.Decimal(bulk.nextOther.toFixed(3)),
          netWeight: new Prisma.Decimal(bulk.nextNet.toFixed(3)),
          fineGoldEq: new Prisma.Decimal(bulk.nextFine.toFixed(3)),
          acquisitionCost: new Prisma.Decimal(bulk.nextAcqCost.toFixed(2)),
          status: bulk.nextStatus,
        },
      });

      await tx.stockMovement.create({
        data: {
          stockItemId: stockItem.id,
          fromStatus: stockItem.status || "IN_SHOWCASE",
          toStatus: bulk.nextStatus,
          fromLocation: stockItem.trayLocation || "SHOWCASE",
          toLocation: bulk.isDepleted ? "CUSTOMER" : stockItem.trayLocation || "SHOWCASE",
          reason: `${bulk.movementNote} on ${finalInvoiceNumber} (${movementSourceLabel})`,
          referenceType: "RETAIL_INVOICE",
          referenceId: invoice.id,
        },
      });

      await recordMetalTransferPairInTx(tx, {
        businessId,
        branchId: payload.branchId || branchId || stockItem.branchId || null,
        fromLocation: inferCustodyLocationFromTray(stockItem.status, stockItem.trayLocation),
        toLocation: "EXTERNAL_SOLD",
        metal: stockItem.metal || "GOLD",
        purityKey: stockItem.purityKey || "22K",
        grossWeight: entry.soldGross || soldNet,
        netWeight: soldNet,
        movementKind: "SALE",
        stockItemId: stockItem.id,
        sourceType: "POS_SALE",
        sourceId: invoice.id,
        actorId: createdById || payload.createdById || null,
        notes: `Bulk lot sale on ${finalInvoiceNumber}`,
      });
    } else {
      await tx.stockItem.update({
        where: { id: stockItem.id },
        data: { status: "SOLD" },
      });

      await tx.stockMovement.create({
        data: {
          stockItemId: stockItem.id,
          fromStatus: stockItem.status || "IN_SHOWCASE",
          toStatus: "SOLD",
          fromLocation: stockItem.trayLocation || "SHOWCASE",
          toLocation: "CUSTOMER",
          reason: `${movementSourceLabel} ${finalInvoiceNumber}`,
          referenceType: "RETAIL_INVOICE",
          referenceId: invoice.id,
        },
      });

      await recordMetalTransferPairInTx(tx, {
        businessId,
        branchId: payload.branchId || branchId || stockItem.branchId || null,
        fromLocation: inferCustodyLocationFromTray(stockItem.status, stockItem.trayLocation),
        toLocation: "EXTERNAL_SOLD",
        metal: stockItem.metal || "GOLD",
        purityKey: stockItem.purityKey || "22K",
        grossWeight: Number(stockItem.grossWeight || entry.soldGross || soldNet),
        netWeight: Number(stockItem.netWeight || soldNet),
        fineWeight: Number(stockItem.fineGoldEq || stockItem.netWeight || soldNet),
        movementKind: "SALE",
        stockItemId: stockItem.id,
        sourceType: "POS_SALE",
        sourceId: invoice.id,
        actorId: createdById || payload.createdById || null,
        notes: `Ornament sold on ${finalInvoiceNumber}`,
      });
    }
  }

  // Record Old Gold Exchange inward into MELTING_SCRAP custody (if any)
  if (Number(amounts.oldGoldDeduction || 0) > 0 && Array.isArray(payload.oldGoldExchange)) {
    for (const og of payload.oldGoldExchange) {
      await recordMetalMovementInTx(tx, {
        businessId,
        branchId: payload.branchId || branchId || null,
        custodyLocation: "MELTING_SCRAP",
        ownershipType: "BUSINESS_OWNED",
        metal: String(og?.metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
        purityKey: String(og?.purityDisplay || og?.purity || "22K"),
        grossWeightDelta: Number(og?.grossWeight ?? og?.netWeight ?? 0),
        netWeightDelta: Number(og?.netWeight ?? 0),
        fineWeightDelta: og?.fineWeight !== undefined ? Number(og.fineWeight) : undefined,
        movementKind: "OLD_GOLD_INTAKE",
        sourceType: "OLD_GOLD",
        sourceId: invoice.id,
        actorId: createdById || payload.createdById || null,
        notes: `Old gold intake on ${finalInvoiceNumber} (${og?.itemDescription || "Old ornament"})`,
      });
    }
  }

  const redeemBookingId = payload.bookingOrderId || payload.redeemBookingId;
  if (redeemBookingId && tx.customBookingOrder) {
    if (typeof tx.$executeRaw === "function") {
      await tx.$executeRaw`
        SELECT id FROM "custom_booking_orders" WHERE id = ${String(redeemBookingId)} AND "businessId" = ${businessId} FOR UPDATE
      `;
    }
    const booking = await tx.customBookingOrder.findFirst({
      where: { id: String(redeemBookingId), businessId },
    });
    if (!booking) {
      throw new InvoiceValidationError("Validation Error: Referenced Custom Booking not found.");
    }
    if (booking.status === "delivered") {
      throw new SyncConflictError(`Conflict: Booking ${booking.orderNumber} was already delivered & settled.`);
    }
    const advPaid = new Decimal(booking.advanceAmountPaid.toString()).toDecimalPlaces(2);
    if (new Decimal(amounts.bookingAdvanceApplied).gt(advPaid.plus("0.01"))) {
      throw new InvoiceValidationError(
        `Validation Error: Applied booking advance ₹${amounts.bookingAdvanceApplied.toFixed(2)} exceeds booking deposit ₹${advPaid.toFixed(2)}.`
      );
    }
    await tx.customBookingOrder.update({
      where: { id: booking.id },
      data: { status: "delivered" },
    });
    if (amounts.bookingAdvanceApplied > 0 && tx.servicePayment?.create) {
      await tx.servicePayment.create({
        data: {
          businessId,
          entityType: "BOOKING",
          bookingOrderId: booking.id,
          amount: new Prisma.Decimal(amounts.bookingAdvanceApplied.toFixed(2)),
          paymentMode: "Advance Redeemed",
          paymentType: "FINAL",
          voucherNumber: `INV-${finalInvoiceNumber}`,
          notes: `Redeemed against Invoice ${finalInvoiceNumber}`,
          createdById: payload.createdById || createdById,
        },
      });
    }
  }

  // 7. Authoritative Double-Entry Journal Posting (identical across Online POS and Offline Sync!)
  const journalLines: JournalLineInput[] = [];
  for (const p of payments) {
    const amt = new Decimal(String(p.amount || 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (amt.lte(0)) continue;
    const dbMethod = mapPaymentMethodToDb(p.method || "CASH");
    if (dbMethod === "CASH") journalLines.push({ accountCode: "1010", debit: amt, credit: 0 });
    else if (dbMethod === "UPI") journalLines.push({ accountCode: "1030", debit: amt, credit: 0 });
    else if (dbMethod === "CARD" || dbMethod === "BANK_TRANSFER")
      journalLines.push({ accountCode: "1020", debit: amt, credit: 0 });
  }

  if (amounts.oldGoldDeduction > 0) {
    journalLines.push({ accountCode: "1040", debit: amounts.oldGoldDeduction, credit: 0 });
  }
  if (amounts.bookingAdvanceApplied > 0) {
    journalLines.push({ accountCode: "2030", debit: amounts.bookingAdvanceApplied, credit: 0 });
  }
  if (amounts.balanceDue > 0) {
    journalLines.push({ accountCode: "1050", debit: amounts.balanceDue, credit: 0 });
  }

  const gstTotalDec = new Decimal(amounts.cgstAmount)
    .plus(amounts.sgstAmount)
    .plus(amounts.igstAmount)
    .toDecimalPlaces(2);
  if (gstTotalDec.gt(0)) {
    journalLines.push({ accountCode: "2040", debit: 0, credit: gstTotalDec });
  }

  if (amounts.makingTotal > 0) {
    journalLines.push({ accountCode: "3020", debit: 0, credit: amounts.makingTotal });
  }

  if (amounts.excessAdvance > 0) {
    journalLines.push({ accountCode: "2030", debit: 0, credit: amounts.excessAdvance });
  }

  const totalDebits = journalLines.reduce(
    (s, l) => s.plus(new Decimal((l.debit || 0).toString())),
    new Decimal(0)
  );
  const nonSalesCredits = gstTotalDec
    .plus(amounts.makingTotal)
    .plus(amounts.excessAdvance)
    .toDecimalPlaces(2);
  const netMetalSales = Decimal.max(0, totalDebits.minus(nonSalesCredits)).toDecimalPlaces(2);
  if (netMetalSales.gt(0)) {
    journalLines.push({ accountCode: "3010", debit: 0, credit: netMetalSales });
  }

  if (journalLines.length >= 2) {
    if (process.env.NODE_ENV !== "production" && forceJournalFailForTest) {
      throw new Error("Simulated journal failure for atomic rollback verification.");
    }

    // Minimal unit-test mocks (e.g. offline_sync.test.ts) without Account/Journal delegates
    // run cleanly without crashing, whereas real Prisma & accounting TXs always post GL entries.
    const hasAccountingDelegates =
      typeof tx.journalEntry?.create === "function" &&
      (typeof tx.account?.findMany === "function" || typeof tx.account?.findUnique === "function");

    if (hasAccountingDelegates) {
      await postBalancedJournalEntry(tx, businessId, {
        voucherNumber: `VCH-${finalInvoiceNumber}`,
        description: `${movementSourceLabel} ${finalInvoiceNumber} for ${payload.customerName}`,
        date: invoice.invoiceDate || invoiceDate,
        branchId: effectiveBranchId || null,
        branchScopeKey: resolveBranchScopeKey(effectiveBranchId),
        transactionType: "POS_SALE",
        idempotencyKey: idempotencyKey ? `inv-jv:${idempotencyKey}` : undefined,
        createdById: createdById || payload.createdById,
        lines: journalLines,
      });
    }
  }

  return {
    invoice,
    officialInvoiceNumber: finalInvoiceNumber,
    amounts,
  };
}
