import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  requireMerchantSession,
  requireBranchScope,
  requirePermission,
  authErrorResponse,
} from "@/lib/authSessionHelper";

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const tenantId = session.businessId;
    const branchId = await requireBranchScope(request, session);

    const invoices = await prisma.invoice.findMany({
      where: { businessId: tenantId, ...(branchId ? { branchId } : {}) },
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
  postBalancedJournalEntry,
  normalizeGstin,
} from "@/lib/prismaBusinessHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  finalizeInvoiceInTransaction,
  validateAndNormalizeInvoicePayload,
  InvoiceValidationError,
  InvoiceQuotaError,
  SyncConflictError,
} from "@/lib/invoicing/finalizeInvoiceService";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "FINALIZE_RETAIL_BILL", body);
    const resolvedBusinessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session, body);

    const { businessId = resolvedBusinessId } = body;

    // Check subscription status BEFORE input validation so suspended/expired tenants fail closed cleanly (403)
    const posAccess = await checkFeatureAccess(businessId, "module.pos");
    if (!posAccess.allowed) {
      return NextResponse.json(
        { error: posAccess.reason || "Subscription does not permit invoice creation." },
        { status: 403 }
      );
    }

    // Authoritative Server-Side Invoice Arithmetic & Overpayment Verification
    validateAndNormalizeInvoicePayload(body);

    await ensureBusinessRecord(businessId);

    const forceJournalFail =
      process.env.NODE_ENV !== "production" &&
      request.headers.get("x-test-force-journal-fail") === "1";

    const result = await prisma.$transaction(
      async (tx) => {
        const finalized = await finalizeInvoiceInTransaction(tx, {
          businessId,
          branchId: scopedBranchId,
          createdById: body.createdById || session.id,
          payload: body,
          movementSourceLabel: "Retail Invoice",
          idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
          forceJournalFailForTest: forceJournalFail,
        });
        return finalized.invoice;
      },
      { maxWait: 20000, timeout: 90000 }
    );

    return NextResponse.json({ success: true, invoice: result }, { status: 201 });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    if (error instanceof SyncConflictError || String(error?.message || "").includes("Double-Selling Conflict:")) {
      return NextResponse.json({ error: error?.message || String(error) }, { status: 409 });
    }
    if (
      error instanceof InvoiceQuotaError ||
      String(error?.message || "").includes("limit exceeded") ||
      String(error?.message || "").includes("suspended") ||
      String(error?.message || "").includes("expired")
    ) {
      return NextResponse.json({ error: error?.message || String(error) }, { status: 403 });
    }
    if (
      error instanceof InvoiceValidationError ||
      String(error?.message || "").startsWith("Validation Error:") ||
      String(error?.message || "").startsWith("Security Exception:")
    ) {
      return NextResponse.json({ error: error?.message || String(error) }, { status: 400 });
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
