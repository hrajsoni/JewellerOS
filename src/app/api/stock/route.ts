import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { resolveRequestBusinessId, requireMerchantBusinessId, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const metal = searchParams.get("metal");

    const where: any = { businessId: tenantId };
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

    return NextResponse.json({ success: true, count: items.length, items });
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
    const resolvedBusinessId = await resolveRequestBusinessId(request, body);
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

    if (!barcode || !sku || !title || !grossWeight || !netWeight) {
      return NextResponse.json(
        { error: "Barcode, SKU, title, grossWeight, and netWeight are required." },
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
      });
      if (existingBarcode && existingBarcode.title !== title) {
        throw new Error(
          `BARCODE_CONFLICT: Barcode '${barcode}' is already assigned to '${existingBarcode.title}'.`
        );
      }

      // Create StockItem
      const stock = await tx.stockItem.upsert({
        where: { businessId_barcode: { businessId, barcode } },
        update: {
          status: "IN_SHOWCASE",
          trayLocation,
          ...(variantId ? { variantId } : {}),
        },
        create: {
          businessId,
          productId: product.id,
          variantId,
          barcode,
          sku,
          title,
          metal: normalizedMetal as any,
          purityKey,
          grossWeight: new Prisma.Decimal(grossWeight),
          stoneWeight: new Prisma.Decimal(stoneWeight),
          otherDeductions: new Prisma.Decimal(otherDeductions),
          netWeight: new Prisma.Decimal(netWeight),
          fineGoldEq: new Prisma.Decimal(fineGoldEq || netWeight),
          makingType: normalizedMaking as any,
          makingValue: new Prisma.Decimal(makingValue),
          acquisitionCost: new Prisma.Decimal(acquisitionCost),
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
    if (String(error?.message || error).includes("BARCODE_CONFLICT")) {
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
    const businessId = await requireMerchantBusinessId(request, body);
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

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Inventory module disabled for your current subscription plan." },
        { status: 403 }
      );
    }

    if (action === "edit_item") {
      const normalizedMaking = makingType
        ? String(makingType).toLowerCase() === "per_gram"
          ? "PER_GRAM"
          : String(makingType).toLowerCase() === "fixed"
          ? "FIXED"
          : "PERCENTAGE"
        : existing.makingType;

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
        const variant = await prisma.productVariant.upsert({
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

      const updatedItem = await prisma.stockItem.update({
        where: { id: existing.id },
        data: {
          ...(title ? { title: String(title) } : {}),
          ...(purityKey ? { purityKey: String(purityKey) } : {}),
          ...(grossWeight !== undefined ? { grossWeight: new Prisma.Decimal(grossWeight) } : {}),
          ...(stoneWeight !== undefined ? { stoneWeight: new Prisma.Decimal(stoneWeight) } : {}),
          ...(otherDeductions !== undefined
            ? { otherDeductions: new Prisma.Decimal(otherDeductions) }
            : {}),
          ...(netWeight !== undefined ? { netWeight: new Prisma.Decimal(netWeight) } : {}),
          ...(fineGoldEq !== undefined ? { fineGoldEq: new Prisma.Decimal(fineGoldEq) } : {}),
          makingType: normalizedMaking as any,
          ...(makingValue !== undefined ? { makingValue: new Prisma.Decimal(makingValue) } : {}),
          ...(acquisitionCost !== undefined
            ? { acquisitionCost: new Prisma.Decimal(acquisitionCost) }
            : {}),
          ...(trayLocation ? { trayLocation: String(trayLocation) } : {}),
          ...(huid !== undefined ? { huid: huid ? String(huid) : null } : {}),
          ...(nextVariantId ? { variantId: nextVariantId } : {}),
        },
        include: { product: true, variant: true, supplier: true },
      });

      return NextResponse.json({ success: true, item: updatedItem });
    }

    const targetStatus = String(status || "IN_SHOWCASE").toUpperCase();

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
