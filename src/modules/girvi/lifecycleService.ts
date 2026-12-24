import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { mapDbGirviLoan } from "@/lib/prismaMappers";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import { recordMetalMovementInTx } from "@/lib/metal/custodyService";
import {
  computeGirviAccrual,
  GirviPolicyError,
  normalizeInterestPolicy,
  toLegacyInterestType,
} from "./interestPolicy";
import type { GirviInterestPolicy, GirviLoan, GirviPaymentRecord } from "./types";

export class GirviValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GirviValidationError";
  }
}

export class GirviPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GirviPermissionError";
  }
}

export class GirviNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GirviNotFoundError";
  }
}

export class GirviConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GirviConflictError";
  }
}

export interface GirviActorSession {
  id?: string;
  businessId: string;
  branchId?: string | null;
  role?: string;
}

export interface ValidatedOrnamentRow {
  name: string;
  metal: "GOLD" | "SILVER";
  purity: string;
  grossWeight: Prisma.Decimal;
  netWeight: Prisma.Decimal;
}

export interface ValidatedCreateGirviPayload {
  loanNumber?: string;
  packetNumber?: string;
  safeLocation: string;
  customerName: string;
  customerPhone: string;
  customerCity: string;
  customerAddress: string;
  principalDec: Decimal;
  monthlyInterestRateDec: Decimal;
  interestPolicy: GirviInterestPolicy;
  durationMonths: number;
  paymentMode: string;
  notes?: string;
  idempotencyKey?: string;
  ornamentRows: ValidatedOrnamentRow[];
}

function parseDecimalStrict(raw: unknown, fieldName: string, places = 2): Decimal {
  if (raw === null || raw === undefined || raw === "") {
    throw new GirviValidationError(`VALIDATION_ERROR: ${fieldName} is required.`);
  }
  let d: Decimal;
  try {
    d = new Decimal(String(raw));
  } catch {
    throw new GirviValidationError(`VALIDATION_ERROR: ${fieldName} must be a valid number.`);
  }
  if (!d.isFinite()) {
    throw new GirviValidationError(`VALIDATION_ERROR: ${fieldName} must be a finite number.`);
  }
  return d.toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
}

function parseOptionalDecimal(raw: unknown, fieldName: string, places = 2): Decimal {
  if (raw === null || raw === undefined || raw === "") {
    return new Decimal(0);
  }
  return parseDecimalStrict(raw, fieldName, places);
}

export function validateCreateGirviPayload(body: any): ValidatedCreateGirviPayload {
  if (!body || typeof body !== "object") {
    throw new GirviValidationError("VALIDATION_ERROR: Request body must be a JSON object.");
  }

  const customerName = String(body.customerName ?? "").trim();
  const customerPhone = String(body.customerPhone ?? "").trim();
  if (!customerName || !customerPhone) {
    throw new GirviValidationError(
      "VALIDATION_ERROR: customerName and customerPhone are required."
    );
  }
  if (customerName.length > 100) {
    throw new GirviValidationError("VALIDATION_ERROR: customerName cannot exceed 100 characters.");
  }
  if (customerPhone.length > 20) {
    throw new GirviValidationError("VALIDATION_ERROR: customerPhone cannot exceed 20 characters.");
  }

  let packetNumber: string | undefined;
  if (body.packetNumber !== undefined && body.packetNumber !== null) {
    const trimmedPkt = String(body.packetNumber).trim();
    if (!trimmedPkt) {
      throw new GirviValidationError("VALIDATION_ERROR: packetNumber cannot be blank when provided.");
    }
    if (trimmedPkt.length > 50) {
      throw new GirviValidationError("VALIDATION_ERROR: packetNumber cannot exceed 50 characters.");
    }
    packetNumber = trimmedPkt;
  }

  let safeLocation = "Vault Tijori #1";
  if (body.safeLocation !== undefined && body.safeLocation !== null) {
    const trimmedLoc = String(body.safeLocation).trim();
    if (!trimmedLoc) {
      throw new GirviValidationError("VALIDATION_ERROR: safeLocation cannot be blank.");
    }
    if (trimmedLoc.length > 50) {
      throw new GirviValidationError("VALIDATION_ERROR: safeLocation cannot exceed 50 characters.");
    }
    safeLocation = trimmedLoc;
  }

  let loanNumber: string | undefined;
  if (body.loanNumber !== undefined && body.loanNumber !== null && String(body.loanNumber).trim()) {
    const trimmedLoan = String(body.loanNumber).trim();
    if (trimmedLoan.length > 50) {
      throw new GirviValidationError("VALIDATION_ERROR: loanNumber cannot exceed 50 characters.");
    }
    loanNumber = trimmedLoan;
  }

  const rawOrnamentsList =
    body.pledgedOrnaments !== undefined
      ? body.pledgedOrnaments
      : body.ornaments !== undefined
      ? body.ornaments
      : null;

  let ornamentInputs: any[] = [];
  if (rawOrnamentsList !== null) {
    if (!Array.isArray(rawOrnamentsList) || rawOrnamentsList.length === 0) {
      throw new GirviValidationError(
        "VALIDATION_ERROR: pledgedOrnaments/ornaments must be a non-empty array."
      );
    }
    ornamentInputs = rawOrnamentsList;
  } else if (body.ornamentName) {
    ornamentInputs = [
      {
        name: body.ornamentName,
        metal: body.metal ?? "GOLD",
        purity: body.purity ?? "22K",
        grossWeight: body.grossWeight,
        netWeight: body.netWeight ?? body.grossWeight,
      },
    ];
  } else {
    throw new GirviValidationError(
      "VALIDATION_ERROR: At least one pledged ornament (pledgedOrnaments or ornamentName) is required."
    );
  }

  const ornamentRows: ValidatedOrnamentRow[] = ornamentInputs.map((o: any, idx: number) => {
    const label = `ornament[${idx}]`;
    const name = String(o?.name ?? "").trim();
    if (!name || name.length > 100) {
      throw new GirviValidationError(
        `VALIDATION_ERROR: ${label}.name is required and must be <= 100 characters.`
      );
    }

    const metalRaw = String(o?.metal ?? "").trim().toUpperCase();
    if (metalRaw !== "GOLD" && metalRaw !== "SILVER") {
      throw new GirviValidationError(
        `VALIDATION_ERROR: ${label}.metal must be 'GOLD' or 'SILVER' (received '${o?.metal}').`
      );
    }

    const purity = String(o?.purity ?? "").trim();
    if (!purity || purity.length > 10) {
      throw new GirviValidationError(
        `VALIDATION_ERROR: ${label}.purity is required and must be <= 10 characters.`
      );
    }

    const grossDec = parseDecimalStrict(o?.grossWeight, `${label}.grossWeight`, 3);
    if (grossDec.lte(0)) {
      throw new GirviValidationError(
        `VALIDATION_ERROR: ${label}.grossWeight must be greater than 0.000g.`
      );
    }

    const netDec =
      o?.netWeight === undefined || o?.netWeight === null || o?.netWeight === ""
        ? grossDec
        : parseDecimalStrict(o.netWeight, `${label}.netWeight`, 3);

    if (netDec.lte(0)) {
      throw new GirviValidationError(
        `VALIDATION_ERROR: ${label}.netWeight must be greater than 0.000g.`
      );
    }
    if (netDec.gt(grossDec)) {
      throw new GirviValidationError(
        `VALIDATION_ERROR: ${label}.netWeight (${netDec.toFixed(3)}g) cannot exceed grossWeight (${grossDec.toFixed(3)}g).`
      );
    }

    return {
      name,
      metal: metalRaw as "GOLD" | "SILVER",
      purity,
      grossWeight: new Prisma.Decimal(grossDec.toFixed(3)),
      netWeight: new Prisma.Decimal(netDec.toFixed(3)),
    };
  });

  const principalDec = parseDecimalStrict(body.principalAmount, "principalAmount", 2);
  if (principalDec.lte(0)) {
    throw new GirviValidationError(
      "VALIDATION_ERROR: principalAmount must be greater than ₹0.00."
    );
  }

  const rateRaw = body.monthlyInterestRate ?? 1.5;
  const monthlyInterestRateDec = parseDecimalStrict(rateRaw, "monthlyInterestRate", 2);
  if (monthlyInterestRateDec.lt(0) || monthlyInterestRateDec.gt(100)) {
    throw new GirviValidationError(
      "VALIDATION_ERROR: monthlyInterestRate must be between 0 and 100."
    );
  }

  let interestPolicy: GirviInterestPolicy;
  try {
    interestPolicy = normalizeInterestPolicy(body.interestPolicy, body.interestType);
  } catch (err) {
    if (err instanceof GirviPolicyError) {
      throw new GirviValidationError(err.message);
    }
    throw err;
  }

  const durationNum = Number(body.durationMonths ?? 6);
  if (!Number.isInteger(durationNum) || durationNum < 1 || durationNum > 120) {
    throw new GirviValidationError(
      "VALIDATION_ERROR: durationMonths must be an integer between 1 and 120."
    );
  }

  const customerCity = String(body.customerCity ?? "Jaipur").trim().slice(0, 50) || "Jaipur";
  const customerAddress = String(body.customerAddress ?? "").trim();
  const paymentMode = String(body.paymentMode ?? "Cash").trim().slice(0, 30) || "Cash";
  const notes = body.notes ? String(body.notes).trim() : undefined;
  const idempotencyKey = body.idempotencyKey
    ? String(body.idempotencyKey).trim().slice(0, 100)
    : undefined;

  return {
    loanNumber,
    packetNumber,
    safeLocation,
    customerName,
    customerPhone,
    customerCity,
    customerAddress,
    principalDec,
    monthlyInterestRateDec,
    interestPolicy,
    durationMonths: durationNum,
    paymentMode,
    notes,
    idempotencyKey,
    ornamentRows,
  };
}

export async function createGirviLoanInTx(
  tx: Prisma.TransactionClient,
  session: GirviActorSession,
  body: any,
  options?: { now?: Date }
) {
  const businessId = session.businessId;
  const validated = validateCreateGirviPayload(body);
  const anyTx = tx as any;

  if (validated.idempotencyKey) {
    const dup = await anyTx.girviLoan.findFirst({
      where: { businessId, idempotencyKey: validated.idempotencyKey },
    });
    if (dup) {
      throw new GirviConflictError(
        "DUPLICATE_SUBMISSION: This Girvi loan disbursement key was already processed."
      );
    }
  }

  if (validated.packetNumber) {
    const activePacket = await anyTx.girviLoan.findFirst({
      where: {
        businessId,
        packetNumber: validated.packetNumber,
        status: "ACTIVE",
      },
    });
    if (activePacket) {
      throw new GirviConflictError(
        `CONFLICT_PACKET_IN_USE: Packet identifier '${validated.packetNumber}' is already sealed under active loan ${activePacket.loanNumber}.`
      );
    }
  }

  const startDate = options?.now ? new Date(options.now) : new Date();
  const dueDate = new Date(startDate);
  dueDate.setMonth(dueDate.getMonth() + validated.durationMonths);

  const generatedLoanNo =
    validated.loanNumber || (await allocateFySequenceNumber(tx, businessId, "GL", startDate));
  const generatedPacketNo =
    validated.packetNumber || `PKT-${generatedLoanNo.replace(/[^A-Z0-9-]/gi, "")}`;
  const voucherNumber = await allocateFySequenceNumber(tx, businessId, "GRV", startDate);
  const cashAcct = resolveCashBankAccountCode(validated.paymentMode);

  await postBalancedJournalEntry(tx, businessId, {
    voucherNumber,
    description: `Girvi Loan Disbursement (${generatedLoanNo}) to ${validated.customerName} via ${validated.paymentMode}`,
    date: startDate,
    branchId: session.branchId ?? null,
    transactionType: "GIRVI_DISBURSAL",
    idempotencyKey: validated.idempotencyKey
      ? `grv-jv:${validated.idempotencyKey}`
      : undefined,
    createdById: session.id,
    lines: [
      { accountCode: "1060", debit: validated.principalDec, credit: 0 },
      { accountCode: cashAcct, debit: 0, credit: validated.principalDec },
    ],
  });

  const createdLoan = await anyTx.girviLoan.create({
    data: {
      businessId,
      loanNumber: generatedLoanNo,
      packetNumber: generatedPacketNo,
      safeLocation: validated.safeLocation,
      customerName: validated.customerName,
      customerPhone: validated.customerPhone,
      customerCity: validated.customerCity,
      customerAddress: validated.customerAddress,
      startDate,
      dueDate,
      principalAmount: new Prisma.Decimal(validated.principalDec.toFixed(2)),
      monthlyInterestRate: new Prisma.Decimal(validated.monthlyInterestRateDec.toFixed(2)),
      interestPolicy: validated.interestPolicy,
      durationMonths: validated.durationMonths,
      status: "ACTIVE",
      notes: validated.notes,
      idempotencyKey: validated.idempotencyKey,
      voucherNumber,
      createdById: session.id ?? null,
      pledgedOrnaments: {
        create: validated.ornamentRows,
      },
    },
    include: { pledgedOrnaments: true, payments: true },
  });

  for (const orn of createdLoan.pledgedOrnaments || []) {
    await recordMetalMovementInTx(tx, {
      businessId,
      branchId: session.branchId ?? null,
      custodyLocation: "GIRVI_CUSTODY",
      ownershipType: "CUSTOMER_OWNED",
      metal: orn.metal,
      purityKey: orn.purity,
      grossWeightDelta: orn.grossWeight,
      netWeightDelta: orn.netWeight,
      movementKind: "GIRVI_PLEDGE_IN",
      sourceType: "GIRVI",
      sourceId: createdLoan.id,
      actorId: session.id ?? null,
      notes: `Customer ornament pledged under Girvi ${generatedLoanNo}: ${orn.name}`,
    });
  }

  return createdLoan;
}

export async function processGirviPaymentOrReleaseInTx(
  tx: Prisma.TransactionClient,
  session: GirviActorSession,
  body: any,
  options?: { asOfDate?: Date }
) {
  const businessId = session.businessId;
  const anyTx = tx as any;

  const loanId = body?.loanId ? String(body.loanId).trim() : undefined;
  const loanNumber = body?.loanNumber ? String(body.loanNumber).trim() : undefined;
  if (!loanId && !loanNumber) {
    throw new GirviValidationError("VALIDATION_ERROR: loanId or loanNumber is required.");
  }

  const rawAction = String(body?.action ?? "release").trim().toLowerCase();
  if (rawAction !== "release" && rawAction !== "partial_payment" && rawAction !== "repay") {
    throw new GirviValidationError(
      `VALIDATION_ERROR: Unsupported action '${body?.action}'. Allowed values are 'release' or 'partial_payment'.`
    );
  }
  const isReleaseAction = rawAction === "release";

  const intDec = parseOptionalDecimal(body?.interestPaid, "interestPaid", 2);
  const prinProvided =
    body?.principalPaid !== undefined && body?.principalPaid !== null && body?.principalPaid !== "";
  const prinDec = parseOptionalDecimal(body?.principalPaid, "principalPaid", 2);

  if (intDec.isNegative() || prinDec.isNegative()) {
    throw new GirviValidationError(
      "VALIDATION_ERROR: principalPaid and interestPaid cannot be negative."
    );
  }

  const paymentMode = String(body?.paymentMode ?? "Cash").trim().slice(0, 30) || "Cash";
  const idempotencyKey = body?.idempotencyKey
    ? String(body.idempotencyKey).trim().slice(0, 100)
    : undefined;
  const waiveInterest = Boolean(body?.waiveInterest || body?.interestWaived);
  const waiverReason = body?.waiverReason ? String(body.waiverReason).trim() : "";
  const notes = body?.notes ? String(body.notes).trim() : undefined;

  if (idempotencyKey) {
    const dup = await anyTx.girviPayment.findFirst({
      where: { businessId, idempotencyKey },
    });
    if (dup) {
      throw new GirviConflictError(
        "DUPLICATE_SUBMISSION: This Girvi repayment idempotencyKey was already processed."
      );
    }
  }

  const targetLookup = loanId
    ? await anyTx.girviLoan.findFirst({ where: { id: loanId, businessId } })
    : await anyTx.girviLoan.findFirst({ where: { businessId, loanNumber } });

  if (!targetLookup) {
    throw new GirviNotFoundError("LOAN_NOT_FOUND: Girvi loan not found in your showroom.");
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "girvi_loans" WHERE id = ${targetLookup.id} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const existing = await anyTx.girviLoan.findFirst({
    where: { id: targetLookup.id, businessId },
  });
  if (!existing) {
    throw new GirviNotFoundError("LOAN_NOT_FOUND: Girvi loan not found in your showroom.");
  }
  if (existing.status !== "ACTIVE") {
    throw new GirviConflictError(
      `CONFLICT_LOAN_CLOSED: Girvi loan ${existing.loanNumber} is already '${existing.status}'.`
    );
  }

  const asOfDate = options?.asOfDate ? new Date(options.asOfDate) : new Date();
  const remainingPrincipal = Decimal.max(
    0,
    new Decimal(existing.principalAmount.toString()).minus(
      new Decimal(existing.principalRepaid.toString())
    )
  ).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const accrual = computeGirviAccrual(
    {
      principalAmount: existing.principalAmount,
      principalRepaid: existing.principalRepaid,
      monthlyInterestRate: existing.monthlyInterestRate,
      totalInterestPaid: existing.totalInterestPaid,
      startDate: existing.startDate,
      interestPolicy: existing.interestPolicy,
    },
    asOfDate
  );
  const unpaidInterestDec = new Decimal(accrual.unpaidInterest.toFixed(2));

  let effectivePrincipalPaid: Decimal;
  if (isReleaseAction) {
    effectivePrincipalPaid = prinProvided ? prinDec : remainingPrincipal;
    if (!effectivePrincipalPaid.equals(remainingPrincipal)) {
      throw new GirviValidationError(
        `VALIDATION_ERROR: Full remaining principal ₹${remainingPrincipal.toFixed(2)} must be settled before releasing pledge (received ₹${effectivePrincipalPaid.toFixed(2)}).`
      );
    }

    if (intDec.lt(unpaidInterestDec)) {
      if (!waiveInterest) {
        throw new GirviValidationError(
          `VALIDATION_ERROR: Full accrued interest ₹${unpaidInterestDec.toFixed(2)} must be settled or explicitly waived with authorization before marking loan RELEASED (received ₹${intDec.toFixed(2)}).`
        );
      }
      if (!waiverReason) {
        throw new GirviValidationError(
          "VALIDATION_ERROR: waiverReason is required when authorizing an interest waiver for Girvi release."
        );
      }
      const role = String(session.role || "").toUpperCase();
      if (role !== "OWNER" && role !== "ADMIN") {
        throw new GirviPermissionError(
          `Security Exception: Role '${session.role || "UNKNOWN"}' is not authorized to waive Girvi accrued interest. OWNER or ADMIN authorization required.`
        );
      }
    }
  } else {
    effectivePrincipalPaid = prinDec;
    if (effectivePrincipalPaid.gt(remainingPrincipal)) {
      throw new GirviValidationError(
        `VALIDATION_ERROR: Principal repayment ₹${effectivePrincipalPaid.toFixed(2)} exceeds remaining principal ₹${remainingPrincipal.toFixed(2)}.`
      );
    }
  }

  const totalCollected = effectivePrincipalPaid
    .plus(intDec)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  if (!isReleaseAction && totalCollected.lte(0)) {
    throw new GirviValidationError(
      "VALIDATION_ERROR: Partial payment requires positive principalPaid or interestPaid."
    );
  }

  const voucherNumber = totalCollected.gt(0)
    ? await allocateFySequenceNumber(tx, businessId, "GRV", asOfDate)
    : await allocateFySequenceNumber(tx, businessId, "GRV", asOfDate);
  const cashAcct = resolveCashBankAccountCode(paymentMode);

  if (totalCollected.gt(0)) {
    const jvLines: JournalLineInput[] = [
      { accountCode: cashAcct, debit: totalCollected, credit: 0 },
    ];
    if (effectivePrincipalPaid.gt(0)) {
      jvLines.push({ accountCode: "1060", debit: 0, credit: effectivePrincipalPaid });
    }
    if (intDec.gt(0)) {
      jvLines.push({ accountCode: "3030", debit: 0, credit: intDec });
    }

    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Girvi ${isReleaseAction ? "Full Release Settlement" : "Repayment Receipt"} (${existing.loanNumber}) from ${existing.customerName}`,
      date: asOfDate,
      branchId: session.branchId ?? null,
      transactionType: isReleaseAction ? "GIRVI_SETTLEMENT" : "GIRVI_REPAYMENT",
      idempotencyKey: idempotencyKey ? `grv-pay-jv:${idempotencyKey}` : undefined,
      createdById: session.id,
      lines: jvLines,
    });
  }

  const waiverAmount =
    isReleaseAction && waiveInterest && intDec.lt(unpaidInterestDec)
      ? unpaidInterestDec.minus(intDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0);

  const combinedNotes = [
    notes,
    waiverAmount.gt(0)
      ? `Interest Waived: ₹${waiverAmount.toFixed(2)} (Authorized by ${session.id || session.role || "OWNER"}: ${waiverReason})`
      : undefined,
  ]
    .filter(Boolean)
    .join(" | ");

  await anyTx.girviPayment.create({
    data: {
      businessId,
      girviLoanId: existing.id,
      action: isReleaseAction ? "release" : "repay",
      principalPaid: new Prisma.Decimal(effectivePrincipalPaid.toFixed(2)),
      interestPaid: new Prisma.Decimal(intDec.toFixed(2)),
      paymentMode,
      voucherNumber,
      idempotencyKey,
      paidAt: asOfDate,
      notes: combinedNotes || undefined,
      createdById: session.id ?? null,
    },
  });

  const newPrincipalRepaid = new Decimal(existing.principalRepaid.toString())
    .plus(effectivePrincipalPaid)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const newTotalInterestPaid = new Decimal(existing.totalInterestPaid.toString())
    .plus(intDec)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const mergedLoanNotes =
    waiverAmount.gt(0)
      ? [existing.notes, combinedNotes].filter(Boolean).join("\n")
      : existing.notes;

  const updatedLoan = await anyTx.girviLoan.update({
    where: { id: existing.id },
    data: isReleaseAction
      ? {
          status: "RELEASED",
          settledDate: asOfDate,
          releaseAuthorizedById: session.id ?? null,
          principalRepaid: new Prisma.Decimal(newPrincipalRepaid.toFixed(2)),
          totalInterestPaid: new Prisma.Decimal(newTotalInterestPaid.toFixed(2)),
          ...(mergedLoanNotes ? { notes: mergedLoanNotes } : {}),
        }
      : {
          principalRepaid: new Prisma.Decimal(newPrincipalRepaid.toFixed(2)),
          totalInterestPaid: new Prisma.Decimal(newTotalInterestPaid.toFixed(2)),
        },
    include: {
      pledgedOrnaments: true,
      payments: { orderBy: { paidAt: "desc" } },
    },
  });

  if (isReleaseAction) {
    for (const orn of existing.pledgedOrnaments || []) {
      await recordMetalMovementInTx(tx, {
        businessId,
        branchId: session.branchId ?? null,
        custodyLocation: "GIRVI_CUSTODY",
        ownershipType: "CUSTOMER_OWNED",
        metal: orn.metal,
        purityKey: orn.purity,
        grossWeightDelta: -Number(orn.grossWeight || 0),
        netWeightDelta: -Number(orn.netWeight || 0),
        movementKind: "GIRVI_PLEDGE_RELEASE",
        sourceType: "GIRVI",
        sourceId: existing.id,
        actorId: session.id ?? null,
        notes: `Customer ornament released on Girvi settlement ${existing.loanNumber}: ${orn.name}`,
      });
    }
  }

  return updatedLoan;
}

function numVal(v: any): number {
  if (v === null || v === undefined) return 0;
  return Number(v.toString ? v.toString() : v) || 0;
}

export function serializeGirviLoan(raw: any, asOfDate: Date = new Date()): GirviLoan {
  const base = mapDbGirviLoan(raw);
  const policy = normalizeInterestPolicy(raw?.interestPolicy);
  const accrual = computeGirviAccrual(
    {
      principalAmount: raw?.principalAmount ?? base.principalAmount,
      principalRepaid: raw?.principalRepaid ?? base.principalRepaid,
      monthlyInterestRate: raw?.monthlyInterestRate ?? base.monthlyInterestRate,
      totalInterestPaid: raw?.totalInterestPaid ?? base.totalInterestPaid,
      startDate: raw?.startDate ?? base.startDate,
      interestPolicy: policy,
    },
    asOfDate
  );

  const detailedPayments: GirviPaymentRecord[] | undefined = Array.isArray(raw?.payments)
    ? raw.payments.map((p: any, idx: number): GirviPaymentRecord => {
        const mappedBase = base.payments?.[idx];
        const principalPaid = numVal(p.principalPaid);
        const interestPaid = numVal(p.interestPaid);
        return {
          ...(mappedBase || {
            id: p.id,
            loanId: p.girviLoanId || base.id,
            loanNumber: base.loanNumber,
            date: p.paidAt ? new Date(p.paidAt).toISOString() : new Date().toISOString(),
            type: principalPaid > 0 ? "principal" : "interest",
            amount: Number((principalPaid + interestPaid).toFixed(2)),
            paymentMethod:
              p.paymentMode === "UPI"
                ? "UPI"
                : String(p.paymentMode || "").toLowerCase().includes("bank")
                ? "Bank"
                : "Cash",
            receiptNumber: p.voucherNumber || String(p.id).slice(0, 10),
            notes: p.notes || undefined,
          }),
          action: p.action || "repay",
          principalPaid,
          interestPaid,
          createdById: p.createdById ?? null,
        };
      })
    : base.payments;

  return {
    ...base,
    interestPolicy: policy,
    interestType: toLegacyInterestType(policy),
    settledDate: raw?.settledDate ? new Date(raw.settledDate).toISOString() : null,
    releaseAuthorizedById: raw?.releaseAuthorizedById ?? null,
    createdById: raw?.createdById ?? null,
    voucherNumber: raw?.voucherNumber ?? null,
    payments: detailedPayments,
    accrual,
  };
}
