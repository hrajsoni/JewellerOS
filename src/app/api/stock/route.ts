import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  requireMerchantSession,
  getSessionPermissions,
  requireBranchScope,
  requirePermission,
  authErrorResponse,
} from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import { redactRawStockForPermissions } from "@/lib/prismaMappers";

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const tenantId = session.businessId;
    const perms = getSessionPermissions(session);
    const branchId = await requireBranchScope(request, session);
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const metal = searchParams.get("metal");

    const where: any = { businessId: tenantId };
    if (branchId) where.branchId = branchId;
    if (status) where.status = status;
    if (metal) where.metal = metal;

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
      take: 200,
    });

    const sanitizedItems = items.map((item) => redactRawStockForPermissions(item, perms));
    return NextResponse.json({ success: true, count: sanitizedItems.length, items: sanitizedItems });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to query stock items from database.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_INVENTORY", body);
    const resolvedBusinessId = session.businessId;
    const branchId = await requireBranchScope(request, session, body);
    const {
      businessId = resolvedBusinessId,
      barcode,
      sku,
      title,
      category = "Rings",
      metal = "GOLD",
      purityKey = "22K",
      grossWeight,
      stoneWeight = 0,
      otherDeductions = 0,
      netWeight,
      fineGoldEq,
      makingType = "PERCENTAGE",
      makingValue = 18,
      acquisitionCost = 0,
      trayLocation = "Showcase Tray #1",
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

    if (businessId && businessId !== resolvedBusinessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }

    const access = await checkFeatureAccess(resolvedBusinessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Inventory module disabled for your current subscription plan." },
        { status: 403 }
      );
    }

    if (!barcode || !sku || !title || grossWeight === undefined || netWeight === undefined) {
      return NextResponse.json(
        { error: "Barcode, SKU, title, grossWeight, and netWeight are required." },
        { status: 400 }
      );
    }

    const numGross = Number(grossWeight);
    const numStone = Number(stoneWeight || 0);
    const numDed = Number(otherDeductions || 0);
    const numNet = Number(netWeight);
    const numAcq = Number(acquisitionCost || 0);
    const numMaking = Number(makingValue || 0);
    const numPieces = pieceCount !== undefined && pieceCount !== null ? Number(pieceCount) : undefined;

    if (
      !Number.isFinite(numGross) || numGross <= 0 ||
      !Number.isFinite(numNet) || numNet <= 0 ||
      !Number.isFinite(numStone) || numStone < 0 ||
      !Number.isFinite(numDed) || numDed < 0 ||
      numStone + numDed > numGross + 0.0001 ||
      numNet > numGross + 0.0001 ||
      !Number.isFinite(numAcq) || numAcq < 0 ||
      !Number.isFinite(numMaking) || numMaking < 0 ||
      (numPieces !== undefined && (!Number.isFinite(numPieces) || numPieces < 0))
    ) {
      return NextResponse.json(
        { error: "Validation Error: Invalid or negative stock weight, deduction, cost, or piece quantity." },
        { status: 400 }
      );
    }

    const normalizedMetal = String(metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
    const normalizedMaking =
      String(makingType).toLowerCase() === "per_gram"
        ? "PER_GRAM"
        : String(makingType).toLowerCase() === "fixed"
        ? "FIXED"
        : "PERCENTAGE";

    const created = await prisma.$transaction(async (tx) => {
      // 1. Concurrency Lock: Serializes concurrent stock creation for this business
      await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

      // 2. Transactional Quota Check
      const stockQuota = await checkUsageLimit(businessId, "limit.stock_items", 1, tx);
      if (!stockQuota.allowed) {
        throw new Error(stockQuota.reason || "Stock inventory allowance reached for your plan tier.");
      }

      // Find or create category product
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
            standardMaking: new Prisma.Decimal(makingValue),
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
          ...(pieceCount !== undefined && pieceCount !== null ? { pieceCount: Number(pieceCount) } : {}),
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

        // Bulk-weight replenishment on existing IN_SHOWCASE lot: increment weights & pieces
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

        return replenished;
      }

      // Create new StockItem (never silently overwrites SOLD or existing serialized barcodes)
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

      // Record Initial Inward Movement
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

      return stock;
    }, { maxWait: 15000, timeout: 30000 });

    return NextResponse.json({ success: true, item: created }, { status: 201 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (String(error?.message || error).includes("allowance reached")) {
      return NextResponse.json(
        { error: error?.message || "Stock item allowance reached for your plan tier." },
        { status: 403 }
      );
    }
    if (
      String(error?.message || error).includes("BARCODE_CONFLICT") ||
      String(error?.message || error).includes("SOLD_BARCODE_CONFLICT")
    ) {
      return NextResponse.json(
        { error: error?.message || "Duplicate barcode conflict." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Failed to inward stock item.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_INVENTORY", body);
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session, body);
    const {
      stockItemId,
      barcode,
      action,
      status,
      trayLocation,
      reason = "Status updated",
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

    if (!stockItemId && !barcode) {
      return NextResponse.json({ error: "stockItemId or barcode required" }, { status: 400 });
    }

    let existing = stockItemId
      ? await prisma.stockItem.findFirst({ where: { id: stockItemId, businessId } })
      : null;

    if (!existing && barcode) {
      existing = await prisma.stockItem.findUnique({
        where: { businessId_barcode: { businessId, barcode } },
      });
    }

    if (!existing) {
      return NextResponse.json({ error: "Stock item not found" }, { status: 404 });
    }
    if (scopedBranchId && existing.branchId && existing.branchId !== scopedBranchId) {
      return NextResponse.json(
        { error: `Security Exception: Cross-branch stock modification forbidden for branch '${existing.branchId}'.` },
        { status: 403 }
      );
    }

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Inventory module disabled for your current subscription plan." },
        { status: 403 }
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
      await requirePermission(request, "MANAGE_EMPLOYEES", body);
      if (existing.status !== "SOLD") {
        return NextResponse.json(
          { error: `Only SOLD stock items can undergo explicit re-intake (current status: ${existing.status}).` },
          { status: 409 }
        );
      }
      if (!reason || String(reason).trim().length < 5 || reason === "Status updated") {
        return NextResponse.json(
          { error: "An explicit audit reason (at least 5 characters) is required for SOLD stock re-intake." },
          { status: 400 }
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
        return item;
      });
      return NextResponse.json({ success: true, item: reintaken });
    }

    if (action === "edit_item") {
      if (["SOLD", "IN_REPAIR", "WITH_KARIGAR", "ON_MEMO", "RETURNED_TO_SUPPLIER"].includes(existing.status)) {
        return NextResponse.json(
          { error: `Stock item in status '${existing.status}' is locked and cannot be edited directly.` },
          { status: 409 }
        );
      }
      if (acquisitionCost !== undefined) {
        await requirePermission(request, "VIEW_PURCHASE_COSTS", body);
      }

      const nextGross = grossWeight !== undefined ? Number(grossWeight) : Number(existing.grossWeight);
      const nextStone = stoneWeight !== undefined ? Number(stoneWeight) : Number(existing.stoneWeight);
      const nextDed = otherDeductions !== undefined ? Number(otherDeductions) : Number(existing.otherDeductions);
      const nextNet = netWeight !== undefined ? Number(netWeight) : Number(existing.netWeight);
      const nextAcq = acquisitionCost !== undefined ? Number(acquisitionCost) : Number(existing.acquisitionCost);
      const nextMaking = makingValue !== undefined ? Number(makingValue) : Number(existing.makingValue);
      const nextPieceCount = pieceCount !== undefined && pieceCount !== null ? Number(pieceCount) : undefined;

      if (
        !Number.isFinite(nextGross) || nextGross <= 0 ||
        !Number.isFinite(nextNet) || nextNet <= 0 ||
        !Number.isFinite(nextStone) || nextStone < 0 ||
        !Number.isFinite(nextDed) || nextDed < 0 ||
        nextStone + nextDed > nextGross + 0.0001 ||
        nextNet > nextGross + 0.0001 ||
        !Number.isFinite(nextAcq) || nextAcq < 0 ||
        !Number.isFinite(nextMaking) || nextMaking < 0 ||
        (nextPieceCount !== undefined && (!Number.isFinite(nextPieceCount) || nextPieceCount < 0))
      ) {
        return NextResponse.json(
          { error: "Validation Error: Invalid or negative weight, cost, or piece count in edit_item." },
          { status: 400 }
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
            ...(pieceCount !== undefined && pieceCount !== null ? { pieceCount: Number(pieceCount) } : {}),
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

        return item;
      });

      return NextResponse.json({ success: true, item: updatedItem });
    }

    const targetStatus = String(status || "IN_SHOWCASE").toUpperCase();
    const allowedNext = ALLOWED_STOCK_TRANSITIONS[existing.status] || [];
    if (targetStatus !== existing.status && !allowedNext.includes(targetStatus)) {
      return NextResponse.json(
        {
          error: `Invalid stock state transition: '${existing.status}' -> '${targetStatus}' is not permitted.`,
        },
        { status: 409 }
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

      return item;
    });

    return NextResponse.json({ success: true, item: updated });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to update stock item.", details: String(error) },
      { status: 500 }
    );
  }
}
