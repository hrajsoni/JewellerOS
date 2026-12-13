import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { resolveRequestBusinessId, requirePermission, authErrorResponse } from "@/lib/authSessionHelper";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);

    const invoices = await prisma.invoice.findMany({
      where: { businessId: tenantId },
      include: {
        items: true,
        payments: true,
        customer: true,
      },
      orderBy: { invoiceDate: "desc" },
      take: 100,
    });

    return NextResponse.json({ success: true, invoices });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Failed to fetch invoices from database.", details: String(error) },
      { status: 500 }
    );
  }
}

import { mapPaymentMethodToDb } from "@/lib/prismaMappers";
import {
  ensureBusinessRecord,
  adjustAccountBalance,
  postBalancedJournalEntry,
  normalizeGstin,
} from "@/lib/prismaBusinessHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "FINALIZE_RETAIL_BILL", body);
    const resolvedBusinessId = session.businessId;

    const {
      businessId = resolvedBusinessId,
      invoiceNumber,
      type = "RETAIL_GST",
      customerName,
      customerPhone,
      customerCity = "Jaipur",
      customerId,
      customerGstin,
      subtotal,
      makingTotal,
      discountTotal = 0,
      taxableAmount,
      cgstAmount = 0,
      sgstAmount = 0,
      igstAmount = 0,
      roundOff = 0,
      grandTotal,
      oldGoldDeduction = 0,
      netPayable,
      totalPaid,
      balanceDue = 0,
      createdById,
      items = [],
      payments = [],
    } = body;

    // Check subscription status BEFORE input validation so suspended/expired tenants fail closed cleanly (403)
    const posAccess = await checkFeatureAccess(businessId, "module.pos");
    if (!posAccess.allowed) {
      return NextResponse.json(
        { error: posAccess.reason || "Subscription does not permit invoice creation." },
        { status: 403 }
      );
    }

    if (!customerName || !items.length) {
      return NextResponse.json(
        { error: "Invalid invoice payload: customerName and items are required." },
        { status: 400 }
      );
    }

    // Authoritative Server-Side Invoice Arithmetic Verification
    const computedItemsSubtotal = items.reduce((sum: number, item: any) => {
      const lineTotal = Number(item.itemSubtotal ?? item.totalBeforeTax ?? item.totalPrice ?? 0);
      if (lineTotal < 0) {
        throw new Error("Validation Error: Negative line item subtotal is prohibited.");
      }
      return sum + lineTotal;
    }, 0);
    const numDiscount = Math.max(0, Number(discountTotal || 0));
    const numTaxable = Number(taxableAmount ?? Math.max(0, computedItemsSubtotal - numDiscount));
    const numGst = Number(cgstAmount || 0) + Number(sgstAmount || 0) + Number(igstAmount || 0);
    const numRoundOff = Number(roundOff || 0);
    const expectedGrandTotal = Math.max(0, numTaxable + numGst + numRoundOff);
    const clientGrandTotal = Number(grandTotal ?? expectedGrandTotal);

    if (
      clientGrandTotal < 0 ||
      Math.abs(clientGrandTotal - expectedGrandTotal) > 5 ||
      (computedItemsSubtotal > 0 && clientGrandTotal + numDiscount < computedItemsSubtotal - 5)
    ) {
      return NextResponse.json(
        {
          error: `Validation Error: Invoice total mismatch. Expected ≈ ${expectedGrandTotal.toFixed(2)}, received ${clientGrandTotal.toFixed(2)}.`,
        },
        { status: 400 }
      );
    }

    await ensureBusinessRecord(businessId);

    // Execute atomic multi-table transaction with pessimistic tenant lock for concurrency protection
    const result = await prisma.$transaction(async (tx) => {
      // 1. Concurrency Lock: Serializes concurrent invoice writes for this business
      await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

      // 2. Transactional Quota Check
      const invoiceQuota = await checkUsageLimit(businessId, "limit.monthly_invoices", 1, tx);
      if (!invoiceQuota.allowed) {
        throw new Error(invoiceQuota.reason || "Monthly invoice limit exceeded for your plan tier.");
      }

      // Resolve or upsert customer safely by phone if present (strictly scoped to businessId)
      let resolvedCustomerId: string | undefined = undefined;
      if (customerId) {
        const byId = await tx.customer.findFirst({
          where: { id: customerId, businessId },
        });
        if (!byId) {
          throw new Error("Security Exception: Customer ID does not belong to your showroom.");
        }
        resolvedCustomerId = byId.id;
      }
      if (!resolvedCustomerId && customerPhone && String(customerPhone).trim().length >= 5) {
        const cleanPhone = String(customerPhone).trim();
        const upsertedCustomer = await tx.customer.upsert({
          where: { businessId_phone: { businessId, phone: cleanPhone } },
          update: {
            name: customerName,
            totalPurchased: { increment: new Prisma.Decimal(grandTotal || 0) },
            ...(Number(balanceDue) > 0
              ? { outstandingDue: { increment: new Prisma.Decimal(balanceDue) } }
              : {}),
          },
          create: {
            businessId,
            name: String(customerName || "Walk-in Customer").trim().slice(0, 100),
            phone: cleanPhone.slice(0, 20),
            city: String(customerCity || "Jaipur").trim().slice(0, 50),
            gstin: normalizeGstin(customerGstin),
            totalPurchased: new Prisma.Decimal(grandTotal || 0),
            outstandingDue: new Prisma.Decimal(Math.max(0, Number(balanceDue || 0))),
          },
        });
        resolvedCustomerId = upsertedCustomer.id;
      } else if (resolvedCustomerId) {
        await tx.customer.update({
          where: { id: resolvedCustomerId },
          data: {
            totalPurchased: { increment: new Prisma.Decimal(grandTotal || 0) },
            ...(Number(balanceDue) > 0
              ? { outstandingDue: { increment: new Prisma.Decimal(balanceDue) } }
              : {}),
          },
        });
      }

      // Generate gapless sequential invoice number if not provided
      let finalInvoiceNumber = invoiceNumber;
      if (!finalInvoiceNumber || finalInvoiceNumber === "auto") {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();
        const fy =
          month >= 3
            ? `${String(year).slice(-2)}${String(year + 1).slice(-2)}`
            : `${String(year - 1).slice(-2)}${String(year).slice(-2)}`;
        const prefix = `INV-${fy}-`;
        const lastInv = await tx.invoice.findFirst({
          where: { businessId, invoiceNumber: { startsWith: prefix } },
          orderBy: { invoiceNumber: "desc" },
          select: { invoiceNumber: true },
        });
        let seq = 1;
        if (lastInv?.invoiceNumber) {
          const parts = lastInv.invoiceNumber.split("-");
          const n = parseInt(parts[parts.length - 1], 10);
          if (!isNaN(n)) seq = n + 1;
        }
        finalInvoiceNumber = `${prefix}${String(seq).padStart(4, "0")}`;
      }

      // Resolve valid stockItemIds with Anti-Double-Selling Lock (supporting Bulk Weight Lots)
      const resolvedStockMap = new Map<
        number,
        { stockItem: any; soldGross: number; soldNet: number; soldPieces: number }
      >();
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        let stockItem: any = null;
        if (it.stockItemId) {
          stockItem = await tx.stockItem.findFirst({
            where: { id: it.stockItemId, businessId },
            include: { variant: true },
          });
          if (!stockItem) {
            throw new Error(`Security Exception: Stock item '${it.stockItemId}' does not belong to your showroom.`);
          }
        } else if (it.barcode) {
          stockItem = await tx.stockItem.findUnique({
            where: { businessId_barcode: { businessId, barcode: it.barcode } },
            include: { variant: true },
          });
        }

        if (stockItem) {
          if (stockItem.status === "SOLD") {
            throw new Error(
              `Double-Selling Conflict: Stock item '${stockItem.barcode || stockItem.id}' (${stockItem.title || it.description}) has already been sold.`
            );
          }
          resolvedStockMap.set(i, {
            stockItem,
            soldGross: Number(it.grossWeight || 0),
            soldNet: Number(it.netWeight || 0),
            soldPieces: Math.max(1, Number(it.soldPieces || 1)),
          });
        }
      }

      // 1. Create Invoice record
      const invoice = await tx.invoice.create({
        data: {
          businessId,
          invoiceNumber: finalInvoiceNumber,
          type,
          status: "FINALIZED",
          customerId: resolvedCustomerId,
          customerName: String(customerName || "Walk-in Customer").trim().slice(0, 100),
          customerPhone: String(customerPhone || "").trim().slice(0, 20),
          customerCity: customerCity ? String(customerCity).trim().slice(0, 50) : undefined,
          customerGstin: normalizeGstin(customerGstin),
          subtotal: new Prisma.Decimal(subtotal || 0),
          makingTotal: new Prisma.Decimal(makingTotal || 0),
          discountTotal: new Prisma.Decimal(discountTotal || 0),
          taxableAmount: new Prisma.Decimal(taxableAmount || subtotal || 0),
          cgstAmount: new Prisma.Decimal(cgstAmount || 0),
          sgstAmount: new Prisma.Decimal(sgstAmount || 0),
          igstAmount: new Prisma.Decimal(igstAmount || 0),
          roundOff: new Prisma.Decimal(roundOff || 0),
          grandTotal: new Prisma.Decimal(grandTotal || 0),
          oldGoldDeduction: new Prisma.Decimal(oldGoldDeduction || 0),
          netPayable: new Prisma.Decimal(netPayable ?? grandTotal ?? 0),
          totalPaid: new Prisma.Decimal(totalPaid || 0),
          balanceDue: new Prisma.Decimal(balanceDue || 0),
          createdById: createdById || undefined,
          items: {
            create: items.map((item: any, idx: number) => ({
              stockItemId: resolvedStockMap.get(idx)?.stockItem.id || undefined,
              description: String(item.description || item.name || "Jewellery Ornament").slice(0, 150),
              metal: String(item.metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
              purityKey: String(item.purityKey || item.purity || "22K").slice(0, 10),
              grossWeight: new Prisma.Decimal(item.grossWeight || 0),
              netWeight: new Prisma.Decimal(item.netWeight || 0),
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
              referenceNo: p.referenceNo || p.transactionRef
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

      // 2. Atomically transition single stock to SOLD or deduct sold weight/pieces from Bulk Weight Lots
      for (const [, entry] of resolvedStockMap.entries()) {
        const { stockItem, soldGross, soldNet, soldPieces } = entry;
        const variantAttrs =
          stockItem.variant?.attributes && typeof stockItem.variant.attributes === "object"
            ? (stockItem.variant.attributes as Record<string, any>)
            : {};
        const isBulkLot =
          stockItem.variant?.isSerialized === false ||
          variantAttrs.stockMode === "bulk_weight";

        if (isBulkLot) {
          const prevNet = Number(stockItem.netWeight || 0);
          const prevGross = Number(stockItem.grossWeight || 0);
          const prevFine = Number(stockItem.fineGoldEq || prevNet);
          const remainingNet = Math.max(0, Number((prevNet - soldNet).toFixed(3)));
          const remainingGross = Math.max(0, Number((prevGross - soldGross).toFixed(3)));
          const remainingFine =
            prevNet > 0 ? Number(((prevFine * remainingNet) / prevNet).toFixed(3)) : 0;
          const isDepleted = remainingNet <= 0.005;

          if (stockItem.variant && variantAttrs.pieceCount != null) {
            const nextPieces = Math.max(0, Number(variantAttrs.pieceCount) - soldPieces);
            await tx.productVariant.update({
              where: { id: stockItem.variant.id },
              data: {
                attributes: {
                  ...variantAttrs,
                  pieceCount: nextPieces,
                },
              },
            });
          }

          await tx.stockItem.update({
            where: { id: stockItem.id },
            data: {
              grossWeight: new Prisma.Decimal(remainingGross),
              netWeight: new Prisma.Decimal(remainingNet),
              fineGoldEq: new Prisma.Decimal(remainingFine),
              status: isDepleted ? "SOLD" : "IN_SHOWCASE",
            },
          });

          await tx.stockMovement.create({
            data: {
              stockItemId: stockItem.id,
              fromStatus: stockItem.status,
              toStatus: isDepleted ? "SOLD" : "IN_SHOWCASE",
              fromLocation: stockItem.trayLocation || "SHOWCASE",
              toLocation: isDepleted ? "CUSTOMER" : stockItem.trayLocation || "SHOWCASE",
              reason: isDepleted
                ? `Bulk Lot depleted (${soldNet.toFixed(3)}g) on Invoice ${finalInvoiceNumber}`
                : `Bulk Lot partial sale (-${soldNet.toFixed(3)}g, ${remainingNet.toFixed(3)}g left) on Invoice ${finalInvoiceNumber}`,
              referenceType: "RETAIL_INVOICE",
              referenceId: invoice.id,
            },
          });
        } else {
          await tx.stockItem.update({
            where: { id: stockItem.id },
            data: { status: "SOLD" },
          });

          await tx.stockMovement.create({
            data: {
              stockItemId: stockItem.id,
              fromStatus: "IN_SHOWCASE",
              toStatus: "SOLD",
              fromLocation: "SHOWCASE",
              toLocation: "CUSTOMER",
              reason: `Retail Invoice ${finalInvoiceNumber}`,
              referenceType: "RETAIL_INVOICE",
              referenceId: invoice.id,
            },
          });
        }
      }

      // 3. Double-entry Accounts posting (GAAP / Ind-AS)
      const journalLines: Array<{ accountCode: string; debit: number; credit: number }> = [];

      for (const p of payments) {
        const amt = Number(p.amount || 0);
        if (amt <= 0) continue;
        const dbMethod = mapPaymentMethodToDb(p.method || "CASH");
        if (dbMethod === "CASH") journalLines.push({ accountCode: "1010", debit: amt, credit: 0 });
        else if (dbMethod === "UPI") journalLines.push({ accountCode: "1030", debit: amt, credit: 0 });
        else if (dbMethod === "CARD" || dbMethod === "BANK_TRANSFER")
          journalLines.push({ accountCode: "1020", debit: amt, credit: 0 });
      }

      if (Number(oldGoldDeduction) > 0) {
        journalLines.push({ accountCode: "1040", debit: Number(oldGoldDeduction), credit: 0 });
      }

      if (Number(balanceDue) > 0) {
        journalLines.push({ accountCode: "1050", debit: Number(balanceDue), credit: 0 });
      }

      const gstTotal = Number(cgstAmount || 0) + Number(sgstAmount || 0) + Number(igstAmount || 0);
      if (gstTotal > 0) {
        journalLines.push({ accountCode: "2040", debit: 0, credit: gstTotal });
      }

      if (Number(makingTotal) > 0) {
        journalLines.push({ accountCode: "3020", debit: 0, credit: Number(makingTotal) });
      }

      const netMetalSales = Math.max(0, Number(taxableAmount || subtotal || 0) - Number(makingTotal || 0));
      if (netMetalSales > 0) {
        journalLines.push({ accountCode: "3010", debit: 0, credit: netMetalSales });
      }

      try {
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber: `VCH-${invoice.invoiceNumber}`,
          description: `Retail Invoice ${invoice.invoiceNumber} for ${customerName}`,
          date: invoice.invoiceDate,
          lines: journalLines,
        });
      } catch (e) {
        console.warn("[Invoices] Journal posting warning:", e);
      }

      return invoice;
    }, { maxWait: 20000, timeout: 90000 });

    return NextResponse.json({ success: true, invoice: result }, { status: 201 });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    const msg = error?.message || "";
    if (msg.includes("Double-Selling Conflict:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.includes("limit exceeded") || msg.includes("suspended") || msg.includes("expired")) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    if (msg.startsWith("Validation Error:")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Failed to persist invoice transaction.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const resolvedBusinessId = await resolveRequestBusinessId(request, body);
    const {
      businessId = resolvedBusinessId,
      action,
      creditNoteNumber,
      originalInvoiceNumber,
      returnedItems = [],
      totalRefundAmount = 0,
      refundMethod = "Credit Note",
      customerPhone,
    } = body;

    if (action !== "sales_return" || !originalInvoiceNumber) {
      return NextResponse.json(
        { error: "Valid action='sales_return' and originalInvoiceNumber are required." },
        { status: 400 }
      );
    }

    await ensureBusinessRecord(businessId);

    const summary = await prisma.$transaction(async (tx) => {
      const restockedIds: string[] = [];

      for (const item of returnedItems) {
        let matchedStock = null;
        if (item.stockItemId) {
          matchedStock = await tx.stockItem.findFirst({
            where: { id: item.stockItemId, businessId },
          });
        }
        if (!matchedStock && item.barcode) {
          matchedStock = await tx.stockItem.findUnique({
            where: { businessId_barcode: { businessId, barcode: item.barcode } },
          });
        }

        if (matchedStock) {
          const dest = item.restockDestination || "showcase";
          const toStatus =
            dest === "repair_vault"
              ? "IN_REPAIR"
              : dest === "melting_scrap"
              ? "IN_VAULT"
              : "IN_SHOWCASE";
          const toLocation =
            dest === "repair_vault"
              ? "Repair Workshop Safe"
              : dest === "melting_scrap"
              ? "Vault Safe #Melting Box"
              : matchedStock.trayLocation || "Showcase Tray #1";

          await tx.stockItem.update({
            where: { id: matchedStock.id },
            data: { status: toStatus as any, trayLocation: toLocation },
          });

          await tx.stockMovement.create({
            data: {
              stockItemId: matchedStock.id,
              fromStatus: matchedStock.status,
              toStatus: toStatus as any,
              fromLocation: "CUSTOMER",
              toLocation,
              reason: `Sales Return ${creditNoteNumber || ""} on Invoice ${originalInvoiceNumber}`.trim(),
              referenceType: "SALES_RETURN",
              referenceId: creditNoteNumber || originalInvoiceNumber,
            },
          });

          restockedIds.push(matchedStock.id);
        }
      }

      const refundAmt = Number(totalRefundAmount || 0);
      if (refundAmt > 0) {
        // Reverse revenue on 3010
        await adjustAccountBalance(tx, businessId, "3010", -refundAmt);

        const mode = String(refundMethod).toLowerCase();
        if (mode.includes("cash")) {
          await adjustAccountBalance(tx, businessId, "1010", -refundAmt);
        } else if (mode.includes("upi")) {
          await adjustAccountBalance(tx, businessId, "1030", -refundAmt);
        } else if (mode.includes("bank")) {
          await adjustAccountBalance(tx, businessId, "1020", -refundAmt);
        } else {
          // Credit Note -> grant customer store credit (negative outstandingDue) if matched by phone
          if (customerPhone) {
            const existingCust = await tx.customer.findUnique({
              where: { businessId_phone: { businessId, phone: String(customerPhone).trim() } },
            });
            if (existingCust) {
              await tx.customer.update({
                where: { id: existingCust.id },
                data: { outstandingDue: { decrement: new Prisma.Decimal(refundAmt) } },
              });
            }
          }
          await adjustAccountBalance(tx, businessId, "2030", refundAmt);
        }
      }

      return { restockedIds };
    }, { maxWait: 15000, timeout: 60000 });

    return NextResponse.json({ success: true, ...summary });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Failed to persist sales return.", details: String(error) },
      { status: 500 }
    );
  }
}
