import { AccountType, Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { checkUsageLimit } from "@/lib/entitlements/service";
import {
  postBalancedJournalEntry,
  reverseJournalEntry,
  resolveCashBankAccountCode,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import {
  inferCustodyLocationFromTray,
  recordMetalMovementInTx,
  recordMetalTransferPairInTx,
} from "@/lib/metal/custodyService";
import {
  PurchaseValidationError,
  PurchaseReturnSchema,
  SupplierPaymentSchema,
  ReverseSupplierPaymentSchema,
  CreateSupplierSchema,
  validateAndNormalizePurchasePayload,
  type NormalizedPurchaseItem,
  type NormalizedPurchaseUnit,
} from "./schemas";
export { buildSupplierStatement } from "./statement";

function dec2(val: number | string | Decimal | Prisma.Decimal | null | undefined): Decimal {
  return new Decimal(String(val ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

function dec3(val: number | string | Decimal | Prisma.Decimal | null | undefined): Decimal {
  return new Decimal(String(val ?? 0)).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

function isUniqueConstraintError(err: unknown): boolean {
  const anyErr = err as any;
  return anyErr?.code === "P2002" || String(anyErr?.message || "").includes("Unique constraint");
}

/**
 * Resolves the GST Input Tax Credit (ITC) account code for ITC-eligible purchases:
 * - Uses explicit `requestedCode` ("1080" or "2040") when supplied; auto-creates 1080 (ASSET) if missing.
 * - Otherwise uses "1080" if already configured in the business Chart of Accounts, else falls back to "2040".
 */
export async function resolveItcAccountCode(
  tx: Prisma.TransactionClient,
  businessId: string,
  requestedCode?: "2040" | "1080"
): Promise<"2040" | "1080"> {
  const anyTx = tx as any;

  const find1080 = async () => {
    if (typeof anyTx.account?.findUnique === "function") {
      const byUnique = await anyTx.account.findUnique({
        where: { businessId_code: { businessId, code: "1080" } },
      });
      if (byUnique) return byUnique;
    }
    if (typeof anyTx.account?.findFirst === "function") {
      return anyTx.account.findFirst({ where: { businessId, code: "1080" } });
    }
    if (typeof anyTx.account?.findMany === "function") {
      const rows = await anyTx.account.findMany({ where: { businessId, code: { in: ["1080"] } } });
      return rows[0] || null;
    }
    return null;
  };

  if (requestedCode === "2040") return "2040";

  const existing1080 = await find1080();
  if (existing1080) return "1080";

  if (requestedCode === "1080") {
    if (typeof anyTx.account?.create === "function") {
      await anyTx.account.create({
        data: {
          businessId,
          code: "1080",
          name: "GST Input Tax Credit Receivable",
          type: AccountType.ASSET,
          currentBalance: new Prisma.Decimal("0.00"),
        },
      });
      return "1080";
    }
    throw new PurchaseValidationError(
      "Account '1080' (GST Input Tax Credit Receivable) is not configured for this business."
    );
  }

  return "2040";
}

function makeUniqueCode(prefix: string, index: number): string {
  const rand = Math.floor(100 + Math.random() * 900);
  return `${prefix}-${Date.now()}-${index}-${rand}`.slice(0, 50);
}

async function inwardStockForPurchaseItem(
  tx: Prisma.TransactionClient,
  params: {
    businessId: string;
    branchId?: string | null;
    supplierId: string;
    supplierName: string;
    invoiceId: string;
    invoiceNumber: string;
    item: NormalizedPurchaseItem;
    itemIndex: number;
  }
) {
  const { businessId, branchId, supplierId, supplierName, invoiceId, invoiceNumber, item, itemIndex } = params;

  let product = await tx.product.findFirst({
    where: { businessId, name: item.description },
  });

  if (!product) {
    product = await tx.product.create({
      data: {
        businessId,
        name: item.description,
        category: item.category,
        metal: item.metal as any,
        defaultPurity: item.purity,
        hsnCode: "7113",
        standardMaking: new Prisma.Decimal(item.makingRate.toFixed(2)),
      },
    });
  }

  const createdOrUpdatedStock: any[] = [];

  if (item.stockMode === "bulk_weight") {
    const unit = item.units[0];
    const barcode = unit.barcode || makeUniqueCode("BULK", itemIndex);
    const sku = unit.sku || makeUniqueCode("SKU-BLK", itemIndex);

    const existingBulk = unit.barcode
      ? await tx.stockItem.findFirst({
          where: { businessId, barcode: unit.barcode },
          include: { variant: true },
        })
      : null;

    if (existingBulk) {
      if (existingBulk.status !== "IN_SHOWCASE") {
        throw new Error(
          `BARCODE_CONFLICT: Bulk barcode '${barcode}' is locked in status '${existingBulk.status}'.`
        );
      }
      if ((existingBulk as any).variant?.isSerialized === true) {
        throw new Error(
          `BARCODE_CONFLICT: Barcode '${barcode}' belongs to a serialized StockItem and cannot be replenished as bulk weight.`
        );
      }

      const nextGross = dec3(existingBulk.grossWeight).plus(unit.grossWeight);
      const nextStone = dec3(existingBulk.stoneWeight).plus(unit.stoneWeight);
      const nextOther = dec3(existingBulk.otherDeductions).plus(unit.otherDeductions);
      const nextNet = dec3(existingBulk.netWeight).plus(unit.netWeight);
      const nextFine = dec3(existingBulk.fineGoldEq).plus(unit.fineWeight);
      const nextCost = dec2(existingBulk.acquisitionCost).plus(unit.acquisitionCost);

      if ((existingBulk as any).variant && item.pieceCount !== undefined && typeof (tx as any).productVariant?.update === "function") {
        const prevAttrs =
          (existingBulk as any).variant.attributes && typeof (existingBulk as any).variant.attributes === "object"
            ? ((existingBulk as any).variant.attributes as Record<string, any>)
            : {};
        await (tx as any).productVariant.update({
          where: { id: (existingBulk as any).variant.id },
          data: {
            referenceWeight: new Prisma.Decimal(nextNet.toFixed(3)),
            attributes: {
              ...prevAttrs,
              stockMode: "bulk_weight",
              pieceCount: Number(prevAttrs.pieceCount || 0) + item.pieceCount,
            },
          },
        });
      }

      const replenished = await tx.stockItem.update({
        where: { id: existingBulk.id },
        data: {
          grossWeight: new Prisma.Decimal(nextGross.toFixed(3)),
          stoneWeight: new Prisma.Decimal(nextStone.toFixed(3)),
          otherDeductions: new Prisma.Decimal(nextOther.toFixed(3)),
          netWeight: new Prisma.Decimal(nextNet.toFixed(3)),
          fineGoldEq: new Prisma.Decimal(nextFine.toFixed(3)),
          acquisitionCost: new Prisma.Decimal(nextCost.toFixed(2)),
          trayLocation: item.trayLocation || existingBulk.trayLocation,
        },
      });

      await tx.stockMovement.create({
        data: {
          stockItemId: replenished.id,
          fromStatus: replenished.status,
          toStatus: replenished.status,
          fromLocation: `SUPPLIER: ${supplierName}`,
          toLocation: item.trayLocation,
          reason: `Purchase Invoice ${invoiceNumber} (Bulk +${unit.netWeight.toFixed(3)}g)`,
          referenceType: "PURCHASE_INVOICE",
          referenceId: invoiceId,
        },
      });

      await recordMetalMovementInTx(tx, {
        businessId,
        branchId: branchId || replenished.branchId || null,
        custodyLocation: inferCustodyLocationFromTray(replenished.status, item.trayLocation),
        ownershipType: "BUSINESS_OWNED",
        metal: item.metal,
        purityKey: item.purity,
        grossWeightDelta: unit.grossWeight,
        netWeightDelta: unit.netWeight,
        fineWeightDelta: unit.fineWeight,
        movementKind: "INWARD",
        stockItemId: replenished.id,
        sourceType: "PURCHASE",
        sourceId: invoiceId,
        notes: `Bulk lot purchase replenishment (${invoiceNumber})`,
      });

      createdOrUpdatedStock.push(replenished);
      return createdOrUpdatedStock;
    }

    let variantId: string | undefined;
    if (typeof (tx as any).productVariant?.upsert === "function" || typeof (tx as any).productVariant?.create === "function") {
      const attrs = {
        stockMode: "bulk_weight",
        isUncountedBulk: item.isUncountedBulk,
        ...(item.pieceCount !== undefined ? { pieceCount: item.pieceCount } : {}),
        purchaseInvoiceId: invoiceId,
      };
      if (typeof (tx as any).productVariant?.upsert === "function") {
        const variant = await (tx as any).productVariant.upsert({
          where: { productId_sku: { productId: product.id, sku } },
          update: {
            variantName: item.description,
            referenceWeight: new Prisma.Decimal(unit.netWeight.toFixed(3)),
            masterBarcode: barcode,
            isSerialized: false,
            attributes: attrs,
          },
          create: {
            productId: product.id,
            sku,
            variantName: item.description,
            referenceWeight: new Prisma.Decimal(unit.netWeight.toFixed(3)),
            masterBarcode: barcode,
            isSerialized: false,
            attributes: attrs,
          },
        });
        variantId = variant.id;
      } else {
        const variant = await (tx as any).productVariant.create({
          data: {
            productId: product.id,
            sku,
            variantName: item.description,
            referenceWeight: new Prisma.Decimal(unit.netWeight.toFixed(3)),
            masterBarcode: barcode,
            isSerialized: false,
            attributes: attrs,
          },
        });
        variantId = variant.id;
      }
    }

    const stock = await tx.stockItem.create({
      data: {
        businessId,
        branchId: branchId || undefined,
        productId: product.id,
        ...(variantId ? { variantId } : {}),
        barcode,
        sku,
        title: item.description,
        metal: item.metal as any,
        purityKey: item.purity,
        grossWeight: new Prisma.Decimal(unit.grossWeight.toFixed(3)),
        stoneWeight: new Prisma.Decimal(unit.stoneWeight.toFixed(3)),
        otherDeductions: new Prisma.Decimal(unit.otherDeductions.toFixed(3)),
        netWeight: new Prisma.Decimal(unit.netWeight.toFixed(3)),
        fineGoldEq: new Prisma.Decimal(unit.fineWeight.toFixed(3)),
        makingValue: new Prisma.Decimal(item.makingRate.toFixed(2)),
        acquisitionCost: new Prisma.Decimal(unit.acquisitionCost.toFixed(2)),
        trayLocation: item.trayLocation,
        status: "IN_SHOWCASE",
        supplierId,
      },
    });

    await tx.stockMovement.create({
      data: {
        stockItemId: stock.id,
        fromStatus: "IN_SHOWCASE",
        toStatus: "IN_SHOWCASE",
        fromLocation: `SUPPLIER: ${supplierName}`,
        toLocation: item.trayLocation,
        reason: `Purchase Invoice ${invoiceNumber} (Bulk Lot)`,
        referenceType: "PURCHASE_INVOICE",
        referenceId: invoiceId,
      },
    });

    await recordMetalMovementInTx(tx, {
      businessId,
      branchId: branchId || null,
      custodyLocation: inferCustodyLocationFromTray("IN_SHOWCASE", item.trayLocation),
      ownershipType: "BUSINESS_OWNED",
      metal: item.metal,
      purityKey: item.purity,
      grossWeightDelta: unit.grossWeight,
      netWeightDelta: unit.netWeight,
      fineWeightDelta: unit.fineWeight,
      movementKind: "INWARD",
      stockItemId: stock.id,
      sourceType: "PURCHASE",
      sourceId: invoiceId,
      notes: `Purchase bulk lot inward (${invoiceNumber})`,
    });

    createdOrUpdatedStock.push(stock);
    return createdOrUpdatedStock;
  }

  // Serialized StockItem(s)
  for (let uIdx = 0; uIdx < item.units.length; uIdx++) {
    const unit: NormalizedPurchaseUnit = item.units[uIdx];
    const barcode = unit.barcode || makeUniqueCode("PUR", itemIndex * 100 + uIdx);
    const sku = unit.sku || makeUniqueCode("SKU", itemIndex * 100 + uIdx);

    const existingBarcode = unit.barcode
      ? await tx.stockItem.findFirst({ where: { businessId, barcode } })
      : null;
    if (existingBarcode) {
      throw new Error(`BARCODE_CONFLICT: Serialized barcode '${barcode}' already exists.`);
    }

    const stock = await tx.stockItem.create({
      data: {
        businessId,
        branchId: branchId || undefined,
        productId: product.id,
        barcode,
        sku,
        title: item.units.length > 1 ? `${item.description} (#${uIdx + 1})` : item.description,
        metal: item.metal as any,
        purityKey: item.purity,
        grossWeight: new Prisma.Decimal(unit.grossWeight.toFixed(3)),
        stoneWeight: new Prisma.Decimal(unit.stoneWeight.toFixed(3)),
        otherDeductions: new Prisma.Decimal(unit.otherDeductions.toFixed(3)),
        netWeight: new Prisma.Decimal(unit.netWeight.toFixed(3)),
        fineGoldEq: new Prisma.Decimal(unit.fineWeight.toFixed(3)),
        makingValue: new Prisma.Decimal(item.makingRate.toFixed(2)),
        acquisitionCost: new Prisma.Decimal(unit.acquisitionCost.toFixed(2)),
        trayLocation: item.trayLocation,
        status: "IN_SHOWCASE",
        huid: item.huid || undefined,
        supplierId,
      },
    });

    await tx.stockMovement.create({
      data: {
        stockItemId: stock.id,
        fromStatus: "IN_SHOWCASE",
        toStatus: "IN_SHOWCASE",
        fromLocation: `SUPPLIER: ${supplierName}`,
        toLocation: item.trayLocation,
        reason: `Purchase Invoice ${invoiceNumber}`,
        referenceType: "PURCHASE_INVOICE",
        referenceId: invoiceId,
      },
    });

    await recordMetalMovementInTx(tx, {
      businessId,
      branchId: branchId || null,
      custodyLocation: inferCustodyLocationFromTray("IN_SHOWCASE", item.trayLocation),
      ownershipType: "BUSINESS_OWNED",
      metal: item.metal,
      purityKey: item.purity,
      grossWeightDelta: unit.grossWeight,
      netWeightDelta: unit.netWeight,
      fineWeightDelta: unit.fineWeight,
      movementKind: "INWARD",
      stockItemId: stock.id,
      sourceType: "PURCHASE",
      sourceId: invoiceId,
      notes: `Purchase stock inward (${invoiceNumber})`,
    });

    createdOrUpdatedStock.push(stock);
  }

  return createdOrUpdatedStock;
}

export async function createPurchaseInTransaction(
  tx: Prisma.TransactionClient,
  params: {
    businessId: string;
    branchId?: string | null;
    createdById?: string;
    payload: unknown;
  }
) {
  const { businessId, branchId = null, createdById, payload } = params;
  const norm = validateAndNormalizePurchasePayload(payload);
  const anyTx = tx as any;

  if (norm.idempotencyKey) {
    const dupIdem = await tx.purchaseInvoice.findFirst({
      where: { businessId, idempotencyKey: norm.idempotencyKey } as any,
    });
    if (dupIdem) {
      throw new Error("DUPLICATE_SUBMISSION: This purchase idempotencyKey was already inwarded.");
    }
  }

  const dupInvoiceNumber = await tx.purchaseInvoice.findFirst({
    where: { businessId, invoiceNumber: norm.invoiceNumber },
  });
  if (dupInvoiceNumber) {
    throw new Error(
      `DUPLICATE_SUBMISSION: Purchase invoice number '${norm.invoiceNumber}' has already been recorded for this business.`
    );
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "suppliers" WHERE id = ${norm.supplierId} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const existingSupplier = await tx.supplier.findFirst({
    where: { id: norm.supplierId, businessId },
  });
  if (!existingSupplier) {
    throw new Error("SUPPLIER_NOT_FOUND");
  }

  const resolvedSupplierName = norm.supplierName || existingSupplier.name;

  // Count how many new StockItem rows will be created (skip bulk replenishments of existing barcode)
  let plannedNewStockRows = 0;
  for (const item of norm.items) {
    if (item.stockMode === "bulk_weight" && item.units[0]?.barcode) {
      const existingBulk = await tx.stockItem.findFirst({
        where: { businessId, barcode: item.units[0].barcode },
      });
      if (!existingBulk) plannedNewStockRows += 1;
    } else {
      plannedNewStockRows += item.units.length;
    }
  }

  if (plannedNewStockRows > 0 && typeof anyTx.businessSubscription?.findFirst === "function") {
    const stockQuota = await checkUsageLimit(businessId, "limit.stock_items", plannedNewStockRows, tx);
    if (!stockQuota.allowed) {
      throw new Error(stockQuota.reason || "Stock inventory allowance reached for your plan tier.");
    }
  }

  const voucherNumber = await allocateFySequenceNumber(tx, businessId, "PUR", norm.invoiceDate);

  let createdInvoice: any;
  try {
    createdInvoice = await tx.purchaseInvoice.create({
      data: {
        businessId,
        supplierId: existingSupplier.id,
        invoiceNumber: norm.invoiceNumber,
        invoiceDate: norm.invoiceDate,
        supplierName: resolvedSupplierName,
        itemsSubtotal: new Prisma.Decimal(norm.itemsSubtotal.toFixed(2)),
        totalMaking: new Prisma.Decimal(norm.totalMaking.toFixed(2)),
        totalGst: new Prisma.Decimal(norm.totalGst.toFixed(2)),
        grandTotal: new Prisma.Decimal(norm.grandTotal.toFixed(2)),
        amountPaid: new Prisma.Decimal(norm.amountPaid.toFixed(2)),
        balanceDue: new Prisma.Decimal(norm.balanceDue.toFixed(2)),
        paymentMethod: norm.paymentMethod,
        status: norm.balanceDue.lte(0) ? "paid" : norm.amountPaid.gt(0) ? "partial" : "credit",
        inputTaxEligible: norm.inputTaxEligible,
        documentUrl: norm.documentUrl,
        idempotencyKey: norm.idempotencyKey ?? undefined,
        voucherNumber,
        createdById: createdById ?? undefined,
        items: {
          create: norm.items.map((item) => ({
            description: item.description,
            category: item.category,
            metal: item.metal as any,
            purity: item.purity,
            grossWeight: new Prisma.Decimal(item.grossWeight.toFixed(3)),
            stoneWeight: new Prisma.Decimal(item.stoneWeight.toFixed(3)),
            netWeight: new Prisma.Decimal(item.netWeight.toFixed(3)),
            fineWeight: new Prisma.Decimal(item.fineWeight.toFixed(3)),
            metalRate: new Prisma.Decimal(item.metalRate.toFixed(2)),
            makingRate: new Prisma.Decimal(item.makingRate.toFixed(2)),
            subtotal: new Prisma.Decimal(item.subtotal.toFixed(2)),
            trayLocation: item.trayLocation,
          })),
        },
      } as any,
      include: { items: true },
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new Error(
        `DUPLICATE_SUBMISSION: Purchase invoice '${norm.invoiceNumber}' or idempotencyKey already exists.`
      );
    }
    throw err;
  }

  const stockItems: any[] = [];
  for (let i = 0; i < norm.items.length; i++) {
    const createdForLine = await inwardStockForPurchaseItem(tx, {
      businessId,
      branchId,
      supplierId: existingSupplier.id,
      supplierName: resolvedSupplierName,
      invoiceId: createdInvoice.id,
      invoiceNumber: norm.invoiceNumber,
      item: norm.items[i],
      itemIndex: i,
    });
    stockItems.push(...createdForLine);
  }

  if (norm.balanceDue.gt(0) || norm.fineMetalCreditedGrams.gt(0)) {
    await tx.supplier.update({
      where: { id: existingSupplier.id },
      data: {
        ...(norm.balanceDue.gt(0)
          ? { outstandingDue: { increment: new Prisma.Decimal(norm.balanceDue.toFixed(2)) } }
          : {}),
        ...(norm.fineMetalCreditedGrams.gt(0)
          ? norm.fineMetalType === "SILVER"
            ? { fineSilverBalance: { increment: new Prisma.Decimal(norm.fineMetalCreditedGrams.toFixed(3)) } }
            : { fineGoldBalance: { increment: new Prisma.Decimal(norm.fineMetalCreditedGrams.toFixed(3)) } }
          : {}),
      },
    });
  }

  // Double-entry Journal Posting:
  // Dr 1040 = inventoryDebitTotal (ex-GST when inputTaxEligible, or full grandTotal when non-ITC)
  // Dr ITC (1080 or 2040) = gstItcDebitTotal (when inputTaxEligible && totalGst > 0)
  // Cr Cash/Bank/UPI channels (1010/1020/1030) = aggregated split payments
  // Cr 2010 (Supplier Payables) = balanceDue
  const journalLines: JournalLineInput[] = [];
  if (norm.inventoryDebitTotal.gt(0)) {
    journalLines.push({ accountCode: "1040", debit: norm.inventoryDebitTotal, credit: 0 });
  }
  if (norm.gstItcDebitTotal.gt(0)) {
    const itcCode = await resolveItcAccountCode(tx, businessId, norm.itcAccountCode);
    journalLines.push({ accountCode: itcCode, debit: norm.gstItcDebitTotal, credit: 0 });
  }

  const creditByAccount = new Map<"1010" | "1020" | "1030", Decimal>();
  for (const p of norm.immediatePayments) {
    const prev = creditByAccount.get(p.accountCode) || new Decimal(0);
    creditByAccount.set(p.accountCode, prev.plus(p.amount).toDecimalPlaces(2));
  }
  for (const [accountCode, amt] of Array.from(creditByAccount.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (amt.gt(0)) {
      journalLines.push({ accountCode, debit: 0, credit: amt });
    }
  }

  if (norm.balanceDue.gt(0)) {
    journalLines.push({ accountCode: "2010", debit: 0, credit: norm.balanceDue });
  }

  const journalEntry = await postBalancedJournalEntry(tx, businessId, {
    voucherNumber,
    description: `Purchase Bill ${norm.invoiceNumber} from ${resolvedSupplierName} [PUR:${createdInvoice.id}]`,
    date: createdInvoice.invoiceDate || norm.invoiceDate,
    branchId: branchId ?? null,
    transactionType: "PURCHASE",
    idempotencyKey: norm.idempotencyKey ? `pur-jv:${norm.idempotencyKey}` : undefined,
    createdById,
    lines: journalLines,
  });

  return {
    purchase: createdInvoice,
    stockItems,
    journalEntry,
    allocationSummary: norm.items.map((it) => ({
      description: it.description,
      stockMode: it.stockMode,
      quantity: it.quantity,
      allocatedAcquisitionCost: Number(it.allocatedAcquisitionCost.toFixed(2)),
      grossWeight: Number(it.grossWeight.toFixed(3)),
      stoneWeight: Number(it.stoneWeight.toFixed(3)),
      netWeight: Number(it.netWeight.toFixed(3)),
      fineWeight: Number(it.fineWeight.toFixed(3)),
    })),
  };
}

export async function processPurchaseReturnInTransaction(
  tx: Prisma.TransactionClient,
  params: {
    businessId: string;
    branchId?: string | null;
    createdById?: string;
    payload: unknown;
  }
) {
  const { businessId, branchId = null, createdById, payload } = params;
  const parsed = PurchaseReturnSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PurchaseValidationError(issue?.message || "Invalid purchase return payload.");
  }
  const data = parsed.data;
  const anyTx = tx as any;

  const returnDec = dec2(data.returnAmount);
  const gstRevDec = dec2(data.gstReversed ?? 0);
  if (returnDec.lte(0) || gstRevDec.isNegative() || gstRevDec.gt(returnDec)) {
    throw new PurchaseValidationError("returnAmount must be positive and >= gstReversed.");
  }

  if (data.idempotencyKey && typeof anyTx.journalEntry?.findFirst === "function") {
    const dupJv = await anyTx.journalEntry.findFirst({
      where: { businessId, idempotencyKey: `pret-jv:${data.idempotencyKey}` },
    });
    if (dupJv) {
      throw new Error(
        "DUPLICATE_SUBMISSION: This purchase return idempotencyKey was already processed."
      );
    }
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "purchase_invoices" WHERE id = ${data.purchaseId} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const purchase = await tx.purchaseInvoice.findFirst({
    where: { id: data.purchaseId, businessId },
    include: { items: true },
  });
  if (!purchase) {
    throw new Error("NOT_FOUND: Purchase invoice not found.");
  }
  if (purchase.status === "returned") {
    throw new Error("CONFLICT_ALREADY_RETURNED: Purchase invoice has already been fully returned.");
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "suppliers" WHERE id = ${purchase.supplierId} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const isItcEligible = (purchase as any).inputTaxEligible !== false;
  if (!isItcEligible && gstRevDec.gt(0)) {
    throw new PurchaseValidationError(
      "Cannot reverse Input GST (gstReversed > 0) on a non-ITC eligible purchase."
    );
  }

  // Compute cumulative previous returns for this purchase invoice to block excessive/duplicate returns
  let previouslyReturnedTotal = new Decimal(0);
  if (typeof anyTx.journalEntry?.findMany === "function") {
    const priorReturnEntries = await anyTx.journalEntry.findMany({
      where: {
        businessId,
        transactionType: "PURCHASE_RETURN",
        status: "POSTED",
      } as any,
      include: { lines: true },
    });
    for (const entry of priorReturnEntries || []) {
      const desc = String(entry.description || "");
      const matchesPurchase =
        desc.includes(`[PUR:${purchase.id}]`) ||
        desc.includes(`against ${purchase.invoiceNumber} (`);
      if (!matchesPurchase) continue;
      const entryReturnSum = (entry.lines || []).reduce(
        (s: Decimal, ln: any) => s.plus(dec2(ln.debitAmount)),
        new Decimal(0)
      );
      previouslyReturnedTotal = previouslyReturnedTotal.plus(entryReturnSum);
    }
  }

  const purchaseGrandTotal = dec2(purchase.grandTotal);
  const remainingReturnable = Decimal.max(0, purchaseGrandTotal.minus(previouslyReturnedTotal)).toDecimalPlaces(2);
  if (returnDec.gt(remainingReturnable.plus("0.01"))) {
    throw new PurchaseValidationError(
      `Excessive purchase return: requested ₹${returnDec.toFixed(2)} exceeds remaining returnable amount ₹${remainingReturnable.toFixed(2)} (invoice total ₹${purchaseGrandTotal.toFixed(2)}, previously returned ₹${previouslyReturnedTotal.toFixed(2)}).`
    );
  }

  const uniqueStockIds = Array.from(new Set(data.stockItemIds || []));
  if (uniqueStockIds.length > 0) {
    const itemsToReturn = await tx.stockItem.findMany({
      where: {
        id: { in: uniqueStockIds },
        businessId,
        supplierId: purchase.supplierId,
      },
      include: { variant: true } as any,
    });

    if (itemsToReturn.length !== uniqueStockIds.length) {
      const foundSet = new Set(itemsToReturn.map((it) => it.id));
      const missing = uniqueStockIds.filter((id) => !foundSet.has(id));
      throw new Error(
        `NOT_FOUND: Stock item(s) not found for this purchase supplier: ${missing.join(", ")}`
      );
    }

    for (const item of itemsToReturn) {
      if (["SOLD", "RETURNED_TO_SUPPLIER", "ON_MEMO", "WITH_KARIGAR"].includes(item.status)) {
        throw new Error(`CONFLICT_STOCK_STATUS: Item ${item.barcode} is already ${item.status}.`);
      }

      const partialSpec = data.partialReturnWeights?.[item.id];
      const currentNet = dec3(item.netWeight);
      if (partialSpec && dec3(partialSpec.netWeight ?? partialSpec.grossWeight).lt(currentNet.minus("0.005"))) {
        const retGross = dec3(partialSpec.grossWeight);
        const retNet = dec3(partialSpec.netWeight ?? partialSpec.grossWeight);
        const retFine = dec3(
          partialSpec.fineWeight ??
            dec3(item.fineGoldEq).times(retNet).div(currentNet.gt(0) ? currentNet : new Decimal(1))
        );
        if (retGross.lte(0) || retNet.lte(0) || retGross.gt(dec3(item.grossWeight))) {
          throw new PurchaseValidationError(
            `Invalid partial return weight for bulk item ${item.barcode}.`
          );
        }
        const remainingGross = Decimal.max(0, dec3(item.grossWeight).minus(retGross));
        const remainingNet = Decimal.max(0, currentNet.minus(retNet));
        const remainingFine = Decimal.max(0, dec3(item.fineGoldEq).minus(retFine));
        const invCreditForPartial = isItcEligible ? returnDec.minus(gstRevDec) : returnDec;
        const remainingCost = Decimal.max(0, dec2(item.acquisitionCost).minus(invCreditForPartial));

        await tx.stockItem.update({
          where: { id: item.id },
          data: {
            grossWeight: new Prisma.Decimal(remainingGross.toFixed(3)),
            netWeight: new Prisma.Decimal(remainingNet.toFixed(3)),
            fineGoldEq: new Prisma.Decimal(remainingFine.toFixed(3)),
            acquisitionCost: new Prisma.Decimal(remainingCost.toFixed(2)),
          },
        });
        await tx.stockMovement.create({
          data: {
            stockItemId: item.id,
            fromStatus: item.status,
            toStatus: item.status,
            fromLocation: item.trayLocation || "Safe Vault",
            toLocation: `SUPPLIER: ${purchase.supplierName}`,
            reason: `Partial Purchase Return (-${retNet.toFixed(3)}g, ${purchase.invoiceNumber}): ${data.reason}`,
            referenceType: "PURCHASE_RETURN",
            referenceId: purchase.id,
          },
        });
        await recordMetalTransferPairInTx(tx, {
          businessId,
          branchId: item.branchId || null,
          fromLocation: inferCustodyLocationFromTray(item.status, item.trayLocation),
          toLocation: "SUPPLIER_RETURNED",
          metal: item.metal,
          purityKey: item.purityKey,
          grossWeight: retGross,
          netWeight: retNet,
          fineWeight: retFine,
          movementKind: "TRANSFER",
          stockItemId: item.id,
          sourceType: "PURCHASE_RETURN",
          sourceId: purchase.id,
          notes: `Partial purchase return (${purchase.invoiceNumber})`,
        });
      } else {
        await tx.stockItem.update({
          where: { id: item.id },
          data: { status: "RETURNED_TO_SUPPLIER" },
        });
        await tx.stockMovement.create({
          data: {
            stockItemId: item.id,
            fromStatus: item.status,
            toStatus: "RETURNED_TO_SUPPLIER",
            fromLocation: item.trayLocation || "Safe Vault",
            toLocation: `SUPPLIER: ${purchase.supplierName}`,
            reason: `Purchase Return (${purchase.invoiceNumber}): ${data.reason}`,
            referenceType: "PURCHASE_RETURN",
            referenceId: purchase.id,
          },
        });
        await recordMetalTransferPairInTx(tx, {
          businessId,
          branchId: item.branchId || null,
          fromLocation: inferCustodyLocationFromTray(item.status, item.trayLocation),
          toLocation: "SUPPLIER_RETURNED",
          metal: item.metal,
          purityKey: item.purityKey,
          grossWeight: Number(item.grossWeight || 0),
          netWeight: Number(item.netWeight || 0),
          fineWeight: Number(item.fineGoldEq || item.netWeight || 0),
          movementKind: "TRANSFER",
          stockItemId: item.id,
          sourceType: "PURCHASE_RETURN",
          sourceId: purchase.id,
          notes: `Full purchase return (${purchase.invoiceNumber})`,
        });
      }
    }
  }

  const voucherNumber = await allocateFySequenceNumber(tx, businessId, "PRET");
  const debitAcct =
    data.refundMode === "PAYABLE_CREDIT" ? "2010" : resolveCashBankAccountCode(data.refundMode);
  const invCredit = isItcEligible
    ? Decimal.max(0, returnDec.minus(gstRevDec)).toDecimalPlaces(2)
    : returnDec;

  const jvLines: JournalLineInput[] = [{ accountCode: debitAcct, debit: returnDec, credit: 0 }];
  if (invCredit.gt(0)) jvLines.push({ accountCode: "1040", debit: 0, credit: invCredit });
  if (isItcEligible && gstRevDec.gt(0)) {
    const itcCode = await resolveItcAccountCode(tx, businessId);
    jvLines.push({ accountCode: itcCode, debit: 0, credit: gstRevDec });
  }

  const journalEntry = await postBalancedJournalEntry(tx, businessId, {
    voucherNumber,
    description: `Purchase Return against ${purchase.invoiceNumber} (${purchase.supplierName}) [PUR:${purchase.id}]`,
    date: new Date(),
    branchId: branchId ?? null,
    transactionType: "PURCHASE_RETURN",
    idempotencyKey: data.idempotencyKey ? `pret-jv:${data.idempotencyKey}` : undefined,
    createdById,
    lines: jvLines,
  });

  if (data.refundMode === "PAYABLE_CREDIT") {
    await tx.supplier.update({
      where: { id: purchase.supplierId },
      data: { outstandingDue: { decrement: new Prisma.Decimal(returnDec.toFixed(2)) } },
    });
  }

  const nextBalanceDue = Decimal.max(
    0,
    dec2(purchase.balanceDue).minus(data.refundMode === "PAYABLE_CREDIT" ? returnDec : 0)
  ).toDecimalPlaces(2);

  const totalReturnedAfter = previouslyReturnedTotal.plus(returnDec).toDecimalPlaces(2);
  const nextStatus = totalReturnedAfter.gte(purchaseGrandTotal.minus("0.01"))
    ? "returned"
    : nextBalanceDue.lte(0)
    ? "paid"
    : dec2(purchase.amountPaid).gt(0)
    ? "partial"
    : "credit";

  const updatedPurchase = await tx.purchaseInvoice.update({
    where: { id: purchase.id },
    data: {
      balanceDue: new Prisma.Decimal(nextBalanceDue.toFixed(2)),
      status: nextStatus,
    },
    include: { items: true },
  });

  return { purchase: updatedPurchase, journalEntry };
}

export async function recordSupplierPaymentInTransaction(
  tx: Prisma.TransactionClient,
  params: {
    businessId: string;
    branchId?: string | null;
    createdById?: string;
    payload: unknown;
  }
) {
  const { businessId, branchId = null, createdById, payload } = params;
  const parsed = SupplierPaymentSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PurchaseValidationError(issue?.message || "Invalid supplier payment payload.");
  }

  const data = parsed.data;
  const anyTx = tx as any;

  const settlementMode =
    String(data.settlementMode || "CASH_BANK").toUpperCase() === "BHAV_CUT"
      ? "BHAV_CUT"
      : "CASH_BANK";
  const fineGramsDec = dec3(data.fineGrams ?? 0);
  const bhavRateDec = dec2(data.bhavRatePerGram ?? 0);

  const amtDec =
    settlementMode === "BHAV_CUT" && (!data.amount || data.amount <= 0)
      ? fineGramsDec.times(bhavRateDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : dec2(data.amount ?? 0);

  if (!amtDec.isFinite() || amtDec.lte(0)) {
    throw new PurchaseValidationError("Supplier payment amount must be positive.");
  }
  if (settlementMode === "BHAV_CUT" && fineGramsDec.lte(0)) {
    throw new PurchaseValidationError("BHAV_CUT settlement requires positive fineGrams.");
  }

  const method = settlementMode === "BHAV_CUT" ? "Bullion Bhav-Cut" : data.method || "Cash";
  const metalType = String(data.metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
  const effectiveDate = data.paymentDate ? new Date(data.paymentDate) : new Date();
  if (Number.isNaN(effectiveDate.getTime())) {
    throw new PurchaseValidationError("Invalid paymentDate supplied.");
  }

  if (data.idempotencyKey) {
    const dup = await tx.supplierPayment.findFirst({
      where: { businessId, idempotencyKey: data.idempotencyKey } as any,
    });
    if (dup) {
      throw new Error(
        "DUPLICATE_SUBMISSION: This supplier payment idempotencyKey was already recorded."
      );
    }
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "suppliers" WHERE id = ${data.supplierId} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  const existingSupplier = await tx.supplier.findFirst({
    where: { id: data.supplierId, businessId },
  });
  if (!existingSupplier) {
    throw new Error("SUPPLIER_NOT_FOUND");
  }

  const outstanding = dec2(existingSupplier.outstandingDue);
  if (!data.allowAdvance && amtDec.gt(outstanding.plus("0.01"))) {
    throw new PurchaseValidationError(
      `Supplier settlement ₹${amtDec.toFixed(2)} exceeds payable balance ₹${outstanding.toFixed(2)}. Enable allowAdvance for advance deposits.`
    );
  }

  // Optional invoice-specific allocation
  if (data.purchaseInvoiceId) {
    const targetInv = await tx.purchaseInvoice.findFirst({
      where: { id: data.purchaseInvoiceId, businessId, supplierId: existingSupplier.id },
    });
    if (!targetInv) {
      throw new Error("NOT_FOUND: Target purchase invoice not found for this supplier.");
    }
    const invDue = dec2(targetInv.balanceDue);
    if (!data.allowAdvance && amtDec.gt(invDue.plus("0.01"))) {
      throw new PurchaseValidationError(
        `Payment ₹${amtDec.toFixed(2)} exceeds invoice ${targetInv.invoiceNumber} balance due ₹${invDue.toFixed(2)}.`
      );
    }
    const nextPaid = dec2(targetInv.amountPaid).plus(amtDec);
    const nextDue = Decimal.max(0, invDue.minus(amtDec)).toDecimalPlaces(2);
    await tx.purchaseInvoice.update({
      where: { id: targetInv.id },
      data: {
        amountPaid: new Prisma.Decimal(nextPaid.toFixed(2)),
        balanceDue: new Prisma.Decimal(nextDue.toFixed(2)),
        status: nextDue.lte(0) ? "paid" : "partial",
      },
    });
  }

  const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SPAY", effectiveDate);
  const creditAcct = settlementMode === "BHAV_CUT" ? "1040" : resolveCashBankAccountCode(method);

  const journalEntry = await postBalancedJournalEntry(tx, businessId, {
    voucherNumber,
    description:
      settlementMode === "BHAV_CUT"
        ? `Supplier Bullion Bhav-Cut (${fineGramsDec.toFixed(3)}g ${metalType} @ ₹${bhavRateDec.toFixed(2)}/g) for ${existingSupplier.name}`
        : `Supplier Settlement for ${existingSupplier.name} via ${method}`,
    date: effectiveDate,
    branchId: branchId ?? null,
    transactionType: settlementMode === "BHAV_CUT" ? "SUPPLIER_BHAV_CUT" : "SUPPLIER_PAYMENT",
    idempotencyKey: data.idempotencyKey ? `spay-jv:${data.idempotencyKey}` : undefined,
    createdById,
    lines: [
      { accountCode: "2010", debit: amtDec, credit: 0 },
      { accountCode: creditAcct, debit: 0, credit: amtDec },
    ],
  });

  const supplier = await tx.supplier.update({
    where: { id: existingSupplier.id },
    data: {
      outstandingDue: { decrement: new Prisma.Decimal(amtDec.toFixed(2)) },
      ...(settlementMode === "BHAV_CUT" && fineGramsDec.gt(0)
        ? metalType === "SILVER"
          ? { fineSilverBalance: { decrement: new Prisma.Decimal(fineGramsDec.toFixed(3)) } }
          : { fineGoldBalance: { decrement: new Prisma.Decimal(fineGramsDec.toFixed(3)) } }
        : {}),
    },
  });

  const payment = await tx.supplierPayment.create({
    data: {
      businessId,
      supplierId: supplier.id,
      amount: new Prisma.Decimal(amtDec.toFixed(2)),
      method,
      date: effectiveDate,
      referenceNo: data.referenceNo || undefined,
      notes:
        settlementMode === "BHAV_CUT" && fineGramsDec.gt(0)
          ? `[Bhav-Cut ${fineGramsDec.toFixed(3)}g ${metalType} @ ₹${bhavRateDec.toFixed(2)}] ${data.notes || ""}`.trim()
          : data.notes || undefined,
      voucherNumber,
      status: "POSTED",
      idempotencyKey: data.idempotencyKey ?? undefined,
      createdById: createdById ?? undefined,
    } as any,
    include: { supplier: { select: { name: true } } },
  });

  return { supplier, payment, journalEntry };
}

export async function reverseSupplierPaymentInTransaction(
  tx: Prisma.TransactionClient,
  params: {
    businessId: string;
    branchId?: string | null;
    createdById?: string;
    payload: unknown;
  }
) {
  const { businessId, createdById, payload } = params;
  const parsed = ReverseSupplierPaymentSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PurchaseValidationError(issue?.message || "Invalid supplier payment reversal payload.");
  }
  const data = parsed.data;
  const anyTx = tx as any;

  const payment = await tx.supplierPayment.findFirst({
    where: { id: data.paymentId, businessId },
    include: { supplier: { select: { id: true, name: true, metalSupplied: true } } },
  });
  if (!payment) {
    throw new Error("NOT_FOUND: Supplier payment record not found.");
  }
  if ((payment as any).status === "REVERSED" || (payment as any).reversedAt) {
    throw new Error("REVERSAL_CONFLICT: This supplier payment has already been reversed.");
  }

  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "suppliers" WHERE id = ${payment.supplierId} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }

  let reversalJournalEntry: any = null;
  const voucherNumber = (payment as any).voucherNumber;
  if (voucherNumber) {
    const origEntry = await tx.journalEntry.findFirst({
      where: { businessId, voucherNumber },
    });
    if (origEntry) {
      reversalJournalEntry = await reverseJournalEntry(tx, businessId, origEntry.id, {
        reason: data.reason,
        date: new Date(),
        idempotencyKey: data.idempotencyKey
          ? `rev-spay-jv:${data.idempotencyKey}`
          : `rev-spay-jv:${payment.id}`,
        createdById,
        voucherPrefix: "SREV",
        transactionType: "SUPPLIER_PAYMENT_REVERSAL",
      });
    }
  }

  const amtDec = dec2(payment.amount);
  const bhavMatch = String(payment.notes || "").match(/^\[Bhav-Cut\s+([0-9.]+)g(?:\s+(GOLD|SILVER))?/i);
  const bhavFineGrams = bhavMatch ? dec3(bhavMatch[1]) : new Decimal(0);
  const bhavMetal =
    bhavMatch?.[2]?.toUpperCase() === "SILVER" ||
    (!bhavMatch?.[2] && (payment as any).supplier?.metalSupplied === "SILVER")
      ? "SILVER"
      : "GOLD";

  const supplier = await tx.supplier.update({
    where: { id: payment.supplierId },
    data: {
      outstandingDue: { increment: new Prisma.Decimal(amtDec.toFixed(2)) },
      ...(bhavFineGrams.gt(0)
        ? bhavMetal === "SILVER"
          ? { fineSilverBalance: { increment: new Prisma.Decimal(bhavFineGrams.toFixed(3)) } }
          : { fineGoldBalance: { increment: new Prisma.Decimal(bhavFineGrams.toFixed(3)) } }
        : {}),
    },
  });

  const reversedAt = new Date();
  const updatedPayment = await tx.supplierPayment.update({
    where: { id: payment.id },
    data: {
      status: "REVERSED",
      reversedById: createdById || "SYSTEM",
      reversedAt,
      notes: payment.notes
        ? `${payment.notes} | REVERSED: ${data.reason}`
        : `REVERSED: ${data.reason}`,
    } as any,
    include: { supplier: { select: { name: true } } },
  });

  return {
    supplier,
    payment: updatedPayment,
    reversalJournalEntry,
  };
}

export function validateNewSupplierPayload(raw: unknown) {
  const parsed = CreateSupplierSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PurchaseValidationError(issue?.message || "Invalid supplier payload.");
  }
  return parsed.data;
}
