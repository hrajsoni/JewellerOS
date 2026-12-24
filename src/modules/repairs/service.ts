import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { mapDbBooking, mapDbRepair } from "@/lib/prismaMappers";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import { recordMetalMovementInTx } from "@/lib/metal/custodyService";
import {
  assertBookingRedeemable,
  assertValidBookingTransition,
  assertValidRepairTransition,
  DuplicateRedemptionError,
  isBookingTerminalStatus,
  isRepairTerminalStatus,
  normalizeIntakePhotos,
  RepairBookingValidationError,
  resolveBookingPricingPolicy,
  StateTransitionError,
} from "./stateMachine";
import type {
  BookingPricingPolicy,
  CustomBookingOrder,
  RepairJob,
  ServicePaymentSummary,
} from "./types";

export class DuplicateSubmissionError extends Error {
  readonly code = "DUPLICATE_SUBMISSION";
  constructor(message: string) {
    super(`DUPLICATE_SUBMISSION: ${message}`);
    this.name = "DuplicateSubmissionError";
  }
}

export class RecordNotFoundError extends Error {
  readonly code = "NOT_FOUND";
  constructor(message: string) {
    super(`NOT_FOUND: ${message}`);
    this.name = "RecordNotFoundError";
  }
}

export class TenantSecurityError extends Error {
  readonly code = "SECURITY_EXCEPTION";
  constructor(message: string) {
    super(`Security Exception: ${message}`);
    this.name = "TenantSecurityError";
  }
}

export interface RepairsActorContext {
  businessId: string;
  branchId?: string | null;
  userId?: string;
}

function toMoneyDecimal(value: unknown, fieldName: string): Decimal {
  const raw = value === undefined || value === null || value === "" ? "0" : String(value);
  let dec: Decimal;
  try {
    dec = new Decimal(raw).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  } catch {
    throw new RepairBookingValidationError(`${fieldName} must be a valid number.`);
  }
  if (!dec.isFinite() || dec.isNegative()) {
    throw new RepairBookingValidationError(`${fieldName} cannot be negative or non-finite.`);
  }
  return dec;
}

function toWeightDecimal(value: unknown, fieldName: string, requirePositive = false): Decimal {
  const raw = value === undefined || value === null || value === "" ? "0" : String(value);
  let dec: Decimal;
  try {
    dec = new Decimal(raw).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  } catch {
    throw new RepairBookingValidationError(`${fieldName} must be a valid weight in grams.`);
  }
  if (!dec.isFinite() || dec.isNegative()) {
    throw new RepairBookingValidationError(`${fieldName} cannot be negative.`);
  }
  if (requirePositive && dec.lte(0)) {
    throw new RepairBookingValidationError(`${fieldName} must be greater than 0g.`);
  }
  return dec;
}

export function assertCustomerCustodyOnly(payload: Record<string, any>): void {
  if (
    payload?.createStockItem === true ||
    payload?.addToShowcase === true ||
    payload?.addToInventory === true ||
    (payload?.stockItemId !== undefined && payload?.stockItemId !== null && String(payload.stockItemId).trim() !== "")
  ) {
    throw new RepairBookingValidationError(
      "Customer-owned repair items are strictly isolated from store StockItem showcase inventory."
    );
  }
}

async function resolveLinkedCustomerId(
  tx: any,
  businessId: string,
  customerId?: string | null,
  customerPhone?: string | null
): Promise<string | null> {
  if (!tx?.customer || typeof tx.customer.findFirst !== "function") {
    return customerId ? String(customerId).trim() : null;
  }
  if (customerId && String(customerId).trim()) {
    const owned = await tx.customer.findFirst({
      where: { id: String(customerId).trim(), businessId },
    });
    if (!owned) {
      throw new TenantSecurityError(
        `Customer '${String(customerId).trim()}' does not belong to this showroom.`
      );
    }
    return owned.id;
  }
  const phone = String(customerPhone || "").trim();
  if (phone) {
    const matched = await tx.customer.findFirst({
      where: { businessId, phone },
    });
    if (matched) return matched.id;
  }
  return null;
}

async function assertNoDuplicateIdempotencyKey(
  tx: any,
  businessId: string,
  idempotencyKey: string | undefined | null,
  label: string
): Promise<void> {
  if (!idempotencyKey || !tx?.servicePayment || typeof tx.servicePayment.findFirst !== "function") {
    return;
  }
  const dup = await tx.servicePayment.findFirst({
    where: { businessId, idempotencyKey: String(idempotencyKey) },
  });
  if (dup) {
    throw new DuplicateSubmissionError(`This ${label} idempotency key was already processed.`);
  }
}

function mapServicePayments(payments: any[] | undefined): ServicePaymentSummary[] | undefined {
  if (!Array.isArray(payments)) return undefined;
  return payments.map((p) => ({
    id: p.id,
    entityType: p.entityType === "BOOKING" ? "BOOKING" : "REPAIR",
    amount: Number(p.amount?.toString?.() ?? p.amount ?? 0),
    paymentMode: p.paymentMode || "Cash",
    paymentType: p.paymentType || "ADVANCE",
    voucherNumber: p.voucherNumber || undefined,
    paidAt: p.paidAt ? new Date(p.paidAt).toISOString() : new Date().toISOString(),
    notes: p.notes || undefined,
  }));
}

export function enrichRepairResponse(dbRow: any, extra?: { cancelReason?: string }): RepairJob {
  const mapped = mapDbRepair(dbRow);
  const payments = mapServicePayments(dbRow.payments);
  const refundedAmount = payments
    ? payments
        .filter((p) => p.paymentType === "REFUND")
        .reduce((sum, p) => sum + p.amount, 0)
    : undefined;
  const refundPayment = payments?.find((p) => p.paymentType === "REFUND");

  return {
    ...mapped,
    customerId: dbRow.customerId ?? dbRow.customer?.id ?? undefined,
    customerEmail: dbRow.customer?.email ?? undefined,
    conditionNotes: dbRow.conditionNotes ?? mapped.conditionNotes ?? "",
    agreedServices: dbRow.agreedServices ?? undefined,
    intakePhotos: normalizeIntakePhotos(dbRow.intakePhotosJson),
    advancePaid: Number(dbRow.advancePaid?.toString?.() ?? dbRow.advancePaid ?? 0),
    refundedAmount: refundedAmount && refundedAmount > 0 ? refundedAmount : undefined,
    cancelReason: extra?.cancelReason ?? refundPayment?.notes ?? undefined,
    custodyType: "CUSTOMER_OWNED",
    isStoreInventory: false,
    ...(payments ? { payments } : {}),
  };
}

export function enrichBookingResponse(dbRow: any): CustomBookingOrder {
  const mapped = mapDbBooking(dbRow);
  const policyRaw = String(dbRow.pricingPolicy || "").toUpperCase();
  const pricingPolicy: BookingPricingPolicy =
    policyRaw === "DELIVERY_DATE_RATE" || !dbRow.lockedGoldRatePer10g
      ? policyRaw === "LOCKED_RATE"
        ? "LOCKED_RATE"
        : "DELIVERY_DATE_RATE"
      : "LOCKED_RATE";
  const payments = mapServicePayments(dbRow.payments);

  return {
    ...mapped,
    customerId: dbRow.customerId ?? dbRow.customer?.id ?? undefined,
    customerEmail: dbRow.customer?.email ?? undefined,
    pricingPolicy,
    agreedRateMode:
      pricingPolicy === "LOCKED_RATE" ? "rate_fixed_at_booking" : "market_rate_on_delivery",
    refundedAmount: Number(dbRow.refundedAmount?.toString?.() ?? dbRow.refundedAmount ?? 0),
    cancelledAt: dbRow.cancelledAt ? new Date(dbRow.cancelledAt).toISOString() : undefined,
    cancelReason: dbRow.cancelReason ?? undefined,
    finalInvoiceId: dbRow.finalInvoiceId ?? undefined,
    custodyType: "CUSTOMER_OWNED",
    isStoreInventory: false,
    ...(payments ? { payments } : {}),
  };
}

export async function createBookingInTransaction(
  tx: Prisma.TransactionClient,
  ctx: RepairsActorContext,
  payload: Record<string, any>
) {
  const anyTx = tx as any;
  const businessId = ctx.businessId;
  const customerName = String(payload.customerName || "").trim();
  if (!customerName) {
    throw new RepairBookingValidationError("customerName is required for custom booking.");
  }

  const advDec = toMoneyDecimal(payload.advanceReceivedAmount ?? payload.advanceAmountPaid ?? 0, "Advance received");
  const estTotalDec = toMoneyDecimal(payload.estimatedTotal ?? payload.estimatedTotalAmount ?? 0, "Estimated total");
  const weightDec = toWeightDecimal(payload.targetWeightGrams ?? payload.targetGrossWeight ?? 0, "Target gross weight");

  const policy = resolveBookingPricingPolicy({
    pricingPolicy: payload.pricingPolicy,
    agreedRateMode: payload.agreedRateMode,
    lockedGoldRatePer10g: payload.lockedGoldRatePer10g,
    fixedGoldRate: payload.fixedGoldRate,
  });

  const payMode = String(payload.advancePaymentMode || payload.paymentMode || "UPI").trim();
  const idemKey = payload.idempotencyKey;

  if (idemKey && advDec.gt(0)) {
    await assertNoDuplicateIdempotencyKey(anyTx, businessId, idemKey, "booking advance");
  }

  const customerId = await resolveLinkedCustomerId(
    anyTx,
    businessId,
    payload.customerId,
    payload.customerPhone
  );

  const orderNum =
    payload.bookingNumber || (await allocateFySequenceNumber(tx, businessId, "ORD"));

  const booking = await tx.customBookingOrder.create({
    data: {
      businessId,
      customerId,
      orderNumber: orderNum,
      customerName,
      customerPhone: String(payload.customerPhone || "").trim(),
      ornamentType: String(payload.title || payload.ornamentType || payload.category || "Custom Ornament").trim(),
      targetGrossWeight: new Prisma.Decimal(weightDec.toFixed(3)),
      purity: String(payload.purity || "22K (916)").trim(),
      lockedGoldRatePer10g:
        policy.lockedGoldRatePer10g !== null
          ? new Prisma.Decimal(policy.lockedGoldRatePer10g.toFixed(2))
          : null,
      pricingPolicy: policy.pricingPolicy,
      advanceAmountPaid: new Prisma.Decimal(advDec.toFixed(2)),
      refundedAmount: new Prisma.Decimal("0.00"),
      estimatedTotalAmount: new Prisma.Decimal(estTotalDec.toFixed(2)),
      deliveryPromiseDate: new Date(payload.dueDate || payload.deliveryPromiseDate || Date.now() + 14 * 86400000),
      status: "booked",
    },
  });

  if (advDec.gt(0)) {
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
    const cashAcct = resolveCashBankAccountCode(payMode);
    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Custom Booking Advance (${orderNum}) from ${customerName}`,
      date: new Date(),
      branchId: ctx.branchId ?? null,
      transactionType: "BOOKING_ADVANCE",
      idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
      createdById: ctx.userId,
      lines: [
        { accountCode: cashAcct, debit: advDec, credit: 0 },
        { accountCode: "2030", debit: 0, credit: advDec },
      ],
    });

    await anyTx.servicePayment.create({
      data: {
        businessId,
        entityType: "BOOKING",
        bookingOrderId: booking.id,
        amount: new Prisma.Decimal(advDec.toFixed(2)),
        paymentMode: payMode,
        paymentType: "ADVANCE",
        voucherNumber,
        idempotencyKey: idemKey ? String(idemKey) : undefined,
        notes: payload.notes ? String(payload.notes).trim() : undefined,
        createdById: ctx.userId,
      },
    });
  }

  return booking;
}

export async function createRepairInTransaction(
  tx: Prisma.TransactionClient,
  ctx: RepairsActorContext,
  payload: Record<string, any>
) {
  const anyTx = tx as any;
  const businessId = ctx.businessId;
  assertCustomerCustodyOnly(payload);

  const customerName = String(payload.customerName || "").trim();
  const ornamentName = String(payload.ornamentDescription || payload.ornamentName || "").trim();
  if (!customerName || !ornamentName) {
    throw new RepairBookingValidationError("customerName and ornamentDescription are required.");
  }

  const grossWtDec = toWeightDecimal(payload.intakeGrossWeight, "intakeGrossWeight", true);
  const estChargesDec = toMoneyDecimal(payload.estimatedCharges ?? payload.estimatedCost ?? 0, "estimatedCharges");
  const repAdvDec = toMoneyDecimal(payload.advancePaid ?? 0, "Repair advance paid");
  const payMode = String(payload.paymentMode || "Cash").trim();
  const idemKey = payload.idempotencyKey;

  if (idemKey && repAdvDec.gt(0)) {
    await assertNoDuplicateIdempotencyKey(anyTx, businessId, idemKey, "repair advance");
  }

  const customerId = await resolveLinkedCustomerId(
    anyTx,
    businessId,
    payload.customerId,
    payload.customerPhone
  );

  const repairNumber =
    payload.repairNumber || (await allocateFySequenceNumber(tx, businessId, "REP"));

  const conditionNotes = String(payload.conditionNotes || payload.problemDescription || "").trim();
  const agreedServices =
    payload.agreedServices !== undefined && payload.agreedServices !== null
      ? String(payload.agreedServices).trim()
      : null;
  const intakePhotos = normalizeIntakePhotos(payload.intakePhotos ?? payload.intakePhotosJson);

  const repair = await tx.repairJob.create({
    data: {
      businessId,
      customerId,
      repairNumber,
      customerName,
      customerPhone: String(payload.customerPhone || "").trim(),
      ornamentName,
      intakeGrossWeight: new Prisma.Decimal(grossWtDec.toFixed(3)),
      problemDescription: String(payload.problemDescription || conditionNotes || ornamentName).trim(),
      conditionNotes: conditionNotes || null,
      agreedServices: agreedServices || null,
      intakePhotosJson: intakePhotos.length > 0 ? (intakePhotos as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      estimatedCost: new Prisma.Decimal(estChargesDec.toFixed(2)),
      advancePaid: new Prisma.Decimal(repAdvDec.toFixed(2)),
      deliveryPromiseDate: new Date(payload.expectedDeliveryDate || payload.deliveryPromiseDate || Date.now() + 3 * 86400000),
      status: "received",
    },
  });

  if (repAdvDec.gt(0)) {
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
    const cashAcct = resolveCashBankAccountCode(payMode);
    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Repair Job Advance (${repairNumber}) from ${customerName}`,
      date: new Date(),
      branchId: ctx.branchId ?? null,
      transactionType: "REPAIR_ADVANCE",
      idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
      createdById: ctx.userId,
      lines: [
        { accountCode: cashAcct, debit: repAdvDec, credit: 0 },
        { accountCode: "2030", debit: 0, credit: repAdvDec },
      ],
    });

    await anyTx.servicePayment.create({
      data: {
        businessId,
        entityType: "REPAIR",
        repairJobId: repair.id,
        amount: new Prisma.Decimal(repAdvDec.toFixed(2)),
        paymentMode: payMode,
        paymentType: "ADVANCE",
        voucherNumber,
        idempotencyKey: idemKey ? String(idemKey) : undefined,
        createdById: ctx.userId,
      },
    });
  }

  await recordMetalMovementInTx(tx, {
    businessId,
    branchId: ctx.branchId ?? null,
    custodyLocation: "REPAIR_BENCH",
    ownershipType: "CUSTOMER_OWNED",
    metal: "GOLD",
    purityKey: "22K",
    grossWeightDelta: grossWtDec,
    netWeightDelta: grossWtDec,
    fineWeightDelta: grossWtDec,
    movementKind: "REPAIR_IN",
    sourceType: "REPAIR",
    sourceId: repair.id,
    actorId: ctx.userId ?? null,
    notes: `Customer repair ornament received (${repairNumber}: ${ornamentName})`,
  });

  return repair;
}

export async function cancelBookingInTransaction(
  tx: Prisma.TransactionClient,
  ctx: RepairsActorContext,
  input: Record<string, any>
) {
  const anyTx = tx as any;
  const businessId = ctx.businessId;
  const id = String(input.id || "").trim();
  if (!id) throw new RepairBookingValidationError("Booking id is required.");

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "custom_booking_orders" WHERE id = ${id} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const existing = await tx.customBookingOrder.findFirst({
    where: { id, businessId },
  });
  if (!existing) {
    throw new RecordNotFoundError("Booking order not found.");
  }

  assertValidBookingTransition(existing.status, "cancelled");
  assertBookingRedeemable(existing);

  const advPaid = new Decimal(existing.advanceAmountPaid.toString()).toDecimalPlaces(2);
  const alreadyRefunded = new Decimal((existing.refundedAmount ?? 0).toString()).toDecimalPlaces(2);
  const maxRefundable = Decimal.max(0, advPaid.minus(alreadyRefunded)).toDecimalPlaces(2);

  const refundDec =
    input.refundAmount !== undefined && input.refundAmount !== null
      ? toMoneyDecimal(input.refundAmount, "refundAmount")
      : maxRefundable;

  if (refundDec.gt(maxRefundable)) {
    throw new RepairBookingValidationError(
      `Refund amount ₹${refundDec.toFixed(2)} exceeds refundable advance ₹${maxRefundable.toFixed(2)}.`
    );
  }

  const cancelReason =
    String(input.cancelReason || input.reason || "").trim() || "Cancelled by showroom";
  const refundMode = String(input.refundMode || input.paymentMode || "Cash").trim();
  const idemKey = input.idempotencyKey;

  if (idemKey && refundDec.gt(0)) {
    await assertNoDuplicateIdempotencyKey(anyTx, businessId, idemKey, "booking refund");
  }

  if (refundDec.gt(0)) {
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
    const cashAcct = resolveCashBankAccountCode(refundMode);

    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Booking Cancellation Refund (${existing.orderNumber}) — ${cancelReason}`,
      date: new Date(),
      branchId: ctx.branchId ?? null,
      transactionType: "BOOKING_REFUND",
      idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
      createdById: ctx.userId,
      lines: [
        { accountCode: "2030", debit: refundDec, credit: 0 },
        { accountCode: cashAcct, debit: 0, credit: refundDec },
      ],
    });

    await anyTx.servicePayment.create({
      data: {
        businessId,
        entityType: "BOOKING",
        bookingOrderId: existing.id,
        amount: new Prisma.Decimal(refundDec.toFixed(2)),
        paymentMode: refundMode,
        paymentType: "REFUND",
        voucherNumber,
        idempotencyKey: idemKey ? String(idemKey) : undefined,
        notes: `Cancellation refund: ${cancelReason}`,
        createdById: ctx.userId,
      },
    });
  }

  return tx.customBookingOrder.update({
    where: { id: existing.id },
    data: {
      status: "cancelled",
      cancelledAt: new Date(),
      cancelReason,
      refundedAmount: new Prisma.Decimal(alreadyRefunded.plus(refundDec).toFixed(2)),
    },
  });
}

export async function cancelRepairInTransaction(
  tx: Prisma.TransactionClient,
  ctx: RepairsActorContext,
  input: Record<string, any>
) {
  const anyTx = tx as any;
  const businessId = ctx.businessId;
  const id = String(input.id || "").trim();
  if (!id) throw new RepairBookingValidationError("Repair id is required.");

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "repair_jobs" WHERE id = ${id} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const existing = await tx.repairJob.findFirst({
    where: { id, businessId },
  });
  if (!existing) {
    throw new RecordNotFoundError("Repair record not found.");
  }

  assertValidRepairTransition(existing.status, "cancelled");

  const advPaid = new Decimal(existing.advancePaid.toString()).toDecimalPlaces(2);
  const refundDec =
    input.refundAmount !== undefined && input.refundAmount !== null
      ? toMoneyDecimal(input.refundAmount, "refundAmount")
      : advPaid;

  if (refundDec.gt(advPaid)) {
    throw new RepairBookingValidationError(
      `Refund amount ₹${refundDec.toFixed(2)} exceeds repair advance ₹${advPaid.toFixed(2)}.`
    );
  }

  const cancelReason =
    String(input.cancelReason || input.reason || "").trim() || "Cancelled by showroom";
  const refundMode = String(input.refundMode || input.paymentMode || "Cash").trim();
  const idemKey = input.idempotencyKey;

  if (idemKey && refundDec.gt(0)) {
    await assertNoDuplicateIdempotencyKey(anyTx, businessId, idemKey, "repair refund");
  }

  if (refundDec.gt(0)) {
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
    const cashAcct = resolveCashBankAccountCode(refundMode);

    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Repair Cancellation Refund (${existing.repairNumber}) — ${cancelReason}`,
      date: new Date(),
      branchId: ctx.branchId ?? null,
      transactionType: "REPAIR_REFUND",
      idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
      createdById: ctx.userId,
      lines: [
        { accountCode: "2030", debit: refundDec, credit: 0 },
        { accountCode: cashAcct, debit: 0, credit: refundDec },
      ],
    });

    await anyTx.servicePayment.create({
      data: {
        businessId,
        entityType: "REPAIR",
        repairJobId: existing.id,
        amount: new Prisma.Decimal(refundDec.toFixed(2)),
        paymentMode: refundMode,
        paymentType: "REFUND",
        voucherNumber,
        idempotencyKey: idemKey ? String(idemKey) : undefined,
        notes: `Cancellation refund: ${cancelReason}`,
        createdById: ctx.userId,
      },
    });
  }

  const updated = await tx.repairJob.update({
    where: { id: existing.id },
    data: {
      status: "cancelled",
    },
  });

  await recordMetalMovementInTx(tx, {
    businessId,
    branchId: ctx.branchId ?? null,
    custodyLocation: "REPAIR_BENCH",
    ownershipType: "CUSTOMER_OWNED",
    metal: "GOLD",
    purityKey: "22K",
    grossWeightDelta: -Number(existing.intakeGrossWeight || 0),
    netWeightDelta: -Number(existing.intakeGrossWeight || 0),
    fineWeightDelta: -Number(existing.intakeGrossWeight || 0),
    movementKind: "REPAIR_DELIVER",
    sourceType: "REPAIR",
    sourceId: existing.id,
    actorId: ctx.userId ?? null,
    notes: `Repair cancelled & customer ornament returned (${existing.repairNumber})`,
  });

  return { repair: updated, cancelReason };
}

export async function updateBookingInTransaction(
  tx: Prisma.TransactionClient,
  ctx: RepairsActorContext,
  input: Record<string, any>
) {
  const anyTx = tx as any;
  const businessId = ctx.businessId;
  const action = String(input.action || "update_booking");
  const id = String(input.id || "").trim();
  if (!id) throw new RepairBookingValidationError("Booking id is required.");

  if (action === "cancel_booking" || input.status === "cancelled") {
    return cancelBookingInTransaction(tx, ctx, input);
  }

  const paidDec = toMoneyDecimal(input.paymentAmount ?? 0, "paymentAmount");
  const payMode = String(input.paymentMode || "Cash").trim();
  const idemKey = input.idempotencyKey;

  if (idemKey && paidDec.gt(0)) {
    await assertNoDuplicateIdempotencyKey(anyTx, businessId, idemKey, "booking payment");
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "custom_booking_orders" WHERE id = ${id} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const existing = await tx.customBookingOrder.findFirst({
    where: { id, businessId },
  });
  if (!existing) {
    throw new RecordNotFoundError("Booking order not found.");
  }

  // Always block duplicate redemption or modifications on terminal/cancelled/invoiced bookings
  assertBookingRedeemable(existing);
  if (isBookingTerminalStatus(existing.status)) {
    throw new StateTransitionError(
      `Booking ${existing.orderNumber} is '${existing.status}' and cannot be modified.`
    );
  }

  if (action === "record_booking_deposit" && paidDec.lte(0)) {
    throw new RepairBookingValidationError("Deposit paymentAmount must be greater than ₹0.00.");
  }

  if (action === "redeem_booking") {
    const heldAdvance = Decimal.max(
      0,
      new Decimal(existing.advanceAmountPaid.toString()).minus(
        new Decimal((existing.refundedAmount ?? 0).toString())
      )
    ).toDecimalPlaces(2);
    const redeemAdvance =
      input.redeemAmount !== undefined && input.redeemAmount !== null
        ? toMoneyDecimal(input.redeemAmount, "redeemAmount")
        : heldAdvance;
    if (redeemAdvance.gt(heldAdvance)) {
      throw new RepairBookingValidationError(
        `Redemption advance ₹${redeemAdvance.toFixed(2)} exceeds available booking deposit ₹${heldAdvance.toFixed(2)}.`
      );
    }

    const totalRevenue = paidDec.plus(redeemAdvance).toDecimalPlaces(2);
    if (totalRevenue.gt(0)) {
      const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
      const cashAcct = resolveCashBankAccountCode(payMode);
      const lines: JournalLineInput[] = [];
      if (paidDec.gt(0)) lines.push({ accountCode: cashAcct, debit: paidDec, credit: 0 });
      if (redeemAdvance.gt(0)) lines.push({ accountCode: "2030", debit: redeemAdvance, credit: 0 });
      lines.push({ accountCode: "3020", debit: 0, credit: totalRevenue });

      await postBalancedJournalEntry(tx, businessId, {
        voucherNumber,
        description: `Custom Booking Redemption (${existing.orderNumber})`,
        date: new Date(),
        branchId: ctx.branchId ?? null,
        transactionType: "BOOKING_SETTLEMENT",
        idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
        createdById: ctx.userId,
        lines,
      });

      if (paidDec.gt(0)) {
        await anyTx.servicePayment.create({
          data: {
            businessId,
            entityType: "BOOKING",
            bookingOrderId: existing.id,
            amount: new Prisma.Decimal(paidDec.toFixed(2)),
            paymentMode: payMode,
            paymentType: "FINAL",
            voucherNumber,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            notes: input.finalInvoiceId ? `Settled against Invoice ${input.finalInvoiceId}` : undefined,
            createdById: ctx.userId,
          },
        });
      }
    }

    return tx.customBookingOrder.update({
      where: { id: existing.id },
      data: {
        status: "delivered",
        ...(input.finalInvoiceId ? { finalInvoiceId: String(input.finalInvoiceId) } : {}),
      },
    });
  }

  let targetStatus: string | undefined;
  if (input.status !== undefined && input.status !== null && String(input.status).trim() !== "") {
    const checked = assertValidBookingTransition(existing.status, String(input.status));
    targetStatus = checked.toStage;
  }

  const updateData: Record<string, any> = {};
  if (targetStatus) {
    updateData.status = targetStatus;
  }

  if (
    input.pricingPolicy !== undefined ||
    input.agreedRateMode !== undefined ||
    input.lockedGoldRatePer10g !== undefined ||
    input.fixedGoldRate !== undefined
  ) {
    const policy = resolveBookingPricingPolicy({
      pricingPolicy: input.pricingPolicy ?? existing.pricingPolicy,
      agreedRateMode: input.agreedRateMode,
      lockedGoldRatePer10g:
        input.lockedGoldRatePer10g !== undefined
          ? input.lockedGoldRatePer10g
          : input.fixedGoldRate !== undefined
          ? input.fixedGoldRate
          : existing.lockedGoldRatePer10g?.toString(),
    });
    updateData.pricingPolicy = policy.pricingPolicy;
    updateData.lockedGoldRatePer10g =
      policy.lockedGoldRatePer10g !== null
        ? new Prisma.Decimal(policy.lockedGoldRatePer10g.toFixed(2))
        : null;
  }

  if (input.estimatedTotal !== undefined || input.estimatedTotalAmount !== undefined) {
    const estDec = toMoneyDecimal(
      input.estimatedTotal ?? input.estimatedTotalAmount,
      "estimatedTotal"
    );
    updateData.estimatedTotalAmount = new Prisma.Decimal(estDec.toFixed(2));
  }

  if (input.targetWeightGrams !== undefined || input.targetGrossWeight !== undefined) {
    const wtDec = toWeightDecimal(
      input.targetWeightGrams ?? input.targetGrossWeight,
      "targetGrossWeight"
    );
    updateData.targetGrossWeight = new Prisma.Decimal(wtDec.toFixed(3));
  }

  if (input.dueDate !== undefined || input.deliveryPromiseDate !== undefined) {
    updateData.deliveryPromiseDate = new Date(input.dueDate ?? input.deliveryPromiseDate);
  }

  if (input.finalInvoiceId !== undefined) {
    updateData.finalInvoiceId = input.finalInvoiceId ? String(input.finalInvoiceId) : null;
  }

  if (targetStatus === "delivered") {
    const heldAdvance = Decimal.max(
      0,
      new Decimal(existing.advanceAmountPaid.toString()).minus(
        new Decimal((existing.refundedAmount ?? 0).toString())
      )
    ).toDecimalPlaces(2);
    const totalRevenue = paidDec.plus(heldAdvance).toDecimalPlaces(2);

    if (totalRevenue.gt(0)) {
      const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
      const cashAcct = resolveCashBankAccountCode(payMode);
      const lines: JournalLineInput[] = [];
      if (paidDec.gt(0)) lines.push({ accountCode: cashAcct, debit: paidDec, credit: 0 });
      if (heldAdvance.gt(0)) lines.push({ accountCode: "2030", debit: heldAdvance, credit: 0 });
      lines.push({ accountCode: "3020", debit: 0, credit: totalRevenue });

      await postBalancedJournalEntry(tx, businessId, {
        voucherNumber,
        description: `Custom Booking Final Settlement (${existing.orderNumber})`,
        date: new Date(),
        branchId: ctx.branchId ?? null,
        transactionType: "BOOKING_SETTLEMENT",
        idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
        createdById: ctx.userId,
        lines,
      });

      if (paidDec.gt(0)) {
        await anyTx.servicePayment.create({
          data: {
            businessId,
            entityType: "BOOKING",
            bookingOrderId: existing.id,
            amount: new Prisma.Decimal(paidDec.toFixed(2)),
            paymentMode: payMode,
            paymentType: "FINAL",
            voucherNumber,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            createdById: ctx.userId,
          },
        });
      }
    }
  } else if (paidDec.gt(0)) {
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
    const cashAcct = resolveCashBankAccountCode(payMode);
    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Custom Booking Deposit (${existing.orderNumber})`,
      date: new Date(),
      branchId: ctx.branchId ?? null,
      transactionType: "BOOKING_ADVANCE",
      idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
      createdById: ctx.userId,
      lines: [
        { accountCode: cashAcct, debit: paidDec, credit: 0 },
        { accountCode: "2030", debit: 0, credit: paidDec },
      ],
    });

    await anyTx.servicePayment.create({
      data: {
        businessId,
        entityType: "BOOKING",
        bookingOrderId: existing.id,
        amount: new Prisma.Decimal(paidDec.toFixed(2)),
        paymentMode: payMode,
        paymentType: "ADVANCE",
        voucherNumber,
        idempotencyKey: idemKey ? String(idemKey) : undefined,
        createdById: ctx.userId,
      },
    });

    updateData.advanceAmountPaid = { increment: new Prisma.Decimal(paidDec.toFixed(2)) };
  }

  return tx.customBookingOrder.update({
    where: { id: existing.id },
    data: updateData,
  });
}

export async function updateRepairInTransaction(
  tx: Prisma.TransactionClient,
  ctx: RepairsActorContext,
  input: Record<string, any>
) {
  const anyTx = tx as any;
  const businessId = ctx.businessId;
  const action = String(input.action || "update_repair");
  const id = String(input.id || input.repairId || "").trim();
  if (!id) throw new RepairBookingValidationError("Repair id is required.");

  assertCustomerCustodyOnly(input);

  if (action === "cancel_repair" || input.status === "cancelled") {
    return cancelRepairInTransaction(tx, ctx, { ...input, id });
  }

  const paidDec = toMoneyDecimal(input.paymentAmount ?? 0, "paymentAmount");
  const payMode = String(input.paymentMode || "Cash").trim();
  const idemKey = input.idempotencyKey;

  if (idemKey && paidDec.gt(0)) {
    await assertNoDuplicateIdempotencyKey(anyTx, businessId, idemKey, "repair settlement");
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "repair_jobs" WHERE id = ${id} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const existing = await tx.repairJob.findFirst({
    where: { id, businessId },
  });
  if (!existing) {
    throw new RecordNotFoundError("Repair record not found.");
  }

  if (isRepairTerminalStatus(existing.status)) {
    throw new StateTransitionError(
      `Repair job ${existing.repairNumber} is already '${existing.status}' and cannot be reopened or modified.`
    );
  }

  if (action === "record_repair_deposit" && paidDec.lte(0)) {
    throw new RepairBookingValidationError("Deposit paymentAmount must be greater than ₹0.00.");
  }

  let persistedStatus: string | undefined;
  let toStage: string | undefined;
  if (input.status !== undefined && input.status !== null && String(input.status).trim() !== "") {
    const checked = assertValidRepairTransition(existing.status, String(input.status));
    persistedStatus = checked.persistedStatus;
    toStage = checked.toStage;
  }

  const updateData: Record<string, any> = {};
  if (persistedStatus) {
    updateData.status = persistedStatus;
  }
  if (input.finalCharges !== undefined || input.finalCost !== undefined) {
    const finalDec = toMoneyDecimal(input.finalCharges ?? input.finalCost, "finalCharges");
    updateData.finalCost = new Prisma.Decimal(finalDec.toFixed(2));
  }
  if (input.conditionNotes !== undefined) {
    updateData.conditionNotes = input.conditionNotes ? String(input.conditionNotes).trim() : null;
  }
  if (input.agreedServices !== undefined) {
    updateData.agreedServices = input.agreedServices ? String(input.agreedServices).trim() : null;
  }
  if (input.intakePhotos !== undefined || input.intakePhotosJson !== undefined) {
    const photos = normalizeIntakePhotos(input.intakePhotos ?? input.intakePhotosJson);
    updateData.intakePhotosJson =
      photos.length > 0 ? (photos as unknown as Prisma.InputJsonValue) : Prisma.JsonNull;
  }
  if (input.expectedDeliveryDate !== undefined || input.deliveryPromiseDate !== undefined) {
    updateData.deliveryPromiseDate = new Date(
      input.expectedDeliveryDate ?? input.deliveryPromiseDate
    );
  }

  if (toStage === "delivered") {
    updateData.deliveredAt = new Date();
    const advToSettle = new Decimal(existing.advancePaid.toString()).toDecimalPlaces(2);
    const totalRevenue = paidDec.plus(advToSettle).toDecimalPlaces(2);

    if (totalRevenue.gt(0)) {
      const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
      const cashAcct = resolveCashBankAccountCode(payMode);
      const lines: JournalLineInput[] = [];
      if (paidDec.gt(0)) lines.push({ accountCode: cashAcct, debit: paidDec, credit: 0 });
      if (advToSettle.gt(0)) lines.push({ accountCode: "2030", debit: advToSettle, credit: 0 });
      lines.push({ accountCode: "3020", debit: 0, credit: totalRevenue });

      await postBalancedJournalEntry(tx, businessId, {
        voucherNumber,
        description: `Repair Settlement (${existing.repairNumber}) for ${existing.customerName}`,
        date: new Date(),
        branchId: ctx.branchId ?? null,
        transactionType: "REPAIR_SETTLEMENT",
        idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
        createdById: ctx.userId,
        lines,
      });

      if (paidDec.gt(0)) {
        await anyTx.servicePayment.create({
          data: {
            businessId,
            entityType: "REPAIR",
            repairJobId: existing.id,
            amount: new Prisma.Decimal(paidDec.toFixed(2)),
            paymentMode: payMode,
            paymentType: "FINAL",
            voucherNumber,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            createdById: ctx.userId,
          },
        });
      }
    }
  } else if (paidDec.gt(0)) {
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
    const cashAcct = resolveCashBankAccountCode(payMode);

    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Repair Job Deposit (${existing.repairNumber}) from ${existing.customerName}`,
      date: new Date(),
      branchId: ctx.branchId ?? null,
      transactionType: "REPAIR_ADVANCE",
      idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
      createdById: ctx.userId,
      lines: [
        { accountCode: cashAcct, debit: paidDec, credit: 0 },
        { accountCode: "2030", debit: 0, credit: paidDec },
      ],
    });

    await anyTx.servicePayment.create({
      data: {
        businessId,
        entityType: "REPAIR",
        repairJobId: existing.id,
        amount: new Prisma.Decimal(paidDec.toFixed(2)),
        paymentMode: payMode,
        paymentType: "ADVANCE",
        voucherNumber,
        idempotencyKey: idemKey ? String(idemKey) : undefined,
        createdById: ctx.userId,
      },
    });

    updateData.advancePaid = { increment: new Prisma.Decimal(paidDec.toFixed(2)) };
  }

  const repair = await tx.repairJob.update({
    where: { id: existing.id },
    data: updateData as any,
  });

  if (toStage === "delivered" && existing.status !== "delivered") {
    await recordMetalMovementInTx(tx, {
      businessId,
      branchId: ctx.branchId ?? null,
      custodyLocation: "REPAIR_BENCH",
      ownershipType: "CUSTOMER_OWNED",
      metal: "GOLD",
      purityKey: "22K",
      grossWeightDelta: -Number(existing.intakeGrossWeight || 0),
      netWeightDelta: -Number(existing.intakeGrossWeight || 0),
      fineWeightDelta: -Number(existing.intakeGrossWeight || 0),
      movementKind: "REPAIR_DELIVER",
      sourceType: "REPAIR",
      sourceId: existing.id,
      actorId: ctx.userId ?? null,
      notes: `Repair delivered to customer (${existing.repairNumber})`,
    });
  }

  return { repair };
}

export {
  RepairBookingValidationError,
  StateTransitionError,
  DuplicateRedemptionError,
};
