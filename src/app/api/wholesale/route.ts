import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbMemo, mapDbB2BPartner, mapDbStockItem } from "@/lib/prismaMappers";
import { encodeMemoNotesWithLenDen, decodeMemoNotesWithLenDen, LenDenSoldLine, LenDenSettlementRecord } from "@/modules/wholesale/types";
import { ensureBusinessRecord, postBalancedJournalEntry } from "@/lib/prismaBusinessHelper";
import {
  requirePermission,
  requireAnyPermission,
} from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import { assertLaunchModuleEnabled } from "@/lib/featureFlags";
import {
  ApiContractError,
  PaginationQuerySchema,
  WholesaleActionSchema,
  WholesalePatchSchema,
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
    const query = parseQueryParams(request, PaginationQuerySchema);
    const session = await requireAnyPermission(request, ["VIEW_PURCHASE_COSTS", "MANAGE_INVENTORY"]);
    const flagGate = assertLaunchModuleEnabled("wholesale");
    if (!flagGate.allowed) {
      throw new ApiContractError("FORBIDDEN", flagGate.reason || "Wholesale disabled by launch gate.");
    }
    const tenantId = session.businessId;

    const [memos, partners] = await Promise.all([
      prisma.consignmentMemo.findMany({
        where: { businessId: tenantId },
        include: { items: true },
        orderBy: { issueDate: "desc" },
        take: query.limit ?? 100,
      }),
      prisma.b2BPartner.findMany({
        where: { businessId: tenantId },
        include: { _count: { select: { memos: true } } },
        orderBy: { businessName: "asc" },
      }),
    ]);

    return apiSuccessResponse(
      {
        memos: memos.map(mapDbMemo),
        partners: partners.map(mapDbB2BPartner),
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/wholesale",
      fallbackMessage: "Failed to fetch wholesale memos.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_INVENTORY", rawBody);
    const businessId = session.businessId;
    if (rawBody?.businessId && rawBody.businessId !== businessId) {
      throw new ApiContractError(
        "FORBIDDEN",
        "Cross-tenant businessId mismatch is strictly forbidden."
      );
    }

    const access = await checkFeatureAccess(businessId, "module.consignment");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Wholesale & consignment module requires Growth or Enterprise plan."
      );
    }

    const body = validateWithSchema(WholesaleActionSchema, rawBody);
    const { action, payload = {} as Record<string, any> } = body;

    await ensureBusinessRecord(businessId);

    if (action === "add_partner") {
      const partner = await prisma.b2BPartner.create({
        data: {
          businessId,
          businessName: payload.businessName,
          contactPerson: payload.contactPerson || payload.businessName,
          phone: payload.phone || "",
          city: payload.city || "Jaipur",
          address: payload.address || undefined,
          gstin: payload.gstin || undefined,
        },
      });
      return NextResponse.json({ success: true, partner: mapDbB2BPartner(partner) }, { status: 201 });
    }

    if (action === "local_purchase") {
      const localName = String(payload.localJewellerName || "").trim();
      const itemName = String(payload.itemName || "").trim();
      const netWeight = Number(payload.netWeight || 0);
      const grossWeight = Number(payload.grossWeight || netWeight);
      if (!localName || !itemName || netWeight <= 0) {
        return NextResponse.json(
          { error: "Local jeweller name, item name, and weight are required." },
          { status: 400 }
        );
      }

      const category = String(payload.category || "Rings");
      const normalizedMetal = String(payload.metal || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
      const purity = String(payload.purity || "22K");
      const tunchPercent = Number(payload.tunchPercent || 91.6);
      const wastagePercent = Number(payload.wastagePercent || 0);
      const ratePerGram = Number(payload.ratePerGram || 0);
      const fineWeight = Number(((netWeight * (tunchPercent + wastagePercent)) / 100).toFixed(3));
      const totalCost = Math.round(Number(payload.totalCost || fineWeight * ratePerGram));
      const pieceCount = Math.max(1, Number(payload.pieceCount || 1));
      const alreadySold = Boolean(payload.alreadySoldToCustomer);
      const stockStatus = alreadySold ? "SOLD" : "IN_SHOWCASE";
      const trayLocation = alreadySold
        ? `Sold (Local Purchase · ${localName})`
        : String(payload.trayLocation || `Local Purchase · ${localName}`);

      const result = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

        const stockQuota = await checkUsageLimit(businessId, "limit.stock_items", 1, tx);
        if (!stockQuota.allowed) {
          throw new Error(stockQuota.reason || "Stock inventory allowance reached for your plan tier.");
        }

        let supplier = await tx.supplier.findFirst({
          where: { businessId, name: { equals: localName, mode: "insensitive" } },
        });
        if (!supplier) {
          supplier = await tx.supplier.create({
            data: {
              businessId,
              name: localName,
              contactPerson: localName,
              phone: String(payload.localJewellerPhone || ""),
              city: String(payload.localJewellerCity || "Local Sarafa"),
              metalSupplied: normalizedMetal as any,
              outstandingDue: new Prisma.Decimal(totalCost),
              fineGoldBalance: new Prisma.Decimal(normalizedMetal === "GOLD" ? fineWeight : 0),
              fineSilverBalance: new Prisma.Decimal(normalizedMetal === "SILVER" ? fineWeight : 0),
            },
          });
        } else {
          supplier = await tx.supplier.update({
            where: { id: supplier.id },
            data: {
              outstandingDue: { increment: new Prisma.Decimal(totalCost) },
            },
          });
        }

        const purchaseInvNumber = `PUR-LOC-${Date.now().toString().slice(-6)}`;
        await tx.purchaseInvoice.create({
          data: {
            businessId,
            supplierId: supplier.id,
            invoiceNumber: purchaseInvNumber,
            supplierName: supplier.name,
            itemsSubtotal: new Prisma.Decimal(totalCost),
            totalMaking: new Prisma.Decimal(0),
            totalGst: new Prisma.Decimal(0),
            grandTotal: new Prisma.Decimal(totalCost),
            amountPaid: new Prisma.Decimal(0),
            balanceDue: new Prisma.Decimal(totalCost),
            paymentMethod: "Credit",
            status: "credit",
            items: {
              create: [
                {
                  description: `${itemName} (From ${localName})`,
                  category,
                  metal: normalizedMetal as any,
                  purity,
                  grossWeight: new Prisma.Decimal(grossWeight),
                  stoneWeight: new Prisma.Decimal(Math.max(0, grossWeight - netWeight)),
                  netWeight: new Prisma.Decimal(netWeight),
                  fineWeight: new Prisma.Decimal(fineWeight),
                  metalRate: new Prisma.Decimal(ratePerGram),
                  makingRate: new Prisma.Decimal(wastagePercent),
                  subtotal: new Prisma.Decimal(totalCost),
                  trayLocation,
                },
              ],
            },
          },
        });

        let product = await tx.product.findFirst({
          where: { businessId, name: `${itemName} (From ${localName})`, category },
        });
        if (!product) {
          product = await tx.product.create({
            data: {
              businessId,
              name: `${itemName} (From ${localName})`,
              category,
              metal: normalizedMetal as any,
              defaultPurity: purity,
              hsnCode: "7113",
              standardMaking: new Prisma.Decimal(wastagePercent),
              makingType: "PERCENTAGE",
            },
          });
        }

        const sku = `LOC-${Date.now().toString().slice(-6)}`;
        const barcode = `890${Date.now().toString().slice(-7)}`;
        const variant = await tx.productVariant.upsert({
          where: { productId_sku: { productId: product.id, sku } },
          update: {
            variantName: `${itemName} (From ${localName})`,
            isSerialized: pieceCount === 1,
            attributes: {
              stockMode: pieceCount > 1 ? "bulk_weight" : "single",
              pieceCount,
              localSourceJeweller: localName,
              tunchPercent,
              wastagePercent,
              ...(payload.notes ? { notes: String(payload.notes) } : {}),
            },
          },
          create: {
            productId: product.id,
            sku,
            variantName: `${itemName} (From ${localName})`,
            isSerialized: pieceCount === 1,
            attributes: {
              stockMode: pieceCount > 1 ? "bulk_weight" : "single",
              pieceCount,
              localSourceJeweller: localName,
              tunchPercent,
              wastagePercent,
              ...(payload.notes ? { notes: String(payload.notes) } : {}),
            },
          },
        });

        const stock = await tx.stockItem.create({
          data: {
            businessId,
            productId: product.id,
            variantId: variant.id,
            barcode,
            sku,
            title: `${itemName} (From ${localName})`,
            metal: normalizedMetal as any,
            purityKey: purity,
            grossWeight: new Prisma.Decimal(grossWeight),
            stoneWeight: new Prisma.Decimal(Math.max(0, grossWeight - netWeight)),
            otherDeductions: new Prisma.Decimal(0),
            netWeight: new Prisma.Decimal(netWeight),
            fineGoldEq: new Prisma.Decimal(fineWeight),
            makingType: "PERCENTAGE",
            makingValue: new Prisma.Decimal(wastagePercent),
            acquisitionCost: new Prisma.Decimal(totalCost),
            trayLocation,
            status: stockStatus as any,
            supplierId: supplier.id,
          },
          include: { product: true, variant: true, supplier: true },
        });

        await tx.stockMovement.create({
          data: {
            stockItemId: stock.id,
            fromStatus: "IN_SHOWCASE",
            toStatus: stockStatus as any,
            fromLocation: `LOCAL JEWELLER: ${localName}`,
            toLocation: trayLocation,
            reason: alreadySold
              ? `Local wholesale inward & retail sale reconciliation (${purchaseInvNumber})`
              : `Local wholesale inward to showcase (${purchaseInvNumber})`,
            referenceType: "LOCAL_WHOLESALE_PURCHASE",
            referenceId: purchaseInvNumber,
          },
        });

        await recordMetalMovementInTx(tx, {
          businessId,
          branchId: stock.branchId || null,
          custodyLocation: alreadySold
            ? "EXTERNAL_SOLD"
            : inferCustodyLocationFromTray(stockStatus, trayLocation),
          ownershipType: "BUSINESS_OWNED",
          metal: normalizedMetal,
          purityKey: purity,
          grossWeightDelta: grossWeight,
          netWeightDelta: netWeight,
          fineWeightDelta: fineWeight,
          movementKind: alreadySold ? "SALE" : "INWARD",
          stockItemId: stock.id,
          sourceType: "WHOLESALE",
          sourceId: stock.id,
          actorId: session.id || null,
          notes: `Local wholesale inward (${localName})`,
        });

        return stock;
      });

      return NextResponse.json(
        { success: true, stockItem: mapDbStockItem(result) },
        { status: 201 }
      );
    }

    const partnerName = payload.jewellerPartnerName || body.jewellerPartnerName;
    const items = Array.isArray(payload.items) ? payload.items : Array.isArray(body.items) ? body.items : [];
    if (!partnerName || !items.length) {
      return NextResponse.json(
        { error: "jewellerPartnerName and at least one consignment item are required." },
        { status: 400 }
      );
    }

    const issueDate = new Date();
    const validUntil = new Date(issueDate);
    validUntil.setDate(validUntil.getDate() + Number(payload.validDays || 15));

    const totalPieces = items.length;
    const totalGrossWeight = items.reduce((s: number, it: any) => s + Number(it.grossWeight || 0), 0);
    const totalNetWeight = items.reduce((s: number, it: any) => s + Number(it.netWeight || 0), 0);
    const totalFineWeight = items.reduce((s: number, it: any) => s + Number(it.fineWeight || 0), 0);
    const totalEstimatedValue = items.reduce((s: number, it: any) => s + Number(it.totalValue || 0), 0);

    const memoNumber =
      payload.memoNumber || `MEMO-${issueDate.getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const memo = await prisma.$transaction(async (tx) => {
      // Strictly verify any linked stockItemId belongs to this showroom before creating memo
      for (const it of items) {
        if (it.stockItemId) {
          const ownedStock = await tx.stockItem.findFirst({
            where: { id: String(it.stockItemId), businessId },
            select: { id: true },
          });
          if (!ownedStock) {
            throw new Error("Security Exception: Stock item not found in your showroom.");
          }
        }
      }

      const created = await tx.consignmentMemo.create({
        data: {
          businessId,
          memoNumber,
          partnerName,
          partnerPhone: payload.jewellerPhone || "",
          partnerCity: payload.jewellerCity || "Jaipur",
          partnerGstin: payload.jewellerGstin || undefined,
          issueDate,
          validUntilDate: validUntil,
          totalPieces,
          totalGrossWeight: new Prisma.Decimal(totalGrossWeight),
          totalNetWeight: new Prisma.Decimal(totalNetWeight),
          totalFineWeight: new Prisma.Decimal(totalFineWeight),
          totalEstimatedValue: new Prisma.Decimal(totalEstimatedValue),
          status: "active_issued",
          notes: payload.notes || undefined,
          items: {
            create: items.map((it: any) => ({
              stockItemId: it.stockItemId || undefined,
              sku: it.sku || undefined,
              barcode: it.barcode || undefined,
              name: it.name,
              category: it.category || "Chains",
              metal: String(it.metal || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
              purity: it.purity || "22K",
              grossWeight: new Prisma.Decimal(it.grossWeight || 0),
              netWeight: new Prisma.Decimal(it.netWeight || 0),
              fineWeight: new Prisma.Decimal(it.fineWeight || 0),
              wholesaleRate: new Prisma.Decimal(it.wholesaleRate || 0),
              totalValue: new Prisma.Decimal(it.totalValue || 0),
              status: "on_memo",
            })),
          },
        },
        include: { items: true },
      });

      // Mark referenced stock items as ON_MEMO (strictly scoped to businessId)
      for (const it of items) {
        if (it.stockItemId) {
          await tx.stockItem
            .updateMany({
              where: { id: it.stockItemId, businessId },
              data: { status: "ON_MEMO" },
            })
            .catch(() => {});
        }
        await recordMetalTransferPairInTx(tx, {
          businessId,
          fromLocation: "SHOWCASE",
          toLocation: "WHOLESALE_MEMO",
          metal: String(it.metal || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
          purityKey: it.purity || "22K",
          grossWeight: Number(it.grossWeight || it.netWeight || 0),
          netWeight: Number(it.netWeight || 0),
          fineWeight: Number(it.fineWeight || 0) || undefined,
          movementKind: "WHOLESALE_MEMO_OUT",
          stockItemId: it.stockItemId || null,
          sourceType: "WHOLESALE",
          sourceId: created.id,
          actorId: session.id || null,
          notes: `Wholesale memo dispatch ${memoNumber} to ${partnerName}: ${it.name}`,
        });
      }

      return created;
    });

    return apiSuccessResponse({ memo: mapDbMemo(memo) }, { status: 201, requestId });
  } catch (error: any) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/wholesale",
      fallbackMessage: "Failed to create wholesale memo.",
    });
  }
}

export async function PATCH(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_INVENTORY", rawBody);
    const businessId = session.businessId;

    const access = await checkFeatureAccess(businessId, "module.consignment");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Wholesale & consignment module requires Growth or Enterprise plan."
      );
    }

    const body = validateWithSchema(WholesalePatchSchema, rawBody);
    const { action, memoId, itemIds = [], invoiceNumber, returnedWeight, returnedPieces, soldLines, notes } = body;

    const existingMemo = await prisma.consignmentMemo.findFirst({
      where: { id: memoId, businessId },
      include: { items: true },
    });
    if (!existingMemo) {
      throw new ApiContractError("NOT_FOUND", "Wholesale memo not found.");
    }

    if (action === "settle_lenden") {
      const parsedSoldLines: LenDenSoldLine[] = (Array.isArray(soldLines) ? soldLines : [])
        .filter((l: any) => Number(l.weight) > 0)
        .map((l: any, idx: number) => {
          const w = Number(Number(l.weight).toFixed(3));
          const tunch = Number(l.tunchPercent || 0);
          const wastage = Number(l.wastagePercent || 0);
          const fineGoldWeight = Number(((w * (tunch + wastage)) / 100).toFixed(3));
          const ratePerGram = Number(l.ratePerGram || 0);
          return {
            id: `ldline-${Date.now()}-${idx}`,
            itemName: String(l.itemName || "Assorted Gold Ornament").trim(),
            pieces: Math.max(1, Number(l.pieces || 1)),
            weight: w,
            tunchPercent: tunch,
            wastagePercent: wastage,
            fineGoldWeight,
            ratePerGram,
            lineAmount: Math.round(fineGoldWeight * ratePerGram),
          };
        });

      const retWt = Math.max(0, Number(Number(returnedWeight || 0).toFixed(3)));
      const soldTotalWeight = Number(parsedSoldLines.reduce((s, l) => s + l.weight, 0).toFixed(3));
      const soldTotalPieces = parsedSoldLines.reduce((s, l) => s + l.pieces, 0);
      const totalFinePayable = Number(
        parsedSoldLines.reduce((s, l) => s + l.fineGoldWeight, 0).toFixed(3)
      );
      const totalBillAmount = parsedSoldLines.reduce((s, l) => s + l.lineAmount, 0);
      const genInvoiceNum =
        invoiceNumber ||
        (totalBillAmount > 0 ? `WH-LD-${Date.now().toString().slice(-4)}` : undefined);

      const updated = await prisma.$transaction(async (tx) => {
        const activeItems = existingMemo.items.filter((i) => i.status === "on_memo");
        const activeWeight = activeItems.reduce((s, i) => s + Number(i.netWeight), 0);
        const activeFine = activeItems.reduce((s, i) => s + Number(i.fineWeight), 0);
        const activeValue = activeItems.reduce((s, i) => s + Number(i.totalValue), 0);
        const avgMetal = activeItems[0]?.metal || "GOLD";
        const avgPurity = activeItems[0]?.purity || "22K (916)";
        const avgCategory = activeItems[0]?.category || "Assorted";
        const avgRate = Number(activeItems[0]?.wholesaleRate || parsedSoldLines[0]?.ratePerGram || 11250);

        const remainingWeight = Math.max(
          0,
          Number((activeWeight - retWt - soldTotalWeight).toFixed(3))
        );

        // Replace currently active on_memo items with settled + returned + remaining balance rows
        if (activeItems.length > 0) {
          await tx.consignmentMemoItem.deleteMany({
            where: { memoId, id: { in: activeItems.map((i) => i.id) } },
          });
        }

        const newRows: Prisma.ConsignmentMemoItemCreateManyInput[] = [];

        if (retWt > 0) {
          newRows.push({
            memoId,
            stockItemId: activeItems.length === 1 ? activeItems[0].stockItemId : null,
            name: `Returned Weight from ${existingMemo.partnerName}${
              returnedPieces ? ` (${returnedPieces} pcs)` : ""
            }`,
            category: avgCategory,
            metal: avgMetal as any,
            purity: avgPurity,
            grossWeight: new Prisma.Decimal(retWt),
            netWeight: new Prisma.Decimal(retWt),
            fineWeight: new Prisma.Decimal(
              activeWeight > 0 ? Number(((activeFine * retWt) / activeWeight).toFixed(3)) : retWt
            ),
            wholesaleRate: new Prisma.Decimal(avgRate),
            totalValue: new Prisma.Decimal(
              activeWeight > 0 ? Math.round((activeValue * retWt) / activeWeight) : 0
            ),
            status: "returned_to_stock",
          });
        }

        for (const sl of parsedSoldLines) {
          newRows.push({
            memoId,
            name: `${sl.itemName} (${sl.pieces} pc · ${sl.tunchPercent}%+${sl.wastagePercent}% Wastage)`,
            category: "Wholesale Sold",
            metal: avgMetal as any,
            purity: `${sl.tunchPercent}%`,
            grossWeight: new Prisma.Decimal(sl.weight),
            netWeight: new Prisma.Decimal(sl.weight),
            fineWeight: new Prisma.Decimal(sl.fineGoldWeight),
            wholesaleRate: new Prisma.Decimal(sl.ratePerGram),
            totalValue: new Prisma.Decimal(sl.lineAmount),
            status: "sold_billed",
          });
        }

        if (remainingWeight > 0.001) {
          newRows.push({
            memoId,
            name: `Pending Dispatch Balance (${existingMemo.memoNumber})`,
            category: avgCategory,
            metal: avgMetal as any,
            purity: avgPurity,
            grossWeight: new Prisma.Decimal(remainingWeight),
            netWeight: new Prisma.Decimal(remainingWeight),
            fineWeight: new Prisma.Decimal(
              activeWeight > 0
                ? Number(((activeFine * remainingWeight) / activeWeight).toFixed(3))
                : remainingWeight
            ),
            wholesaleRate: new Prisma.Decimal(avgRate),
            totalValue: new Prisma.Decimal(
              activeWeight > 0 ? Math.round((activeValue * remainingWeight) / activeWeight) : 0
            ),
            status: "on_memo",
          });
        }

        if (newRows.length > 0) {
          await tx.consignmentMemoItem.createMany({ data: newRows });
        }

        if (retWt > 0) {
          await recordMetalTransferPairInTx(tx, {
            businessId,
            fromLocation: "WHOLESALE_MEMO",
            toLocation: "SHOWCASE",
            metal: avgMetal,
            purityKey: avgPurity,
            grossWeight: retWt,
            netWeight: retWt,
            fineWeight:
              activeWeight > 0 ? Number(((activeFine * retWt) / activeWeight).toFixed(3)) : retWt,
            movementKind: "WHOLESALE_MEMO_RETURN",
            sourceType: "WHOLESALE",
            sourceId: memoId,
            actorId: session.id || null,
            notes: `Wholesale memo weight returned (${existingMemo.memoNumber})`,
          });
        }

        for (const sl of parsedSoldLines) {
          await recordMetalTransferPairInTx(tx, {
            businessId,
            fromLocation: "WHOLESALE_MEMO",
            toLocation: "EXTERNAL_SOLD",
            metal: avgMetal,
            purityKey: `${sl.tunchPercent}%`,
            grossWeight: sl.weight,
            netWeight: sl.weight,
            fineWeight: sl.fineGoldWeight,
            movementKind: "WHOLESALE_MEMO_SALE",
            sourceType: "WHOLESALE",
            sourceId: memoId,
            actorId: session.id || null,
            notes: `Wholesale memo sold & billed (${existingMemo.memoNumber}: ${sl.itemName})`,
          });
        }

        // Restore any linked StockItem if fully returned/settled and weight returned > 0
        if (retWt > 0 && remainingWeight <= 0.001) {
          for (const it of activeItems) {
            if (it.stockItemId) {
              await tx.stockItem
                .updateMany({
                  where: { id: it.stockItemId, businessId },
                  data: {
                    status: parsedSoldLines.length > 0 && retWt === 0 ? "SOLD" : "IN_SHOWCASE",
                  },
                })
                .catch(() => {});
            }
          }
        }

        const decoded = decodeMemoNotesWithLenDen(existingMemo.notes);
        const settlementRecord: LenDenSettlementRecord = {
          id: `lenden-${Date.now()}`,
          settledAt: new Date().toISOString(),
          returnedWeight: retWt,
          returnedPieces: returnedPieces ? Number(returnedPieces) : undefined,
          soldTotalWeight,
          soldTotalPieces,
          soldLines: parsedSoldLines,
          totalFinePayable,
          totalBillAmount,
          invoiceNumber: genInvoiceNum,
          notes: notes ? String(notes) : undefined,
        };
        const updatedNotes = encodeMemoNotesWithLenDen(decoded.notes, [
          ...(decoded.lenDenSettlements || []),
          settlementRecord,
        ]);

        const allAfter = await tx.consignmentMemoItem.findMany({ where: { memoId } });
        const anySold = allAfter.some((i) => i.status === "sold_billed");
        const memoStatus =
          remainingWeight <= 0.001
            ? anySold
              ? "fully_converted_invoice"
              : "fully_returned"
            : "partially_settled";

        if (totalBillAmount > 0 && existingMemo.b2bPartnerId) {
          await tx.b2BPartner
            .update({
              where: { id: existingMemo.b2bPartnerId },
              data: { totalPurchased: { increment: new Prisma.Decimal(totalBillAmount) } },
            })
            .catch(() => {});
        }

        // Persist B2B Len-Den sale into Invoices & Accounts Ledger so Reports/Accounts reflect it
        if (totalBillAmount > 0 && parsedSoldLines.length > 0 && genInvoiceNum) {
          await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;
          const invoiceQuota = await checkUsageLimit(businessId, "limit.monthly_invoices", 1, tx);
          if (!invoiceQuota.allowed) {
            throw new Error(invoiceQuota.reason || "Monthly invoice quota reached for your plan tier.");
          }

          const gstPct = existingMemo.partnerGstin ? 0.03 : 0;
          const totalGst = Math.round(totalBillAmount * gstPct);
          const cgst = Math.round((totalGst / 2) * 100) / 100;
          const sgst = Math.round((totalGst / 2) * 100) / 100;
          const grandTotal = totalBillAmount + totalGst;

          const createdInv = await tx.invoice.create({
            data: {
              businessId,
              invoiceNumber: genInvoiceNum,
              type: existingMemo.partnerGstin ? "RETAIL_GST" : "CASH_MEMO",
              status: "FINALIZED",
              customerName: existingMemo.partnerName,
              customerPhone: existingMemo.partnerPhone || "",
              customerCity: existingMemo.partnerCity || "Jaipur",
              customerGstin: existingMemo.partnerGstin || "URP (Wholesale Len-Den)",
              subtotal: new Prisma.Decimal(totalBillAmount),
              makingTotal: new Prisma.Decimal(0),
              discountTotal: new Prisma.Decimal(0),
              taxableAmount: new Prisma.Decimal(totalBillAmount),
              cgstAmount: new Prisma.Decimal(cgst),
              sgstAmount: new Prisma.Decimal(sgst),
              igstAmount: new Prisma.Decimal(0),
              roundOff: new Prisma.Decimal(0),
              grandTotal: new Prisma.Decimal(grandTotal),
              oldGoldDeduction: new Prisma.Decimal(0),
              netPayable: new Prisma.Decimal(grandTotal),
              totalPaid: new Prisma.Decimal(grandTotal),
              balanceDue: new Prisma.Decimal(0),
              items: {
                create: parsedSoldLines.map((sl) => ({
                  description: `${sl.itemName} (Tunch ${sl.tunchPercent}% + Wastage ${sl.wastagePercent}%)`,
                  metal: "GOLD",
                  purityKey: `${sl.tunchPercent}%`,
                  grossWeight: new Prisma.Decimal(sl.weight),
                  netWeight: new Prisma.Decimal(sl.weight),
                  metalRate: new Prisma.Decimal(sl.ratePerGram),
                  metalValue: new Prisma.Decimal(sl.lineAmount),
                  makingCharges: new Prisma.Decimal(0),
                  stoneValue: new Prisma.Decimal(0),
                  discount: new Prisma.Decimal(0),
                  itemSubtotal: new Prisma.Decimal(sl.lineAmount),
                })),
              },
              payments: {
                create: [
                  {
                    method: "BANK_TRANSFER",
                    amount: new Prisma.Decimal(grandTotal),
                    referenceNo: `Len-Den ${existingMemo.memoNumber}`,
                  },
                ],
              },
            },
          });

          try {
            await postBalancedJournalEntry(tx, businessId, {
              voucherNumber: `VCH-${genInvoiceNum}`,
              description: `Wholesale Len-Den Settlement ${existingMemo.memoNumber} (${existingMemo.partnerName})`,
              date: createdInv.invoiceDate,
              lines: [
                { accountCode: "1020", debit: grandTotal, credit: 0 },
                ...(totalGst > 0 ? [{ accountCode: "2040", debit: 0, credit: totalGst }] : []),
                { accountCode: "3010", debit: 0, credit: totalBillAmount },
              ],
            });
          } catch (e) {
            console.warn("[Wholesale Len-Den] Journal posting warning:", e);
          }
        }

        return tx.consignmentMemo.update({
          where: { id: memoId },
          data: {
            status: memoStatus,
            notes: updatedNotes,
            ...(genInvoiceNum ? { convertedInvoiceNumber: genInvoiceNum } : {}),
          },
          include: { items: true },
        });
      });

      return NextResponse.json({ success: true, memo: mapDbMemo(updated) });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const targetStatus = action === "convert" ? "sold_billed" : "returned_to_stock";
      const stockStatus = action === "convert" ? "SOLD" : "IN_SHOWCASE";

      if (itemIds.length > 0) {
        await tx.consignmentMemoItem.updateMany({
          where: { memoId, id: { in: itemIds } },
          data: { status: targetStatus },
        });

        const affectedItems = await tx.consignmentMemoItem.findMany({
          where: { memoId, id: { in: itemIds } },
        });

        for (const it of affectedItems) {
          if (it.stockItemId) {
            await tx.stockItem
              .updateMany({ where: { id: it.stockItemId, businessId }, data: { status: stockStatus } })
              .catch(() => {});
          }
          await recordMetalTransferPairInTx(tx, {
            businessId,
            fromLocation: "WHOLESALE_MEMO",
            toLocation: action === "convert" ? "EXTERNAL_SOLD" : "SHOWCASE",
            metal: it.metal,
            purityKey: it.purity,
            grossWeight: Number(it.grossWeight || it.netWeight || 0),
            netWeight: Number(it.netWeight || 0),
            fineWeight: Number(it.fineWeight || 0) || undefined,
            movementKind: action === "convert" ? "WHOLESALE_MEMO_SALE" : "WHOLESALE_MEMO_RETURN",
            stockItemId: it.stockItemId || null,
            sourceType: "WHOLESALE",
            sourceId: memoId,
            actorId: session.id || null,
            notes: `Wholesale memo item ${action} (${existingMemo.memoNumber}: ${it.name})`,
          });
        }
      }

      const allItems = await tx.consignmentMemoItem.findMany({ where: { memoId } });
      const remaining = allItems.filter((i) => i.status === "on_memo").length;
      const anySold = allItems.some((i) => i.status === "sold_billed");

      const memoStatus =
        remaining === 0
          ? anySold
            ? "fully_converted_invoice"
            : "fully_returned"
          : "partially_settled";

      return tx.consignmentMemo.update({
        where: { id: memoId },
        data: {
          status: memoStatus,
          ...(invoiceNumber ? { convertedInvoiceNumber: invoiceNumber } : {}),
        },
        include: { items: true },
      });
    });

    return apiSuccessResponse({ memo: mapDbMemo(updated) }, { requestId });
  } catch (error: any) {
    return apiErrorResponse(error, requestId, {
      route: "PATCH /api/wholesale",
      fallbackMessage: "Failed to update wholesale memo.",
    });
  }
}
