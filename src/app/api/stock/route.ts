import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  requireMerchantSession,
  getSessionPermissions,
  requireBranchScope,
  requirePermission,
} from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import { redactRawStockForPermissions } from "@/lib/prismaMappers";
import {
  ApiContractError,
  StockCreateSchema,
  StockPatchSchema,
  StockQuerySchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  parseQueryParams,
  validateWithSchema,
} from "@/lib/api/contracts";
import {
  inferCustodyLocationFromTray,
  recordMetalMovementInTx,
  recordMetalTransferPairInTx,
} from "@/lib/metal/custodyService";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const query = parseQueryParams(request, StockQuerySchema);
    const session = await requireMerchantSession(request);
    const tenantId = session.businessId;
    const perms = getSessionPermissions(session);
    const branchId = await requireBranchScope(request, session);

    const where: any = { businessId: tenantId };
    if (branchId) where.branchId = branchId;
    if (query.status) where.status = query.status;
    if (query.metal) where.metal = query.metal;

    const items = await prisma.stockItem.findMany({
      where,
      include: {
        product: true,
        variant: true,
        supplier: true,
        movements: {
          orderBy: { timestamp: "desc" },
          take: 5,
        },
      },
      orderBy: { dateAcquired: "desc" },
      take: query.limit ?? 200,
      ...(query.offset !== undefined
        ? { skip: query.offset }
        : query.page !== undefined
          ? { skip: (query.page - 1) * (query.limit ?? 200) }
          : {}),
    });

    const sanitizedItems = items.map((item) => redactRawStockForPermissions(item, perms));
    return apiSuccessResponse(
      { count: sanitizedItems.length, items: sanitizedItems },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/stock",
      fallbackMessage: "Failed to query stock items from database.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_INVENTORY", rawBody);
    const resolvedBusinessId = session.businessId;
    const branchId = await requireBranchScope(request, session, rawBody);

    const businessId =
      typeof rawBody.businessId === "string" && rawBody.businessId.trim()
        ? rawBody.businessId.trim()
        : resolvedBusinessId;

    if (businessId !== resolvedBusinessId) {
      throw new ApiContractError(
        "FORBIDDEN",
        "Cross-tenant businessId mismatch is strictly forbidden."
      );
    }

    const access = await checkFeatureAccess(resolvedBusinessId, "module.inventory");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Inventory module disabled for your current subscription plan."
      );
    }

    const body = validateWithSchema(StockCreateSchema, rawBody);
    const {
      barcode,
      sku,
      title,
      category: rawCategory,
      metal: rawMetal,
      purityKey: rawPurityKey,
      grossWeight,
      stoneWeight = 0,
      otherDeductions = 0,
      netWeight,
      fineGoldEq,
      makingType: rawMakingType,
      makingValue = 18,
      acquisitionCost = 0,
      trayLocation: rawTrayLocation,
      huid,
      supplierId,
      stockMode = "single",
      pieceCount,
      isUncountedBulk = false,
      diamondCarats,
      diamondPieces,
      diamondClarity,
      localSourceJeweller,
      notes,
    } = body;

    const category = rawCategory || "Rings";
    const metal = rawMetal || "GOLD";
    const purityKey = rawPurityKey || "22K";
    const makingType = rawMakingType || "PERCENTAGE";
    const trayLocation = rawTrayLocation || "Showcase Tray #1";

    const numGross = grossWeight;
    const numStone = stoneWeight;
    const numDed = otherDeductions;
    const numNet = netWeight;
    const numAcq = acquisitionCost;
    const numMaking = makingValue;
    const numPieces = pieceCount;

    const normalizedMetal = String(metal).toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
    const normalizedMaking =
      String(makingType).toLowerCase() === "per_gram"
        ? "PER_GRAM"
        : String(makingType).toLowerCase() === "fixed"
        ? "FIXED"
        : "PERCENTAGE";

    const created = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

      const stockQuota = await checkUsageLimit(businessId, "limit.stock_items", 1, tx);
      if (!stockQuota.allowed) {
        throw new Error(stockQuota.reason || "Stock inventory allowance reached for your plan tier.");
      }

      let product = await tx.product.findFirst({
        where: { businessId, name: title, category },
      });

      if (!product) {
        product = await tx.product.create({
          data: {
            businessId,
            name: title,
            category,
            metal: normalizedMetal as any,
            defaultPurity: purityKey,
            hsnCode: "7113",
            standardMaking: new Prisma.Decimal(numMaking),
            makingType: normalizedMaking as any,
          },
        });
      }

      const hasVariantMeta =
        stockMode === "bulk_weight" ||
        pieceCount !== undefined ||
        Boolean(isUncountedBulk) ||
        diamondCarats !== undefined ||
        diamondPieces !== undefined ||
        Boolean(diamondClarity) ||
        Boolean(localSourceJeweller) ||
        Boolean(notes);

      let variantId: string | undefined;
      if (hasVariantMeta) {
        const variantAttrs: Record<string, any> = {
          stockMode: stockMode === "bulk_weight" ? "bulk_weight" : "single",
          isUncountedBulk: Boolean(isUncountedBulk),
          ...(pieceCount !== undefined ? { pieceCount: Number(pieceCount) } : {}),
          ...(diamondCarats ? { diamondCarats: Number(diamondCarats) } : {}),
          ...(diamondPieces ? { diamondPieces: Number(diamondPieces) } : {}),
          ...(diamondClarity ? { diamondClarity: String(diamondClarity) } : {}),
          ...(localSourceJeweller ? { localSourceJeweller: String(localSourceJeweller) } : {}),
          ...(notes ? { notes: String(notes) } : {}),
        };
        const variant = await tx.productVariant.upsert({
          where: { productId_sku: { productId: product.id, sku } },
          update: {
            variantName: title,
            referenceWeight: new Prisma.Decimal(netWeight),
            masterBarcode: barcode,
            isSerialized: stockMode !== "bulk_weight",
            attributes: variantAttrs,
          },
          create: {
            productId: product.id,
            sku,
            variantName: title,
            referenceWeight: new Prisma.Decimal(netWeight),
            masterBarcode: barcode,
            isSerialized: stockMode !== "bulk_weight",
            attributes: variantAttrs,
          },
        });
        variantId = variant.id;
      }

      const existingBarcode = await tx.stockItem.findUnique({
        where: { businessId_barcode: { businessId, barcode } },
        include: { variant: true },
      });
      if (existingBarcode) {
        if (existingBarcode.status === "SOLD") {
          throw new Error(
            `SOLD_BARCODE_CONFLICT: Barcode '${barcode}' belongs to a SOLD item and cannot be reintroduced via stock POST. Use an auditable sales return or reintake operation.`
          );
        }
        if (existingBarcode.status !== "IN_SHOWCASE") {
          throw new Error(
            `BARCODE_CONFLICT: Barcode '${barcode}' is currently locked in status '${existingBarcode.status}'.`
          );
        }
        if (existingBarcode.title !== title) {
          throw new Error(
            `BARCODE_CONFLICT: Barcode '${barcode}' is already assigned to '${existingBarcode.title}'.`
          );
        }
        if (stockMode !== "bulk_weight") {
          throw new Error(
            `BARCODE_CONFLICT: Serialized barcode '${barcode}' already exists in showcase.`
          );
        }

        const nextGross = Number(existingBarcode.grossWeight) + numGross;
        const nextNet = Number(existingBarcode.netWeight) + numNet;
        const nextFine = Number(existingBarcode.fineGoldEq) + Number(fineGoldEq || numNet);

        if (existingBarcode.variant && numPieces !== undefined) {
          const prevAttrs =
            existingBarcode.variant.attributes && typeof existingBarcode.variant.attributes === "object"
              ? (existingBarcode.variant.attributes as Record<string, any>)
              : {};
          await tx.productVariant.update({
            where: { id: existingBarcode.variant.id },
            data: {
              attributes: {
                ...prevAttrs,
                pieceCount: Number(prevAttrs.pieceCount || 0) + numPieces,
              },
            },
          });
        }

        const replenished = await tx.stockItem.update({
          where: { id: existingBarcode.id },
          data: {
            grossWeight: new Prisma.Decimal(nextGross),
            netWeight: new Prisma.Decimal(nextNet),
            fineGoldEq: new Prisma.Decimal(nextFine),
            ...(trayLocation ? { trayLocation } : {}),
          },
          include: { product: true, variant: true, supplier: true },
        });

        await tx.stockMovement.create({
          data: {
            stockItemId: replenished.id,
            fromStatus: replenished.status,
            toStatus: replenished.status,
            fromLocation: "PURCHASE_INTAKE",
            toLocation: trayLocation || replenished.trayLocation || "SHOWCASE",
            reason: `Bulk Lot Replenishment (+${numNet.toFixed(3)}g) ${barcode}`,
            referenceType: "BULK_REPLENISHMENT",
          },
        });

        await recordMetalMovementInTx(tx, {
          businessId,
          branchId: branchId || replenished.branchId || null,
          custodyLocation: inferCustodyLocationFromTray(replenished.status, trayLocation || replenished.trayLocation),
          ownershipType: "BUSINESS_OWNED",
          metal: normalizedMetal,
          purityKey,
          grossWeightDelta: numGross,
          netWeightDelta: numNet,
          fineWeightDelta: Number(fineGoldEq || numNet),
          movementKind: "INWARD",
          stockItemId: replenished.id,
          sourceType: "STOCK_INWARD",
          sourceId: replenished.id,
          actorId: session.id || null,
          notes: `Bulk lot replenishment (+${numNet.toFixed(3)}g) ${barcode}`,
        });

        return replenished;
      }

      const stock = await tx.stockItem.create({
        data: {
          businessId,
          branchId: branchId || undefined,
          productId: product.id,
          variantId,
          barcode,
          sku,
          title,
          metal: normalizedMetal as any,
          purityKey,
          grossWeight: new Prisma.Decimal(numGross),
          stoneWeight: new Prisma.Decimal(numStone),
          otherDeductions: new Prisma.Decimal(numDed),
          netWeight: new Prisma.Decimal(numNet),
          fineGoldEq: new Prisma.Decimal(fineGoldEq || numNet),
          makingType: normalizedMaking as any,
          makingValue: new Prisma.Decimal(numMaking),
          acquisitionCost: new Prisma.Decimal(numAcq),
          trayLocation,
          status: "IN_SHOWCASE",
          huid: huid || undefined,
          supplierId: supplierId || undefined,
        },
        include: { product: true, variant: true, supplier: true },
      });

      await tx.stockMovement.create({
        data: {
          stockItemId: stock.id,
          fromStatus: "IN_SHOWCASE",
          toStatus: "IN_SHOWCASE",
          fromLocation: "PURCHASE_INTAKE",
          toLocation: trayLocation || "SHOWCASE",
          reason: `Initial Inwarding ${barcode}`,
          referenceType: "INWARD",
        },
      });

      await recordMetalMovementInTx(tx, {
        businessId,
        branchId: branchId || null,
        custodyLocation: inferCustodyLocationFromTray("IN_SHOWCASE", trayLocation),
        ownershipType: "BUSINESS_OWNED",
        metal: normalizedMetal,
        purityKey,
        grossWeightDelta: numGross,
        netWeightDelta: numNet,
        fineWeightDelta: Number(fineGoldEq || numNet),
        movementKind: "INWARD",
        stockItemId: stock.id,
        sourceType: "STOCK_INWARD",
        sourceId: stock.id,
        actorId: session.id || null,
        notes: `Initial showroom stock inwarding (${barcode})`,
      });

      return stock;
    }, { maxWait: 15000, timeout: 30000 });

    return apiSuccessResponse({ item: created }, { status: 201, requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/stock",
      fallbackMessage: "Failed to inward stock item.",
    });
  }
}

export async function PATCH(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_INVENTORY", rawBody);
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session, rawBody);

    if (rawBody.action === "reintake") {
      await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    }
    if (rawBody.action === "edit_item" && rawBody.acquisitionCost !== undefined) {
      await requirePermission(request, "VIEW_PURCHASE_COSTS", rawBody);
    }

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Inventory module disabled for your current subscription plan."
      );
    }

    const body = validateWithSchema(StockPatchSchema, rawBody);
    const {
      stockItemId,
      barcode,
      action,
      status,
      trayLocation,
      reason: rawReason,
      title,
      purityKey,
      grossWeight,
      stoneWeight,
      otherDeductions,
      netWeight,
      fineGoldEq,
      makingType,
      makingValue,
      acquisitionCost,
      huid,
      stockMode,
      pieceCount,
      isUncountedBulk,
      diamondCarats,
      diamondPieces,
      diamondClarity,
    } = body;
    const reason = rawReason || "Status updated";

    let existing = stockItemId
      ? await prisma.stockItem.findFirst({ where: { id: stockItemId, businessId } })
      : null;

    if (!existing && barcode) {
      existing = await prisma.stockItem.findUnique({
        where: { businessId_barcode: { businessId, barcode } },
      });
    }

    if (!existing) {
      throw new ApiContractError("NOT_FOUND", "Stock item not found");
    }
    if (scopedBranchId && existing.branchId && existing.branchId !== scopedBranchId) {
      throw new ApiContractError(
        "FORBIDDEN",
        `Security Exception: Cross-branch stock modification forbidden for branch '${existing.branchId}'.`
      );
    }

    const ALLOWED_STOCK_TRANSITIONS: Record<string, string[]> = {
      IN_SHOWCASE: ["IN_VAULT", "RESERVED", "WITH_KARIGAR", "IN_REPAIR", "ON_MEMO", "DAMAGED", "RETURNED_TO_SUPPLIER"],
      IN_VAULT: ["IN_SHOWCASE", "RESERVED", "WITH_KARIGAR", "IN_REPAIR", "DAMAGED", "RETURNED_TO_SUPPLIER"],
      RESERVED: ["IN_SHOWCASE", "IN_VAULT"],
      WITH_KARIGAR: ["IN_SHOWCASE", "IN_VAULT", "DAMAGED"],
      IN_REPAIR: ["IN_SHOWCASE", "IN_VAULT", "DAMAGED"],
      ON_MEMO: ["IN_SHOWCASE", "IN_VAULT", "SOLD"],
      DAMAGED: ["IN_VAULT", "IN_REPAIR", "RETURNED_TO_SUPPLIER"],
      SOLD: [],
      RETURNED_TO_SUPPLIER: [],
    };

    if (action === "reintake") {
      if (existing.status !== "SOLD") {
        throw new ApiContractError(
          "CONFLICT",
          `Only SOLD stock items can undergo explicit re-intake (current status: ${existing.status}).`
        );
      }
      const reintaken = await prisma.$transaction(async (tx) => {
        const item = await tx.stockItem.update({
          where: { id: existing.id },
          data: { status: "IN_VAULT", trayLocation: trayLocation || "Vault Safe #Reintake" },
        });
        await tx.stockMovement.create({
          data: {
            stockItemId: existing.id,
            fromStatus: "SOLD",
            toStatus: "IN_VAULT",
            fromLocation: "CUSTOMER",
            toLocation: trayLocation || "Vault Safe #Reintake",
            reason: String(reason).trim(),
            referenceType: "EXPLICIT_REINTAKE",
          },
        });
        await tx.auditLog.create({
          data: {
            userId: session.id || undefined,
            action: "STOCK_EXPLICIT_REINTAKE",
            entityType: "StockItem",
            entityId: existing.id,
            newData: { barcode: existing.barcode, reason: String(reason).trim() },
          },
        });
        await recordMetalTransferPairInTx(tx, {
          businessId,
          branchId: existing.branchId || null,
          fromLocation: "EXTERNAL_SOLD",
          toLocation: "VAULT",
          metal: existing.metal,
          purityKey: existing.purityKey,
          grossWeight: Number(existing.grossWeight || 0),
          netWeight: Number(existing.netWeight || 0),
          fineWeight: Number(existing.fineGoldEq || existing.netWeight || 0),
          movementKind: "SALES_RETURN",
          stockItemId: existing.id,
          sourceType: "STOCK_REINTAKE",
          sourceId: existing.id,
          actorId: session.id || null,
          notes: `Explicit re-intake: ${String(reason).trim()}`,
        });
        return item;
      });
      return apiSuccessResponse({ item: reintaken }, { requestId });
    }

    if (action === "edit_item") {
      if (["SOLD", "IN_REPAIR", "WITH_KARIGAR", "ON_MEMO", "RETURNED_TO_SUPPLIER"].includes(existing.status)) {
        throw new ApiContractError(
          "CONFLICT",
          `Stock item in status '${existing.status}' is locked and cannot be edited directly.`
        );
      }

      const nextGross = grossWeight !== undefined ? Number(grossWeight) : Number(existing.grossWeight);
      const nextStone = stoneWeight !== undefined ? Number(stoneWeight) : Number(existing.stoneWeight);
      const nextDed = otherDeductions !== undefined ? Number(otherDeductions) : Number(existing.otherDeductions);
      const nextNet = netWeight !== undefined ? Number(netWeight) : Number(existing.netWeight);
      const nextAcq = acquisitionCost !== undefined ? Number(acquisitionCost) : Number(existing.acquisitionCost);
      const nextMaking = makingValue !== undefined ? Number(makingValue) : Number(existing.makingValue);

      if (
        !Number.isFinite(nextGross) || nextGross <= 0 ||
        !Number.isFinite(nextNet) || nextNet <= 0 ||
        !Number.isFinite(nextStone) || nextStone < 0 ||
        !Number.isFinite(nextDed) || nextDed < 0 ||
        nextStone + nextDed > nextGross + 0.0001 ||
        nextNet > nextGross + 0.0001 ||
        !Number.isFinite(nextAcq) || nextAcq < 0 ||
        !Number.isFinite(nextMaking) || nextMaking < 0
      ) {
        throw new ApiContractError(
          "VALIDATION_ERROR",
          "Validation Error: Invalid or negative weight, cost, or piece count in edit_item."
        );
      }

      const normalizedMaking = makingType
        ? String(makingType).toLowerCase() === "per_gram"
          ? "PER_GRAM"
          : String(makingType).toLowerCase() === "fixed"
          ? "FIXED"
          : "PERCENTAGE"
        : existing.makingType;

      const updatedItem = await prisma.$transaction(async (tx) => {
        let nextVariantId = existing.variantId;
        if (
          stockMode !== undefined ||
          pieceCount !== undefined ||
          isUncountedBulk !== undefined ||
          diamondCarats !== undefined ||
          diamondPieces !== undefined ||
          diamondClarity !== undefined
        ) {
          const variantAttrs: Record<string, any> = {
            stockMode: stockMode === "bulk_weight" ? "bulk_weight" : "single",
            isUncountedBulk: Boolean(isUncountedBulk),
            ...(pieceCount !== undefined ? { pieceCount: Number(pieceCount) } : {}),
            ...(diamondCarats ? { diamondCarats: Number(diamondCarats) } : {}),
            ...(diamondPieces ? { diamondPieces: Number(diamondPieces) } : {}),
            ...(diamondClarity ? { diamondClarity: String(diamondClarity) } : {}),
          };
          const variant = await tx.productVariant.upsert({
            where: { productId_sku: { productId: existing.productId, sku: existing.sku } },
            update: {
              variantName: title ? String(title) : existing.title,
              isSerialized: stockMode !== "bulk_weight",
              attributes: variantAttrs,
            },
            create: {
              productId: existing.productId,
              sku: existing.sku,
              variantName: title ? String(title) : existing.title,
              isSerialized: stockMode !== "bulk_weight",
              attributes: variantAttrs,
            },
          });
          nextVariantId = variant.id;
        }

        const item = await tx.stockItem.update({
          where: { id: existing.id },
          data: {
            ...(title ? { title: String(title) } : {}),
            ...(purityKey ? { purityKey: String(purityKey) } : {}),
            ...(grossWeight !== undefined ? { grossWeight: new Prisma.Decimal(nextGross) } : {}),
            ...(stoneWeight !== undefined ? { stoneWeight: new Prisma.Decimal(nextStone) } : {}),
            ...(otherDeductions !== undefined
              ? { otherDeductions: new Prisma.Decimal(nextDed) }
              : {}),
            ...(netWeight !== undefined ? { netWeight: new Prisma.Decimal(nextNet) } : {}),
            ...(fineGoldEq !== undefined ? { fineGoldEq: new Prisma.Decimal(fineGoldEq) } : {}),
            makingType: normalizedMaking as any,
            ...(makingValue !== undefined ? { makingValue: new Prisma.Decimal(nextMaking) } : {}),
            ...(acquisitionCost !== undefined
              ? { acquisitionCost: new Prisma.Decimal(nextAcq) }
              : {}),
            ...(trayLocation ? { trayLocation: String(trayLocation) } : {}),
            ...(huid !== undefined ? { huid: huid ? String(huid) : null } : {}),
            ...(nextVariantId ? { variantId: nextVariantId } : {}),
          },
          include: { product: true, variant: true, supplier: true },
        });

        await tx.stockMovement.create({
          data: {
            stockItemId: existing.id,
            fromStatus: existing.status,
            toStatus: existing.status,
            fromLocation: existing.trayLocation || "SHOWCASE",
            toLocation: trayLocation ? String(trayLocation) : existing.trayLocation || "SHOWCASE",
            reason: reason !== "Status updated" ? String(reason) : "Inventory metadata/weight edit",
            referenceType: "ITEM_EDIT",
          },
        });

        const deltaNet = nextNet - Number(existing.netWeight);
        const deltaGross = nextGross - Number(existing.grossWeight);
        if (Math.abs(deltaNet) > 0.001 || Math.abs(deltaGross) > 0.001) {
          await recordMetalMovementInTx(tx, {
            businessId,
            branchId: existing.branchId || null,
            custodyLocation: inferCustodyLocationFromTray(existing.status, trayLocation || existing.trayLocation),
            ownershipType: "BUSINESS_OWNED",
            metal: existing.metal,
            purityKey: existing.purityKey,
            grossWeightDelta: deltaGross,
            netWeightDelta: deltaNet,
            movementKind: "ASSAY_ADJUSTMENT",
            stockItemId: existing.id,
            sourceType: "STOCK_EDIT",
            sourceId: existing.id,
            actorId: session.id || null,
            notes: reason !== "Status updated" ? String(reason) : "Stock item weight adjustment",
          });
        }

        return item;
      });

      return apiSuccessResponse({ item: updatedItem }, { requestId });
    }

    const targetStatus = String(status || "IN_SHOWCASE").toUpperCase();
    const allowedNext = ALLOWED_STOCK_TRANSITIONS[existing.status] || [];
    if (targetStatus !== existing.status && !allowedNext.includes(targetStatus)) {
      throw new ApiContractError(
        "CONFLICT",
        `Invalid stock state transition: '${existing.status}' -> '${targetStatus}' is not permitted.`
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const item = await tx.stockItem.update({
        where: { id: existing.id },
        data: {
          status: targetStatus as any,
          ...(trayLocation ? { trayLocation } : {}),
        },
      });

      await tx.stockMovement.create({
        data: {
          stockItemId: existing.id,
          fromStatus: existing.status,
          toStatus: targetStatus as any,
          fromLocation: existing.trayLocation || "SHOWCASE",
          toLocation: trayLocation || existing.trayLocation || "SHOWCASE",
          reason,
          referenceType: "MANUAL_STATUS_CHANGE",
        },
      });

      const fromCustody = inferCustodyLocationFromTray(existing.status, existing.trayLocation);
      const toCustody = inferCustodyLocationFromTray(targetStatus, trayLocation || existing.trayLocation);
      if (fromCustody !== toCustody) {
        await recordMetalTransferPairInTx(tx, {
          businessId,
          branchId: existing.branchId || null,
          fromLocation: fromCustody,
          toLocation: toCustody,
          metal: existing.metal,
          purityKey: existing.purityKey,
          grossWeight: Number(existing.grossWeight || 0),
          netWeight: Number(existing.netWeight || 0),
          fineWeight: Number(existing.fineGoldEq || existing.netWeight || 0),
          movementKind: "TRANSFER",
          stockItemId: existing.id,
          sourceType: "STOCK_TRANSFER",
          sourceId: existing.id,
          actorId: session.id || null,
          notes: reason,
        });
      }

      return item;
    });

    return apiSuccessResponse({ item: updated }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "PATCH /api/stock",
      fallbackMessage: "Failed to update stock item.",
    });
  }
}
