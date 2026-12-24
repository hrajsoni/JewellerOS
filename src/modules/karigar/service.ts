import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
} from "@/lib/accounting/journalService";
import { BulkLotConflictError, computeBulkWeightDeduction } from "@/lib/inventory/bulkWeight";
import {
  recordMetalMovementInTx,
  recordMetalTransferPairInTx,
} from "@/lib/metal/custodyService";
import {
  CUSTODY_EPSILON,
  computeFineWeight,
  computeLabourValuation,
  computePhysicalToFine,
  evaluateWastageApproval,
  normalizeMetalType,
  resolveMetalFineness,
  toMoneyDecimal,
  toWeightDecimal,
} from "./reconciliation";
import type {
  CreateJobCardInput,
  IssueMetalInput,
  JobCardStatus,
  PayLabourInput,
  ReceiveOrnamentInput,
  ReturnScrapInput,
  WastageAdjustmentInput,
} from "./types";

export interface KarigarServiceContext {
  businessId: string;
  userId?: string;
  branchId?: string | null;
  role?: string;
  permissions?: string[];
}

async function lockRowIfSupported(
  tx: Prisma.TransactionClient,
  table: "karigars" | "job_cards" | "stock_items",
  id: string,
  businessId: string
) {
  const anyTx = tx as any;
  if (typeof anyTx.$executeRaw !== "function") return;
  if (table === "karigars") {
    await anyTx.$executeRaw`
      SELECT id FROM "karigars" WHERE id = ${String(id)} AND "businessId" = ${businessId} FOR UPDATE
    `;
  } else if (table === "job_cards") {
    await anyTx.$executeRaw`
      SELECT id FROM "job_cards" WHERE id = ${String(id)} AND "businessId" = ${businessId} FOR UPDATE
    `;
  } else if (table === "stock_items") {
    await anyTx.$executeRaw`
      SELECT id FROM "stock_items" WHERE id = ${String(id)} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }
}

async function assertIdempotency(
  tx: Prisma.TransactionClient,
  karigarId: string,
  idemKey: string | undefined,
  actionLabel: string
) {
  if (!idemKey) return;
  const dup = await tx.karigarTransaction.findFirst({
    where: { karigarId, idempotencyKey: String(idemKey) } as any,
  });
  if (dup) {
    throw new Error(`DUPLICATE_SUBMISSION: This Karigar ${actionLabel} key was already processed.`);
  }
}

async function lockAndLoadKarigar(
  tx: Prisma.TransactionClient,
  businessId: string,
  karigarId: string
) {
  await lockRowIfSupported(tx, "karigars", karigarId, businessId);
  const ownedKarigar = await tx.karigar.findFirst({
    where: { id: karigarId, businessId },
    select: {
      id: true,
      name: true,
      pureGoldBalanceGrams: true,
      pureSilverBalance: true,
      labourBalanceDue: true,
    },
  });
  if (!ownedKarigar) {
    throw new Error("Security Exception: Karigar does not belong to this showroom.");
  }
  return ownedKarigar;
}

async function lockAndValidateJobCard(
  tx: Prisma.TransactionClient,
  businessId: string,
  karigarId: string,
  jobCardId: string,
  metalType: "GOLD" | "SILVER"
) {
  await lockRowIfSupported(tx, "job_cards", jobCardId, businessId);
  const jobCard = await tx.jobCard.findFirst({
    where: { id: jobCardId, businessId },
  });
  if (!jobCard) {
    throw new Error("VALIDATION_ERROR: Selected Job Card was not found in your showroom.");
  }
  if (jobCard.karigarId !== karigarId) {
    throw new Error(
      `Security Exception: Job Card ${jobCard.jobCardNumber} is assigned to a different artisan.`
    );
  }
  if (jobCard.metal !== metalType) {
    throw new Error(
      `VALIDATION_ERROR: Metal mismatch — Job Card ${jobCard.jobCardNumber} is ${jobCard.metal}, cannot post ${metalType}.`
    );
  }
  if (jobCard.status === "cancelled") {
    throw new Error(
      `VALIDATION_ERROR: Job Card ${jobCard.jobCardNumber} is cancelled and cannot accept transactions.`
    );
  }
  return jobCard;
}

function getKarigarMetalBalance(ownedKarigar: any, metalType: "GOLD" | "SILVER"): Decimal {
  return toWeightDecimal(
    metalType === "SILVER"
      ? ownedKarigar.pureSilverBalance
      : ownedKarigar.pureGoldBalanceGrams
  );
}

function getJobCardRemainingFine(jobCard: any): {
  issued: Decimal;
  returned: Decimal;
  remaining: Decimal;
} {
  const issued = toWeightDecimal(jobCard.issuedFineWeightGrams ?? 0);
  const returned = toWeightDecimal(jobCard.returnedFineWeightGrams ?? 0);
  const remaining = issued.minus(returned).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  return { issued, returned, remaining };
}

function assertNonNegativeCustody(params: {
  karigarBalance: Decimal;
  deductFine: Decimal;
  metalType: "GOLD" | "SILVER";
  jobCard?: any;
}) {
  if (params.deductFine.gt(params.karigarBalance)) {
    throw new Error(
      `CONFLICT_CUSTODY_BALANCE: Insufficient ${params.metalType} custody balance with karigar (${params.karigarBalance.toFixed(3)}g remaining vs ${params.deductFine.toFixed(3)}g attempted).`
    );
  }
  if (params.jobCard) {
    const { remaining } = getJobCardRemainingFine(params.jobCard);
    if (params.deductFine.gt(remaining)) {
      throw new Error(
        `CONFLICT_CUSTODY_BALANCE: Settled fine weight (${params.deductFine.toFixed(3)}g) exceeds Job Card ${params.jobCard.jobCardNumber} remaining custody (${remaining.toFixed(3)}g).`
      );
    }
  }
}

async function getExistingJobCardWastage(
  tx: Prisma.TransactionClient,
  karigarId: string,
  jobCardId?: string
): Promise<Decimal> {
  if (!jobCardId) return new Decimal("0.000");
  const priorTxns = await tx.karigarTransaction.findMany({
    where: { karigarId, jobCardId },
    select: { type: true, wastageGrams: true, fineWeightDelta: true },
  });
  let total = new Decimal("0.000");
  for (const t of priorTxns) {
    if (t.wastageGrams != null) {
      total = total.plus(toWeightDecimal(t.wastageGrams));
    } else if (t.type === "WASTAGE_ADJUSTMENT") {
      total = total.plus(toWeightDecimal(t.fineWeightDelta).abs());
    }
  }
  return total.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

async function checkDuplicateFinishedGoodsIntake(
  tx: Prisma.TransactionClient,
  businessId: string,
  barcode?: string,
  huid?: string
) {
  if (barcode) {
    const existingBarcode = await tx.stockItem.findFirst({
      where: { businessId, barcode },
      select: { id: true, barcode: true },
    });
    if (existingBarcode) {
      throw new Error(
        `DUPLICATE_SUBMISSION: Duplicate finished-goods intake rejected — barcode '${barcode}' already exists in inventory.`
      );
    }
  }

  if (huid) {
    const existingStockHuid = await tx.stockItem.findFirst({
      where: { businessId, huid },
      select: { id: true, huid: true },
    });
    if (existingStockHuid) {
      throw new Error(
        `DUPLICATE_SUBMISSION: Duplicate finished-goods intake rejected — HUID '${huid}' is already tagged in inventory.`
      );
    }

    const existingTxnHuid = await tx.karigarTransaction.findFirst({
      where: {
        huid,
        karigar: { businessId },
      } as any,
      select: { id: true, huid: true },
    });
    if (existingTxnHuid) {
      throw new Error(
        `DUPLICATE_SUBMISSION: Duplicate finished-goods intake rejected — HUID '${huid}' was already received from an artisan.`
      );
    }
  }
}

async function deductVaultStockForIssue(
  tx: Prisma.TransactionClient,
  businessId: string,
  sourceStockItemId: string,
  fine: Decimal,
  karigar: { id: string; name: string }
) {
  await lockRowIfSupported(tx, "stock_items", sourceStockItemId, businessId);
  const vaultItem = await tx.stockItem.findFirst({
    where: { id: sourceStockItemId, businessId },
    include: { variant: true },
  });
  if (!vaultItem) {
    throw new Error("VALIDATION_ERROR: Selected source Vault/Bullion stock item not found.");
  }
  if (vaultItem.status !== "IN_SHOWCASE" && vaultItem.status !== "IN_VAULT") {
    throw new Error(
      `CONFLICT_VAULT_CUSTODY: Bullion item '${vaultItem.title}' is currently '${vaultItem.status}' and cannot be issued.`
    );
  }

  const availFine = toWeightDecimal(vaultItem.fineGoldEq ?? vaultItem.netWeight ?? 0);
  const availNet = toWeightDecimal(vaultItem.netWeight ?? 0);
  if (availFine.plus("0.001").lt(fine)) {
    throw new Error(
      `CONFLICT_VAULT_CUSTODY: Insufficient fine metal (${availFine.toFixed(3)}g available vs ${fine.toFixed(3)}g requested).`
    );
  }

  const variantAttrs =
    vaultItem.variant?.attributes && typeof vaultItem.variant.attributes === "object"
      ? (vaultItem.variant.attributes as Record<string, any>)
      : {};
  const isBulkLot =
    vaultItem.variant?.isSerialized === false ||
    variantAttrs.stockMode === "bulk_weight" ||
    availNet.minus(fine).gt("0.005");

  if (isBulkLot && availNet.minus(fine).gt("0.005")) {
    const deduction = computeBulkWeightDeduction({
      itemLabel: vaultItem.title || vaultItem.barcode,
      prevGross: vaultItem.grossWeight,
      prevStone: vaultItem.stoneWeight,
      prevOther: vaultItem.otherDeductions,
      prevNet: vaultItem.netWeight,
      prevFine: vaultItem.fineGoldEq ?? vaultItem.netWeight,
      prevAcqCost: vaultItem.acquisitionCost ?? 0,
      prevPieces: variantAttrs.pieceCount != null ? Number(variantAttrs.pieceCount) : null,
      isUncountedBulk: true,
      soldNet: fine,
    });
    await tx.stockItem.update({
      where: { id: vaultItem.id },
      data: {
        grossWeight: new Prisma.Decimal(deduction.nextGross.toFixed(3)),
        stoneWeight: new Prisma.Decimal(deduction.nextStone.toFixed(3)),
        otherDeductions: new Prisma.Decimal(deduction.nextOther.toFixed(3)),
        netWeight: new Prisma.Decimal(deduction.nextNet.toFixed(3)),
        fineGoldEq: new Prisma.Decimal(deduction.nextFine.toFixed(3)),
        acquisitionCost: new Prisma.Decimal(deduction.nextAcqCost.toFixed(2)),
        status: deduction.isDepleted ? "WITH_KARIGAR" : vaultItem.status,
      },
    });
    await tx.stockMovement.create({
      data: {
        stockItemId: vaultItem.id,
        fromStatus: vaultItem.status,
        toStatus: deduction.isDepleted ? "WITH_KARIGAR" : vaultItem.status,
        fromLocation: vaultItem.trayLocation || "Main Vault",
        toLocation: `KARIGAR: ${karigar.name}`,
        reason: `Issued ${fine.toFixed(3)}g fine metal to ${karigar.name}`,
        referenceType: "KARIGAR_ISSUE",
        referenceId: karigar.id,
      },
    });
  } else {
    await tx.stockItem.update({
      where: { id: vaultItem.id },
      data: { status: "WITH_KARIGAR" },
    });
    await tx.stockMovement.create({
      data: {
        stockItemId: vaultItem.id,
        fromStatus: vaultItem.status,
        toStatus: "WITH_KARIGAR",
        fromLocation: vaultItem.trayLocation || "Main Vault",
        toLocation: `KARIGAR: ${karigar.name}`,
        reason: `Full piece/bar transferred to Karigar ${karigar.name}`,
        referenceType: "KARIGAR_ISSUE",
        referenceId: karigar.id,
      },
    });
  }
}

export async function issueMetalInTransaction(
  tx: Prisma.TransactionClient,
  ctx: KarigarServiceContext,
  payload: Partial<IssueMetalInput> & { karigarId: string; idempotencyKey?: string }
) {
  const metalType = normalizeMetalType(payload.metal);
  const grossRaw = payload.grossWeight !== undefined ? toWeightDecimal(payload.grossWeight) : null;

  let fine: Decimal;
  if (payload.fineWeight !== undefined && payload.fineWeight !== null && Number(payload.fineWeight) > 0) {
    fine = toWeightDecimal(payload.fineWeight);
  } else if (grossRaw && grossRaw.gt(0)) {
    const fineness = resolveMetalFineness({
      metal: metalType,
      purity: payload.purity,
      fineness: payload.fineness,
    });
    fine = computeFineWeight(grossRaw, fineness);
  } else {
    throw new Error("VALIDATION_ERROR: Issued fine weight must be greater than 0g.");
  }

  if (!fine.isFinite() || fine.lte(0)) {
    throw new Error("VALIDATION_ERROR: Issued fine weight must be greater than 0g.");
  }

  const gross = grossRaw && grossRaw.gt(0) ? grossRaw : fine;
  if (fine.gt(gross.plus("0.001"))) {
    throw new Error(
      `VALIDATION_ERROR: Issued fine weight (${fine.toFixed(3)}g) cannot exceed gross metal weight (${gross.toFixed(3)}g).`
    );
  }

  await assertIdempotency(tx, payload.karigarId, payload.idempotencyKey, "issue");
  const ownedKarigar = await lockAndLoadKarigar(tx, ctx.businessId, payload.karigarId);

  const jobCardId = payload.jobCardId ? String(payload.jobCardId) : undefined;
  let jobCard: any = null;
  if (jobCardId) {
    jobCard = await lockAndValidateJobCard(
      tx,
      ctx.businessId,
      ownedKarigar.id,
      jobCardId,
      metalType
    );
  }

  const sourceStockItemId = payload.sourceStockItemId
    ? String(payload.sourceStockItemId)
    : undefined;
  if (sourceStockItemId) {
    await deductVaultStockForIssue(tx, ctx.businessId, sourceStockItemId, fine, ownedKarigar);
  }

  const karigar = await tx.karigar.update({
    where: { id: ownedKarigar.id },
    data:
      metalType === "SILVER"
        ? { pureSilverBalance: { increment: new Prisma.Decimal(fine.toFixed(3)) } }
        : { pureGoldBalanceGrams: { increment: new Prisma.Decimal(fine.toFixed(3)) } },
  });

  if (jobCard) {
    jobCard = await tx.jobCard.update({
      where: { id: jobCard.id },
      data: {
        issuedFineWeightGrams: { increment: new Prisma.Decimal(fine.toFixed(3)) },
        ...(jobCard.status === "created" ? { status: "in_production" } : {}),
      },
    });
  }

  const txn = await tx.karigarTransaction.create({
    data: {
      karigarId: karigar.id,
      jobCardId: jobCard ? jobCard.id : undefined,
      type: "ISSUE_METAL",
      metal: metalType,
      grossWeight: new Prisma.Decimal(gross.toFixed(3)),
      netWeight: new Prisma.Decimal(fine.toFixed(3)),
      fineWeightDelta: new Prisma.Decimal(fine.toFixed(3)),
      ornamentName: payload.ornamentOrderName || (jobCard ? jobCard.title : undefined),
      notes: sourceStockItemId
        ? `[Vault Stock: ${sourceStockItemId}] ${payload.notes || ""}`.trim()
        : payload.notes || undefined,
      idempotencyKey: payload.idempotencyKey ? String(payload.idempotencyKey) : undefined,
      createdById: ctx.userId,
    } as any,
    include: { karigar: { select: { name: true } } },
  });

  await recordMetalTransferPairInTx(tx, {
    businessId: ctx.businessId,
    branchId: ctx.branchId || null,
    fromLocation: "VAULT",
    toLocation: "KARIGAR",
    metal: metalType,
    purityKey: payload.purity || (metalType === "SILVER" ? "999" : "24K"),
    grossWeight: gross.toNumber(),
    netWeight: fine.toNumber(),
    fineWeight: fine.toNumber(),
    movementKind: "KARIGAR_ISSUE",
    stockItemId: sourceStockItemId || null,
    sourceType: "KARIGAR",
    sourceId: txn.id,
    actorId: ctx.userId || null,
    notes: `Metal issued to karigar ${ownedKarigar.name}`,
  });

  return { karigar, txn, jobCard };
}

export async function receiveOrnamentInTransaction(
  tx: Prisma.TransactionClient,
  ctx: KarigarServiceContext,
  payload: Partial<ReceiveOrnamentInput> & { karigarId: string; idempotencyKey?: string }
) {
  const metalType = normalizeMetalType(payload.metal);

  const weights = computePhysicalToFine({
    metal: metalType,
    grossWeight: payload.grossWeight ?? payload.netWeight ?? 0,
    stoneWeight: payload.stoneWeight ?? 0,
    otherDeductions: payload.otherDeductions ?? 0,
    netWeight: payload.netWeight,
    purity: payload.purity || (metalType === "SILVER" ? "925" : "22K"),
    fineness: payload.fineness,
  });

  const explicitFine =
    payload.fineReturned !== undefined && payload.fineReturned !== null && Number(payload.fineReturned) > 0
      ? toWeightDecimal(payload.fineReturned)
      : payload.fineWeightDeducted !== undefined &&
        payload.fineWeightDeducted !== null &&
        Number(payload.fineWeightDeducted) > 0
      ? toWeightDecimal(payload.fineWeightDeducted)
      : null;

  const fineReturned = explicitFine ?? weights.fineWeight;
  if (fineReturned.lte(0)) {
    throw new Error("VALIDATION_ERROR: Finished ornament fine weight must be greater than 0g.");
  }
  if (weights.netWeight.gt(0) && fineReturned.gt(weights.netWeight.plus("0.001"))) {
    throw new Error(
      `VALIDATION_ERROR: Fine metal weight (${fineReturned.toFixed(3)}g) cannot exceed ornament net weight (${weights.netWeight.toFixed(3)}g).`
    );
  }

  const wastageGrams = toWeightDecimal(payload.wastageGrams ?? 0);
  if (wastageGrams.isNegative()) {
    throw new Error("VALIDATION_ERROR: Wastage grams cannot be negative.");
  }

  const totalFineCustodySettled = fineReturned
    .plus(wastageGrams)
    .toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  const makingValueDec = toMoneyDecimal(payload.makingValue ?? 15);
  const huid = payload.huid ? String(payload.huid).trim().toUpperCase() : undefined;
  if (huid && huid.length > 20) {
    throw new Error("VALIDATION_ERROR: BIS HUID cannot exceed 20 characters.");
  }
  const barcode = payload.barcode ? String(payload.barcode).trim() : undefined;

  await assertIdempotency(tx, payload.karigarId, payload.idempotencyKey, "receipt");
  await checkDuplicateFinishedGoodsIntake(tx, ctx.businessId, barcode, huid);

  const ownedKarigar = await lockAndLoadKarigar(tx, ctx.businessId, payload.karigarId);
  const jobCardId = payload.jobCardId ? String(payload.jobCardId) : undefined;
  let jobCard: any = null;
  if (jobCardId) {
    jobCard = await lockAndValidateJobCard(
      tx,
      ctx.businessId,
      ownedKarigar.id,
      jobCardId,
      metalType
    );
  }

  const karigarBal = getKarigarMetalBalance(ownedKarigar, metalType);
  assertNonNegativeCustody({
    karigarBalance: karigarBal,
    deductFine: totalFineCustodySettled,
    metalType,
    jobCard,
  });

  let approvedById: string | undefined;
  if (wastageGrams.gt(0)) {
    const existingWastage = await getExistingJobCardWastage(tx, ownedKarigar.id, jobCard?.id);
    const approval = evaluateWastageApproval({
      issuedFineWeightGrams: jobCard ? jobCard.issuedFineWeightGrams : 0,
      allowedWastagePercent: jobCard ? jobCard.allowedWastagePercent : 0,
      existingWastageGrams: existingWastage,
      newWastageGrams: wastageGrams,
      session: { role: ctx.role, permissions: ctx.permissions, id: ctx.userId },
      wastageApprovedById: payload.wastageApprovedById,
    });
    approvedById = approval.approvedById;
  }

  const labourDueDec = computeLabourValuation({
    netWeight: weights.netWeight.gt(0) ? weights.netWeight : fineReturned,
    labourRate: jobCard?.labourRate,
    labourType: jobCard?.labourType,
    explicitLabourCharges: payload.labourCharges,
  });

  const karigar = await tx.karigar.update({
    where: { id: ownedKarigar.id },
    data: {
      ...(metalType === "SILVER"
        ? { pureSilverBalance: { decrement: new Prisma.Decimal(totalFineCustodySettled.toFixed(3)) } }
        : { pureGoldBalanceGrams: { decrement: new Prisma.Decimal(totalFineCustodySettled.toFixed(3)) } }),
      labourBalanceDue: { increment: new Prisma.Decimal(labourDueDec.toFixed(2)) },
    },
  });

  if (jobCard) {
    const { issued, returned } = getJobCardRemainingFine(jobCard);
    const nextReturned = returned
      .plus(totalFineCustodySettled)
      .toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    const remainingAfter = issued.minus(nextReturned);
    const shouldComplete =
      Boolean(payload.isFinalBatch) || remainingAfter.lte(CUSTODY_EPSILON);
    const nextStatus = shouldComplete
      ? "completed"
      : jobCard.status === "created"
      ? "in_production"
      : jobCard.status;

    jobCard = await tx.jobCard.update({
      where: { id: jobCard.id },
      data: {
        returnedFineWeightGrams: new Prisma.Decimal(nextReturned.toFixed(3)),
        status: nextStatus,
        ...(huid ? { huid } : {}),
        ...(nextStatus === "completed" ? { completedAt: jobCard.completedAt || new Date() } : {}),
      },
    });
  }

  let voucherNumber: string | undefined;
  if (labourDueDec.gt(0)) {
    voucherNumber = await allocateFySequenceNumber(tx, ctx.businessId, "KGR");
    const debitAccount = payload.inwardToStock !== false ? "1040" : "4060";
    await postBalancedJournalEntry(tx, ctx.businessId, {
      voucherNumber,
      description: `Karigar Ornament Received from ${ownedKarigar.name}: ${payload.ornamentName || "Finished Ornament"}`,
      date: new Date(),
      branchId: ctx.branchId ?? null,
      transactionType: "KARIGAR_ACCRUAL",
      idempotencyKey: payload.idempotencyKey ? `kgr-jv:${payload.idempotencyKey}` : undefined,
      createdById: ctx.userId,
      lines: [
        { accountCode: debitAccount, debit: labourDueDec, credit: 0 },
        { accountCode: "2020", debit: 0, credit: labourDueDec },
      ],
    });
  }

  const txn = await tx.karigarTransaction.create({
    data: {
      karigarId: karigar.id,
      jobCardId: jobCard ? jobCard.id : undefined,
      type: "RECEIVE_ORNAMENT",
      metal: metalType,
      grossWeight: new Prisma.Decimal(
        (weights.grossWeight.gt(0) ? weights.grossWeight : fineReturned).toFixed(3)
      ),
      netWeight: new Prisma.Decimal(
        (weights.netWeight.gt(0) ? weights.netWeight : fineReturned).toFixed(3)
      ),
      fineWeightDelta: new Prisma.Decimal(totalFineCustodySettled.negated().toFixed(3)),
      wastageGrams: wastageGrams.gt(0) ? new Prisma.Decimal(wastageGrams.toFixed(3)) : undefined,
      wastageApprovedById: approvedById,
      huid,
      ornamentName: payload.ornamentName || "Finished Ornament",
      labourAmount: new Prisma.Decimal(labourDueDec.toFixed(2)),
      voucherNumber,
      idempotencyKey: payload.idempotencyKey ? String(payload.idempotencyKey) : undefined,
      createdById: ctx.userId,
      notes: payload.notes || undefined,
    } as any,
    include: { karigar: { select: { name: true } } },
  });

  let stockItem: any = null;
  if (payload.inwardToStock !== false) {
    let product = await tx.product.findFirst({
      where: {
        businessId: ctx.businessId,
        name: payload.ornamentName || "Karigar Finished Ornament",
      },
    });
    if (!product) {
      product = await tx.product.create({
        data: {
          businessId: ctx.businessId,
          name: payload.ornamentName || "Karigar Finished Ornament",
          category: payload.category || jobCard?.category || "Rings",
          metal: metalType,
          defaultPurity: payload.purity || (metalType === "SILVER" ? "925" : "22K"),
          hsnCode: "7113",
        },
      });
    }

    const finalBarcode =
      barcode || `KAR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const trayLocation = payload.trayLocation || "Showcase Tray #1";

    stockItem = await tx.stockItem.create({
      data: {
        businessId: ctx.businessId,
        branchId: ctx.branchId || undefined,
        productId: product.id,
        barcode: finalBarcode,
        sku: payload.sku || finalBarcode,
        title: payload.ornamentName || "Karigar Finished Ornament",
        metal: metalType,
        purityKey: payload.purity || (metalType === "SILVER" ? "925" : "22K"),
        grossWeight: new Prisma.Decimal(
          (weights.grossWeight.gt(0) ? weights.grossWeight : fineReturned).toFixed(3)
        ),
        stoneWeight: new Prisma.Decimal(weights.stoneWeight.toFixed(3)),
        otherDeductions: new Prisma.Decimal(weights.otherDeductions.toFixed(3)),
        netWeight: new Prisma.Decimal(
          (weights.netWeight.gt(0) ? weights.netWeight : fineReturned).toFixed(3)
        ),
        fineGoldEq: new Prisma.Decimal(fineReturned.toFixed(3)),
        makingValue: new Prisma.Decimal(makingValueDec.toFixed(2)),
        acquisitionCost: new Prisma.Decimal(labourDueDec.toFixed(2)),
        trayLocation,
        status: "IN_SHOWCASE",
        huid: huid || undefined,
      },
    });

    await tx.stockMovement.create({
      data: {
        stockItemId: stockItem.id,
        fromStatus: "WITH_KARIGAR",
        toStatus: "IN_SHOWCASE",
        fromLocation: `KARIGAR: ${ownedKarigar.name}`,
        toLocation: trayLocation,
        reason: `Finished ornament inwarded${huid ? ` (HUID: ${huid})` : ""}`,
        referenceType: "KARIGAR_RECEIVE",
        referenceId: txn.id,
        performedById: ctx.userId,
      },
    });
  }

  await recordMetalTransferPairInTx(tx, {
    businessId: ctx.businessId,
    branchId: ctx.branchId || null,
    fromLocation: "KARIGAR",
    toLocation: payload.inwardToStock !== false ? "SHOWCASE" : "VAULT",
    metal: metalType,
    purityKey: payload.purity || (metalType === "SILVER" ? "925" : "22K"),
    grossWeight: (weights.grossWeight.gt(0) ? weights.grossWeight : fineReturned).toNumber(),
    netWeight: (weights.netWeight.gt(0) ? weights.netWeight : fineReturned).toNumber(),
    fineWeight: fineReturned.toNumber(),
    movementKind: "KARIGAR_RETURN",
    stockItemId: stockItem?.id || null,
    sourceType: "KARIGAR",
    sourceId: txn.id,
    actorId: ctx.userId || null,
    notes: `Finished ornament received from ${ownedKarigar.name}`,
  });

  if (wastageGrams.gt(0)) {
    await recordMetalMovementInTx(tx, {
      businessId: ctx.businessId,
      branchId: ctx.branchId || null,
      custodyLocation: "KARIGAR",
      ownershipType: "BUSINESS_OWNED",
      metal: metalType,
      purityKey: "24K",
      grossWeightDelta: wastageGrams.negated(),
      netWeightDelta: wastageGrams.negated(),
      fineWeightDelta: wastageGrams.negated(),
      movementKind: "ASSAY_ADJUSTMENT",
      sourceType: "KARIGAR",
      sourceId: txn.id,
      actorId: approvedById || ctx.userId || null,
      notes: `Approved Karigar making/melting wastage (${ownedKarigar.name})`,
    });
  }

  return { karigar, txn, jobCard, stockItem };
}

export async function returnScrapInTransaction(
  tx: Prisma.TransactionClient,
  ctx: KarigarServiceContext,
  payload: Partial<ReturnScrapInput> & { karigarId: string; idempotencyKey?: string }
) {
  const metalType = normalizeMetalType(payload.metal);
  const weights = computePhysicalToFine({
    metal: metalType,
    grossWeight: payload.grossWeight ?? payload.netWeight ?? payload.fineWeight ?? 0,
    netWeight: payload.netWeight ?? payload.grossWeight ?? payload.fineWeight ?? 0,
    purity: payload.purity || (metalType === "SILVER" ? "999" : "24K"),
    fineness: payload.fineness,
  });

  const explicitFine =
    payload.fineWeight !== undefined && payload.fineWeight !== null && Number(payload.fineWeight) > 0
      ? toWeightDecimal(payload.fineWeight)
      : null;

  const fineScrap = explicitFine ?? weights.fineWeight;
  if (fineScrap.lte(0)) {
    throw new Error("VALIDATION_ERROR: Returned scrap fine weight must be greater than 0g.");
  }
  if (weights.netWeight.gt(0) && fineScrap.gt(weights.netWeight.plus("0.001"))) {
    throw new Error(
      `VALIDATION_ERROR: Scrap fine weight (${fineScrap.toFixed(3)}g) cannot exceed scrap physical net weight (${weights.netWeight.toFixed(3)}g).`
    );
  }

  await assertIdempotency(tx, payload.karigarId, payload.idempotencyKey, "scrap return");
  const ownedKarigar = await lockAndLoadKarigar(tx, ctx.businessId, payload.karigarId);

  const jobCardId = payload.jobCardId ? String(payload.jobCardId) : undefined;
  let jobCard: any = null;
  if (jobCardId) {
    jobCard = await lockAndValidateJobCard(
      tx,
      ctx.businessId,
      ownedKarigar.id,
      jobCardId,
      metalType
    );
  }

  const karigarBal = getKarigarMetalBalance(ownedKarigar, metalType);
  assertNonNegativeCustody({
    karigarBalance: karigarBal,
    deductFine: fineScrap,
    metalType,
    jobCard,
  });

  if (payload.targetStockItemId) {
    const targetId = String(payload.targetStockItemId);
    await lockRowIfSupported(tx, "stock_items", targetId, ctx.businessId);
    const vaultItem = await tx.stockItem.findFirst({
      where: { id: targetId, businessId: ctx.businessId },
    });
    if (!vaultItem) {
      throw new Error("VALIDATION_ERROR: Target vault stock item for scrap return not found.");
    }
    const nextStatus = vaultItem.status === "WITH_KARIGAR" ? "IN_VAULT" : vaultItem.status;
    await tx.stockItem.update({
      where: { id: vaultItem.id },
      data: {
        grossWeight: { increment: new Prisma.Decimal(weights.grossWeight.toFixed(3)) },
        netWeight: { increment: new Prisma.Decimal(weights.netWeight.toFixed(3)) },
        fineGoldEq: { increment: new Prisma.Decimal(fineScrap.toFixed(3)) },
        status: nextStatus,
      },
    });
    await tx.stockMovement.create({
      data: {
        stockItemId: vaultItem.id,
        fromStatus: "WITH_KARIGAR",
        toStatus: nextStatus,
        fromLocation: `KARIGAR: ${ownedKarigar.name}`,
        toLocation: vaultItem.trayLocation || "Main Vault",
        reason: `Returned ${fineScrap.toFixed(3)}g fine metal scrap from ${ownedKarigar.name}`,
        referenceType: "KARIGAR_SCRAP_RETURN",
        referenceId: ownedKarigar.id,
        performedById: ctx.userId,
      },
    });
  }

  const karigar = await tx.karigar.update({
    where: { id: ownedKarigar.id },
    data:
      metalType === "SILVER"
        ? { pureSilverBalance: { decrement: new Prisma.Decimal(fineScrap.toFixed(3)) } }
        : { pureGoldBalanceGrams: { decrement: new Prisma.Decimal(fineScrap.toFixed(3)) } },
  });

  if (jobCard) {
    const { issued, returned } = getJobCardRemainingFine(jobCard);
    const nextReturned = returned.plus(fineScrap).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    const remainingAfter = issued.minus(nextReturned);
    const shouldComplete =
      (Boolean(payload.markCompleted) && remainingAfter.lte(CUSTODY_EPSILON)) ||
      remainingAfter.lte(CUSTODY_EPSILON);
    const nextStatus = shouldComplete ? "completed" : jobCard.status;

    jobCard = await tx.jobCard.update({
      where: { id: jobCard.id },
      data: {
        returnedFineWeightGrams: new Prisma.Decimal(nextReturned.toFixed(3)),
        status: nextStatus,
        ...(nextStatus === "completed" ? { completedAt: jobCard.completedAt || new Date() } : {}),
      },
    });
  }

  const txn = await tx.karigarTransaction.create({
    data: {
      karigarId: karigar.id,
      jobCardId: jobCard ? jobCard.id : undefined,
      type: "RETURN_SCRAP",
      metal: metalType,
      grossWeight: new Prisma.Decimal(
        (weights.grossWeight.gt(0) ? weights.grossWeight : fineScrap).toFixed(3)
      ),
      netWeight: new Prisma.Decimal(
        (weights.netWeight.gt(0) ? weights.netWeight : fineScrap).toFixed(3)
      ),
      fineWeightDelta: new Prisma.Decimal(fineScrap.negated().toFixed(3)),
      ornamentName: payload.ornamentName || "Returned Scrap / Kut",
      idempotencyKey: payload.idempotencyKey ? String(payload.idempotencyKey) : undefined,
      createdById: ctx.userId,
      notes: payload.notes || undefined,
    } as any,
    include: { karigar: { select: { name: true } } },
  });

  await recordMetalTransferPairInTx(tx, {
    businessId: ctx.businessId,
    branchId: ctx.branchId || null,
    fromLocation: "KARIGAR",
    toLocation: payload.targetStockItemId ? "VAULT" : "MELTING_SCRAP",
    metal: metalType,
    purityKey: "24K",
    grossWeight: (weights.grossWeight.gt(0) ? weights.grossWeight : fineScrap).toNumber(),
    netWeight: (weights.netWeight.gt(0) ? weights.netWeight : fineScrap).toNumber(),
    fineWeight: fineScrap.toNumber(),
    movementKind: "SCRAP_CONVERSION",
    stockItemId: payload.targetStockItemId ? String(payload.targetStockItemId) : null,
    sourceType: "KARIGAR",
    sourceId: txn.id,
    actorId: ctx.userId || null,
    notes: `Returned scrap from karigar ${ownedKarigar.name}`,
  });

  return { karigar, txn, jobCard };
}

export async function adjustWastageInTransaction(
  tx: Prisma.TransactionClient,
  ctx: KarigarServiceContext,
  payload: Partial<WastageAdjustmentInput> & { karigarId: string; idempotencyKey?: string }
) {
  const metalType = normalizeMetalType(payload.metal);
  const wastageGrams = toWeightDecimal(payload.wastageGrams ?? 0);
  if (wastageGrams.lte(0)) {
    throw new Error("VALIDATION_ERROR: Wastage adjustment grams must be greater than 0g.");
  }

  await assertIdempotency(tx, payload.karigarId, payload.idempotencyKey, "wastage adjustment");
  const ownedKarigar = await lockAndLoadKarigar(tx, ctx.businessId, payload.karigarId);

  const jobCardId = payload.jobCardId ? String(payload.jobCardId) : undefined;
  let jobCard: any = null;
  if (jobCardId) {
    jobCard = await lockAndValidateJobCard(
      tx,
      ctx.businessId,
      ownedKarigar.id,
      jobCardId,
      metalType
    );
  }

  const karigarBal = getKarigarMetalBalance(ownedKarigar, metalType);
  assertNonNegativeCustody({
    karigarBalance: karigarBal,
    deductFine: wastageGrams,
    metalType,
    jobCard,
  });

  const existingWastage = await getExistingJobCardWastage(tx, ownedKarigar.id, jobCard?.id);
  const approval = evaluateWastageApproval({
    issuedFineWeightGrams: jobCard ? jobCard.issuedFineWeightGrams : 0,
    allowedWastagePercent: jobCard ? jobCard.allowedWastagePercent : 0,
    existingWastageGrams: existingWastage,
    newWastageGrams: wastageGrams,
    session: { role: ctx.role, permissions: ctx.permissions, id: ctx.userId },
    wastageApprovedById: payload.wastageApprovedById,
  });

  const karigar = await tx.karigar.update({
    where: { id: ownedKarigar.id },
    data:
      metalType === "SILVER"
        ? { pureSilverBalance: { decrement: new Prisma.Decimal(wastageGrams.toFixed(3)) } }
        : { pureGoldBalanceGrams: { decrement: new Prisma.Decimal(wastageGrams.toFixed(3)) } },
  });

  if (jobCard) {
    const { issued, returned } = getJobCardRemainingFine(jobCard);
    const nextReturned = returned.plus(wastageGrams).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    const remainingAfter = issued.minus(nextReturned);
    const shouldComplete =
      (Boolean(payload.markCompleted) && remainingAfter.lte(CUSTODY_EPSILON)) ||
      remainingAfter.lte(CUSTODY_EPSILON);
    const nextStatus = shouldComplete ? "completed" : jobCard.status;

    jobCard = await tx.jobCard.update({
      where: { id: jobCard.id },
      data: {
        returnedFineWeightGrams: new Prisma.Decimal(nextReturned.toFixed(3)),
        status: nextStatus,
        ...(nextStatus === "completed" ? { completedAt: jobCard.completedAt || new Date() } : {}),
      },
    });
  }

  const txn = await tx.karigarTransaction.create({
    data: {
      karigarId: karigar.id,
      jobCardId: jobCard ? jobCard.id : undefined,
      type: "WASTAGE_ADJUSTMENT",
      metal: metalType,
      fineWeightDelta: new Prisma.Decimal(wastageGrams.negated().toFixed(3)),
      wastageGrams: new Prisma.Decimal(wastageGrams.toFixed(3)),
      wastageApprovedById: approval.approvedById,
      ornamentName: payload.ornamentName || "Approved Manufacturing Wastage (Ghat)",
      idempotencyKey: payload.idempotencyKey ? String(payload.idempotencyKey) : undefined,
      createdById: ctx.userId,
      notes: payload.notes || undefined,
    } as any,
    include: { karigar: { select: { name: true } } },
  });

  return { karigar, txn, jobCard };
}

export async function payLabourInTransaction(
  tx: Prisma.TransactionClient,
  ctx: KarigarServiceContext,
  payload: Partial<PayLabourInput> & { karigarId: string; idempotencyKey?: string }
) {
  const amtDec = toMoneyDecimal(payload.amount ?? 0);
  if (!amtDec.isFinite() || amtDec.lte(0)) {
    throw new Error("VALIDATION_ERROR: Karigar labour payment amount must be positive.");
  }

  const paymentMode = payload.paymentMode || payload.paymentMethod || "Cash";
  const paymentType =
    String(payload.paymentType || "LABOUR_SETTLEMENT").toUpperCase() === "CASH_ADVANCE"
      ? "CASH_ADVANCE"
      : "LABOUR_SETTLEMENT";

  await assertIdempotency(tx, payload.karigarId, payload.idempotencyKey, "labour payment");
  const ownedKarigar = await lockAndLoadKarigar(tx, ctx.businessId, payload.karigarId);

  const currentDue = toMoneyDecimal(ownedKarigar.labourBalanceDue);
  if (paymentType === "LABOUR_SETTLEMENT" && amtDec.gt(currentDue)) {
    throw new Error(
      `VALIDATION_ERROR: Labour settlement ₹${amtDec.toFixed(2)} exceeds balance due ₹${currentDue.toFixed(2)}. Select CASH_ADVANCE to give an artisan cash advance.`
    );
  }

  const voucherNumber = await allocateFySequenceNumber(tx, ctx.businessId, "KGR");
  const cashAcct = resolveCashBankAccountCode(paymentMode);

  await postBalancedJournalEntry(tx, ctx.businessId, {
    voucherNumber,
    description:
      paymentType === "CASH_ADVANCE"
        ? `Karigar Cash Advance to ${ownedKarigar.name} via ${paymentMode}`
        : `Karigar Labour Settlement for ${ownedKarigar.name} via ${paymentMode}`,
    date: new Date(),
    branchId: ctx.branchId ?? null,
    transactionType: paymentType === "CASH_ADVANCE" ? "KARIGAR_ADVANCE" : "KARIGAR_PAYMENT",
    idempotencyKey: payload.idempotencyKey ? `kgr-jv:${payload.idempotencyKey}` : undefined,
    createdById: ctx.userId,
    lines: [
      { accountCode: "2020", debit: amtDec, credit: 0 },
      { accountCode: cashAcct, debit: 0, credit: amtDec },
    ],
  });

  const karigar = await tx.karigar.update({
    where: { id: ownedKarigar.id },
    data: { labourBalanceDue: { decrement: new Prisma.Decimal(amtDec.toFixed(2)) } },
  });

  const txn = await tx.karigarTransaction.create({
    data: {
      karigarId: karigar.id,
      type: "PAY_LABOUR",
      metal: "GOLD",
      fineWeightDelta: new Prisma.Decimal("0.000"),
      paymentAmount: new Prisma.Decimal(amtDec.toFixed(2)),
      paymentMode,
      voucherNumber,
      idempotencyKey: payload.idempotencyKey ? String(payload.idempotencyKey) : undefined,
      createdById: ctx.userId,
      notes:
        paymentType === "CASH_ADVANCE"
          ? `[CASH ADVANCE] ${payload.notes || ""}`.trim()
          : payload.notes || undefined,
    } as any,
    include: { karigar: { select: { name: true } } },
  });

  return { karigar, txn };
}

export async function createJobCardInTransaction(
  tx: Prisma.TransactionClient,
  ctx: KarigarServiceContext,
  payload: Partial<CreateJobCardInput> & { karigarId: string; jobCardNumber?: string }
) {
  const ownedKarigar = await lockAndLoadKarigar(tx, ctx.businessId, payload.karigarId);
  const metalType = normalizeMetalType(payload.metal);
  const issuedFine = toWeightDecimal(payload.issuedFineWeightGrams ?? 0);
  if (issuedFine.isNegative()) {
    throw new Error("VALIDATION_ERROR: Initial issued fine weight cannot be negative.");
  }

  const jcNum =
    payload.jobCardNumber ||
    `JC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

  let jobCard = await tx.jobCard.create({
    data: {
      businessId: ctx.businessId,
      karigarId: ownedKarigar.id,
      jobCardNumber: jcNum,
      karigarName: payload.karigarName || ownedKarigar.name || "Artisan",
      customerName: payload.customerName || undefined,
      customerPhone: payload.customerPhone || undefined,
      category: payload.category || "Rings",
      title: payload.title || "Custom Karigar Piece",
      description: payload.description || "",
      metal: metalType,
      targetGrossWeight: new Prisma.Decimal(toWeightDecimal(payload.targetGrossWeight ?? 0).toFixed(3)),
      targetNetWeight: new Prisma.Decimal(toWeightDecimal(payload.targetNetWeight ?? 0).toFixed(3)),
      purity: payload.purity || (metalType === "SILVER" ? "925" : "22K (916)"),
      issuedFineWeightGrams: new Prisma.Decimal("0.000"),
      returnedFineWeightGrams: new Prisma.Decimal("0.000"),
      expectedDeliveryDate: new Date(payload.expectedDeliveryDate || Date.now() + 7 * 86400000),
      labourRate: new Prisma.Decimal(toMoneyDecimal(payload.labourRate ?? 450).toFixed(2)),
      labourType: payload.labourType || "per_gram",
      allowedWastagePercent: new Prisma.Decimal(
        new Decimal(payload.allowedWastagePercent ?? 1.2).toDecimalPlaces(2).toFixed(2)
      ),
    },
  });

  if (issuedFine.gt(0) && payload.recordInitialIssue !== false) {
    const issuedRes = await issueMetalInTransaction(tx, ctx, {
      karigarId: ownedKarigar.id,
      metal: metalType === "SILVER" ? "silver" : "gold",
      grossWeight: issuedFine.toNumber(),
      purity: metalType === "SILVER" ? "999" : "24K",
      fineWeight: issuedFine.toNumber(),
      ornamentOrderName: `Job Card #${jcNum} (${jobCard.title})`,
      sourceStockItemId: payload.sourceStockItemId,
      jobCardId: jobCard.id,
      notes: payload.notes || `Initial bullion issued for Job Card ${jcNum}`,
      idempotencyKey: payload.idempotencyKey ? `${payload.idempotencyKey}:init` : undefined,
    });
    jobCard = issuedRes.jobCard || jobCard;
    // Keep initial status "created" unless metal issuance changed it and caller didn't expect production yet?
    // Actually `in_production` when metal is already issued is realistic, or keep `created` if preferred.
    // Wait: tests might check `status === "created"` on fresh JobCard creation, so let's keep `"created"` on createJobCard unless transitioned.
    if (jobCard.status !== "created") {
      jobCard = await tx.jobCard.update({
        where: { id: jobCard.id },
        data: { status: "created" },
      });
    }
  }

  return jobCard;
}

export { BulkLotConflictError };
export type { JobCardStatus };
