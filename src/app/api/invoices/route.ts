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

    // Authoritative Server-Side Invoice Arithmetic & Payment Verification
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const computedItemsSubtotal = items.reduce((sum: number, item: any) => {
      const grossW = Number(item.grossWeight || 0);
      const netW = Number(item.netWeight || 0);
      const mRate = Number(item.effectiveRatePerGram ?? item.metalRate ?? 0);
      const mVal = Number(item.metalValue ?? round2(netW * mRate));
      const mkChg = Number(item.makingCharges || 0);
      const stVal = Number(item.stoneValue || 0);
      const itDisc = Number(item.discount || 0);

      if (grossW < 0 || netW < 0 || mRate < 0 || mVal < 0 || mkChg < 0 || stVal < 0 || itDisc < 0) {
        throw new Error("Validation Error: Negative weight, rate, making, or discount is prohibited.");
      }
      if (netW > 0 && mRate > 0 && Math.abs(mVal - round2(netW * mRate)) > 2) {
        throw new Error(
          `Validation Error: Line item metalValue (${mVal}) does not match netWeight * metalRate (${round2(netW * mRate)}).`
        );
      }

      const derivedLine = Math.max(0, round2(mVal + mkChg + stVal - itDisc));
      const clientLine = Number(item.itemSubtotal ?? item.totalBeforeTax ?? item.totalPrice ?? derivedLine);
      if (clientLine < 0) {
        throw new Error("Validation Error: Negative line item subtotal is prohibited.");
      }
      if ((mVal > 0 || mkChg > 0 || stVal > 0) && Math.abs(clientLine - derivedLine) > 2) {
        throw new Error(
          `Validation Error: Line item subtotal mismatch. Derived ${derivedLine.toFixed(2)}, received ${clientLine.toFixed(2)}.`
        );
      }
      return sum + clientLine;
    }, 0);

    const numDiscount = Math.max(0, Number(discountTotal || 0));
    const derivedTaxable = Math.max(0, round2(computedItemsSubtotal - numDiscount));
    const numTaxable = Number(taxableAmount ?? derivedTaxable);
    if (Math.abs(numTaxable - derivedTaxable) > 2) {
      return NextResponse.json(
        {
          error: `Validation Error: Taxable amount mismatch. Expected ${derivedTaxable.toFixed(2)}, received ${numTaxable.toFixed(2)}.`,
        },
        { status: 400 }
      );
    }

    const numGst = round2(Number(cgstAmount || 0) + Number(sgstAmount || 0) + Number(igstAmount || 0));
    const numRoundOff = Number(roundOff || 0);
    const expectedGrandTotal = Math.max(0, round2(derivedTaxable + numGst + numRoundOff));
    const clientGrandTotal = Number(grandTotal ?? expectedGrandTotal);

    if (
      clientGrandTotal < 0 ||
      Math.abs(clientGrandTotal - expectedGrandTotal) > 2 ||
      (computedItemsSubtotal > 0 && clientGrandTotal + numDiscount < computedItemsSubtotal - 2)
    ) {
      return NextResponse.json(
        {
          error: `Validation Error: Invoice total mismatch. Expected ≈ ${expectedGrandTotal.toFixed(2)}, received ${clientGrandTotal.toFixed(2)}.`,
        },
        { status: 400 }
      );
    }

    const derivedTotalPaid = round2(
      (Array.isArray(payments) ? payments : []).reduce((sum: number, p: any) => {
        const amt = Number(p?.amount || 0);
        if (amt < 0) throw new Error("Validation Error: Negative payment amount is prohibited.");
        return sum + amt;
      }, 0)
    );
    const numOldGold = Math.max(0, Number(oldGoldDeduction || 0));
    const derivedNetPayable = Math.max(0, round2(expectedGrandTotal - numOldGold));
    const derivedBalanceDue = Math.max(0, round2(derivedNetPayable - derivedTotalPaid));

    if (totalPaid !== undefined && Math.abs(Number(totalPaid) - derivedTotalPaid) > 1) {
      return NextResponse.json(
        {
          error: `Validation Error: totalPaid mismatch. Sum of payments is ${derivedTotalPaid.toFixed(2)}, received ${Number(totalPaid).toFixed(2)}.`,
        },
        { status: 400 }
      );
    }
    if (balanceDue !== undefined && Math.abs(Number(balanceDue) - derivedBalanceDue) > 1) {
      return NextResponse.json(
        {
          error: `Validation Error: balanceDue mismatch. Expected ${derivedBalanceDue.toFixed(2)}, received ${Number(balanceDue).toFixed(2)}.`,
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

      const totalDebits = round2(journalLines.reduce((s, l) => s + l.debit, 0));
      const nonMetalCredits = round2(gstTotal + Number(makingTotal || 0));
      const netMetalSales = Math.max(0, round2(totalDebits - nonMetalCredits));
      if (netMetalSales > 0) {
        journalLines.push({ accountCode: "3010", debit: 0, credit: netMetalSales });
      }

      if (journalLines.length >= 2) {
        if (
          process.env.NODE_ENV !== "production" &&
          request.headers.get("x-test-force-journal-fail") === "1"
        ) {
          throw new Error("Simulated journal failure for atomic rollback verification.");
        }
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber: `VCH-${invoice.invoiceNumber}`,
          description: `Retail Invoice ${invoice.invoiceNumber} for ${customerName}`,
          date: invoice.invoiceDate,
          lines: journalLines,
        });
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
    const session = await requirePermission(request, "PROCESS_SALES_RETURN", body);
    const businessId = session.businessId;
    const {
      action,
      creditNoteNumber,
      originalInvoiceNumber,
      returnedItems = [],
      totalRefundAmount = 0,
      refundMethod = "Credit Note",
      customerPhone,
    } = body;

    if (action !== "sales_return" || !originalInvoiceNumber || !creditNoteNumber) {
      return NextResponse.json(
        { error: "Valid action='sales_return', creditNoteNumber, and originalInvoiceNumber are required." },
        { status: 400 }
      );
    }

    if (!Array.isArray(returnedItems) || returnedItems.length === 0) {
      return NextResponse.json(
        { error: "At least one returned item from the original invoice is required." },
        { status: 400 }
      );
    }

    const refundAmt = Number(totalRefundAmount || 0);
    if (!Number.isFinite(refundAmt) || refundAmt < 0) {
      return NextResponse.json(
        { error: "Validation Error: Refund amount cannot be negative." },
        { status: 400 }
      );
    }

    await ensureBusinessRecord(businessId);

    const summary = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

      const existingCnJournal = await tx.journalEntry.findFirst({
        where: { businessId, voucherNumber: `VCH-CN-${creditNoteNumber}` },
      });
      if (existingCnJournal) {
        throw new Error(`DUPLICATE_RETURN: Credit Note '${creditNoteNumber}' has already been processed.`);
      }

      const invoice = await tx.invoice.findFirst({
        where: { businessId, invoiceNumber: String(originalInvoiceNumber).trim() },
        include: { items: true, payments: true },
      });
      if (!invoice) {
        throw new Error(`INVOICE_NOT_FOUND: Original invoice '${originalInvoiceNumber}' not found in your showroom.`);
      }

      const priorReturns = await tx.auditLog.findMany({
        where: {
          entityType: "SALES_RETURN",
          entityId: invoice.id,
          action: "SALES_RETURN_RECORDED",
        },
      });

      const alreadyReturnedItemIds = new Set<string>();
      let alreadyRefundedAmount = 0;
      for (const pr of priorReturns) {
        const data = (pr.newData && typeof pr.newData === "object" ? pr.newData : {}) as Record<string, any>;
        if (data.creditNoteNumber === creditNoteNumber) {
          throw new Error(`DUPLICATE_RETURN: Credit Note '${creditNoteNumber}' has already been processed.`);
        }
        alreadyRefundedAmount += Number(data.refundAmt || 0);
        if (Array.isArray(data.returnedInvoiceItemIds)) {
          for (const id of data.returnedInvoiceItemIds) alreadyReturnedItemIds.add(String(id));
        }
      }

      const eligibleMaxRefund = Math.max(0, Number(invoice.grandTotal) - alreadyRefundedAmount);
      if (refundAmt > eligibleMaxRefund + 0.01) {
        throw new Error(
          `EXCESSIVE_REFUND: Requested refund ₹${refundAmt.toFixed(2)} exceeds remaining eligible amount ₹${eligibleMaxRefund.toFixed(2)}.`
        );
      }

      const restockedIds: string[] = [];
      const returnedInvoiceItemIds: string[] = [];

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

        const matchedInvItem = invoice.items.find((ii) => {
          if (item.invoiceItemId && ii.id === item.invoiceItemId) return true;
          if (matchedStock && ii.stockItemId === matchedStock.id) return true;
          if (!item.stockItemId && !item.barcode && item.description && ii.description === item.description) return true;
          return false;
        });

        if (!matchedInvItem) {
          throw new Error(
            `RETURN_ITEM_MISMATCH: Item '${item.barcode || item.stockItemId || item.description || "unknown"}' does not belong to invoice '${originalInvoiceNumber}'.`
          );
        }

        if (alreadyReturnedItemIds.has(matchedInvItem.id)) {
          throw new Error(
            `DUPLICATE_RETURN: Invoice item '${matchedInvItem.description}' was already returned on a previous Credit Note.`
          );
        }
        alreadyReturnedItemIds.add(matchedInvItem.id);
        returnedInvoiceItemIds.push(matchedInvItem.id);

        if (matchedStock) {
          if (matchedStock.status !== "SOLD") {
            throw new Error(
              `INVALID_RETURN_STATE: Stock item '${matchedStock.barcode}' is in status '${matchedStock.status}' and cannot be restocked via sales return.`
            );
          }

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
              reason: `Sales Return ${creditNoteNumber} on Invoice ${originalInvoiceNumber}`,
              referenceType: "SALES_RETURN",
              referenceId: creditNoteNumber,
            },
          });

          restockedIds.push(matchedStock.id);
        }
      }

      if (refundAmt > 0) {
        const mode = String(refundMethod).toLowerCase();
        const creditAcct = mode.includes("cash")
          ? "1010"
          : mode.includes("upi")
          ? "1030"
          : mode.includes("bank")
          ? "1020"
          : "2030";

        if (creditAcct === "2030" && (invoice.customerId || customerPhone)) {
          const existingCust = invoice.customerId
            ? await tx.customer.findFirst({ where: { id: invoice.customerId, businessId } })
            : await tx.customer.findUnique({
                where: { businessId_phone: { businessId, phone: String(customerPhone).trim() } },
              });
          if (existingCust && Number(existingCust.outstandingDue) > 0) {
            const dueOffset = Math.min(Number(existingCust.outstandingDue), refundAmt);
            await tx.customer.update({
              where: { id: existingCust.id },
              data: { outstandingDue: { decrement: new Prisma.Decimal(dueOffset) } },
            });
          }
        }

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber: `VCH-CN-${creditNoteNumber}`,
          description: `Sales Return ${creditNoteNumber} against Invoice ${originalInvoiceNumber}`,
          date: new Date(),
          lines: [
            { accountCode: "3010", debit: refundAmt, credit: 0 },
            { accountCode: creditAcct, debit: 0, credit: refundAmt },
          ],
        });
      }

      await tx.auditLog.create({
        data: {
          userId: session.id || undefined,
          action: "SALES_RETURN_RECORDED",
          entityType: "SALES_RETURN",
          entityId: invoice.id,
          newData: {
            businessId,
            creditNoteNumber,
            originalInvoiceNumber,
            returnedInvoiceItemIds,
            restockedIds,
            refundAmt,
            refundMethod,
          },
        },
      });

      return { restockedIds, returnedInvoiceItemIds, creditNoteNumber, refundAmt };
    }, { maxWait: 15000, timeout: 60000 });

    return NextResponse.json({ success: true, ...summary });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    const msg = error?.message || "";
    if (msg.startsWith("DUPLICATE_RETURN:") || msg.startsWith("INVALID_RETURN_STATE:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.startsWith("INVOICE_NOT_FOUND:")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    if (msg.startsWith("EXCESSIVE_REFUND:") || msg.startsWith("RETURN_ITEM_MISMATCH:")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Failed to persist sales return.", details: String(error) },
      { status: 500 }
    );
  }
}
