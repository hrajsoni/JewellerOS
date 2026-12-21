import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "VIEW_PURCHASE_COSTS");
    const tenantId = session.businessId;

    const purchases = await prisma.purchaseInvoice.findMany({
      where: { businessId: tenantId },
      include: {
        items: true,
        supplier: true,
      },
      orderBy: { invoiceDate: "desc" },
      take: 50,
    });

    return NextResponse.json({ success: true, purchases });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch purchases from database.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "VIEW_PURCHASE_COSTS", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }

    const {
      supplierId,
      invoiceNumber,
      supplierName,
      itemsSubtotal,
      totalMaking = 0,
      totalGst = 0,
      grandTotal,
      amountPaid = 0,
      balanceDue,
      paymentMethod = "Cash",
      items = [],
      idempotencyKey,
    } = body;

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Purchase & stock inwarding disabled for your current plan." },
        { status: 403 }
      );
    }

    if (!supplierId || !invoiceNumber || !supplierName || !items.length) {
      return NextResponse.json(
        { error: "Supplier ID, invoiceNumber, supplierName, and items are required." },
        { status: 400 }
      );
    }

    const totalDec = new Decimal(String(grandTotal ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const paidDec = new Decimal(String(amountPaid ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (totalDec.lte(0) || paidDec.isNegative() || paidDec.gt(totalDec)) {
      return NextResponse.json(
        {
          error:
            "VALIDATION_ERROR: grandTotal must be positive and amountPaid must be between ₹0 and grandTotal.",
        },
        { status: 400 }
      );
    }
    const derivedDueDec = totalDec.minus(paidDec).toDecimalPlaces(2);
    const explicitDueDec =
      balanceDue !== undefined
        ? new Decimal(String(balanceDue)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        : derivedDueDec;
    if (!explicitDueDec.equals(derivedDueDec)) {
      return NextResponse.json(
        {
          error: `VALIDATION_ERROR: amountPaid (₹${paidDec.toFixed(2)}) + balanceDue (₹${explicitDueDec.toFixed(2)}) must equal grandTotal (₹${totalDec.toFixed(2)}).`,
        },
        { status: 400 }
      );
    }

    await ensureBusinessRecord(businessId);

    const purchase = await prisma.$transaction(
      async (tx) => {
        if (idempotencyKey) {
          const dup = await tx.purchaseInvoice.findFirst({
            where: { businessId, idempotencyKey: String(idempotencyKey) } as any,
          });
          if (dup) {
            throw new Error("DUPLICATE_SUBMISSION: This purchase idempotencyKey was already inwarded.");
          }
        }

        // Lock target supplier row rather than global businesses row unless stock quota requires counting.
        await tx.$executeRaw`
          SELECT id FROM "suppliers" WHERE id = ${String(supplierId)} AND "businessId" = ${businessId} FOR UPDATE
        `;

        const existingSupplier = await tx.supplier.findFirst({
          where: { id: supplierId, businessId },
        });
        if (!existingSupplier) {
          throw new Error("SUPPLIER_NOT_FOUND");
        }

        const stockQuota = await checkUsageLimit(businessId, "limit.stock_items", items.length, tx);
        if (!stockQuota.allowed) {
          throw new Error(stockQuota.reason || "Stock inventory allowance reached for your plan tier.");
        }

        const voucherNumber = await allocateFySequenceNumber(tx, businessId, "PUR");

        const createdInvoice = await tx.purchaseInvoice.create({
          data: {
            businessId,
            supplierId,
            invoiceNumber,
            supplierName,
            itemsSubtotal: new Prisma.Decimal(itemsSubtotal),
            totalMaking: new Prisma.Decimal(totalMaking),
            totalGst: new Prisma.Decimal(totalGst),
            grandTotal: new Prisma.Decimal(totalDec.toFixed(2)),
            amountPaid: new Prisma.Decimal(paidDec.toFixed(2)),
            balanceDue: new Prisma.Decimal(derivedDueDec.toFixed(2)),
            paymentMethod,
            status: derivedDueDec.lte(0) ? "paid" : "credit",
            idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
            voucherNumber,
            createdById: session.id,
            items: {
              create: items.map((item: any) => ({
                description: item.description || item.title || item.name,
                category: item.category || "Bullion",
                metal: item.metal || "GOLD",
                purity: item.purity || "24K",
                grossWeight: new Prisma.Decimal(item.grossWeight),
                stoneWeight: new Prisma.Decimal(item.stoneWeight || 0),
                netWeight: new Prisma.Decimal(item.netWeight),
                fineWeight: new Prisma.Decimal(item.fineWeight || item.netWeight),
                metalRate: new Prisma.Decimal(item.metalRate),
                makingRate: new Prisma.Decimal(item.makingRate || 0),
                subtotal: new Prisma.Decimal(item.subtotal || item.totalPrice),
                trayLocation: item.trayLocation || "Safe Vault #1",
              })),
            },
          } as any,
          include: {
            items: true,
          },
        });

        for (const item of items) {
          let product = await tx.product.findFirst({
            where: { businessId, name: item.description || item.title || item.name },
          });

          if (!product) {
            product = await tx.product.create({
              data: {
                businessId,
                name: item.description || item.title || item.name,
                category: item.category || "Bullion",
                metal: item.metal || "GOLD",
                defaultPurity: item.purity || "24K",
                hsnCode: "7113",
                standardMaking: new Prisma.Decimal(item.makingRate || 0),
              },
            });
          }

          const barcode = item.barcode || `PUR-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          const sku = item.sku || `SKU-${Date.now()}`;

          const stock = await tx.stockItem.create({
            data: {
              businessId,
              branchId: session.branchId || undefined,
              productId: product.id,
              barcode,
              sku,
              title: item.description || item.title || item.name,
              metal: item.metal || "GOLD",
              purityKey: item.purity || "24K",
              grossWeight: new Prisma.Decimal(item.grossWeight),
              stoneWeight: new Prisma.Decimal(item.stoneWeight || 0),
              otherDeductions: new Prisma.Decimal(0),
              netWeight: new Prisma.Decimal(item.netWeight),
              fineGoldEq: new Prisma.Decimal(item.fineWeight || item.netWeight),
              makingValue: new Prisma.Decimal(item.makingRate || 0),
              acquisitionCost: new Prisma.Decimal(item.subtotal || item.totalPrice),
              trayLocation: item.trayLocation || "Safe Vault #1",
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
              toLocation: item.trayLocation || "Safe Vault #1",
              reason: `Purchase Invoice ${invoiceNumber}`,
              referenceType: "PURCHASE_INVOICE",
              referenceId: createdInvoice.id,
            },
          });
        }

        if (derivedDueDec.gt(0)) {
          await tx.supplier.update({
            where: { id: supplierId },
            data: {
              outstandingDue: { increment: new Prisma.Decimal(derivedDueDec.toFixed(2)) },
            },
          });
        }

        // Authoritative Double-Entry Journal:
        // Dr 1040 (Inventory / Bullion Safe = grandTotal)
        // Cr Cash/Bank/UPI (amountPaid) + Cr 2010 (Supplier Payables = balanceDue)
        const journalLines: JournalLineInput[] = [{ accountCode: "1040", debit: totalDec, credit: 0 }];
        if (paidDec.gt(0)) {
          journalLines.push({
            accountCode: resolveCashBankAccountCode(paymentMethod),
            debit: 0,
            credit: paidDec,
          });
        }
        if (derivedDueDec.gt(0)) {
          journalLines.push({
            accountCode: "2010",
            debit: 0,
            credit: derivedDueDec,
          });
        }

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Purchase Bill ${invoiceNumber} from ${supplierName}`,
          date: createdInvoice.invoiceDate,
          idempotencyKey: idempotencyKey ? `pur-jv:${idempotencyKey}` : undefined,
          createdById: session.id,
          lines: journalLines,
        });

        return createdInvoice;
      },
      { maxWait: 10000, timeout: 20000 }
    );

    return NextResponse.json({ success: true, purchase }, { status: 201 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("SUPPLIER_NOT_FOUND")) {
      return NextResponse.json({ error: "Supplier not found for this business." }, { status: 404 });
    }
    if (msg.includes("DUPLICATE_SUBMISSION:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.includes("allowance reached")) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Failed to inward wholesale purchase.", details: String(error) },
      { status: 500 }
    );
  }
}
