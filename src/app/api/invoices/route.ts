import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import {
  requireMerchantSession,
  requireBranchScope,
  requirePermission,
} from "@/lib/authSessionHelper";
import {
  ApiContractError,
  PaginationQuerySchema,
  SalesReturnPatchSchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  parseQueryParams,
  validateWithSchema,
} from "@/lib/api/contracts";
import {
  inferCustodyLocationFromTray,
  recordMetalTransferPairInTx,
} from "@/lib/metal/custodyService";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const query = parseQueryParams(request, PaginationQuerySchema);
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
      take: query.limit ?? 100,
    });

    return apiSuccessResponse({ invoices }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/invoices",
      fallbackMessage: "Failed to fetch invoices from database.",
    });
  }
}

import { mapPaymentMethodToDb } from "@/lib/prismaMappers";
import {
  ensureBusinessRecord,
  normalizeGstin,
} from "@/lib/prismaBusinessHelper";
import { postBalancedJournalEntry } from "@/lib/accounting/journalService";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  finalizeInvoiceInTransaction,
  validateAndNormalizeInvoicePayload,
  InvoiceValidationError,
  InvoicePermissionError,
  InvoiceQuotaError,
  SyncConflictError,
} from "@/lib/invoicing/finalizeInvoiceService";

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const body = await parseJsonBody<Record<string, any>>(request);
    const session = await requirePermission(request, "FINALIZE_RETAIL_BILL", body);
    const resolvedBusinessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session, body);

    const { businessId = resolvedBusinessId } = body;

    // Check subscription status BEFORE input validation so suspended/expired tenants fail closed cleanly (403)
    const posAccess = await checkFeatureAccess(businessId, "module.pos");
    if (!posAccess.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        posAccess.reason || "Subscription does not permit invoice creation."
      );
    }

    // Authoritative Server-Side Invoice Arithmetic & Overpayment Verification
    validateAndNormalizeInvoicePayload(body, { sessionRole: session.role });

    await ensureBusinessRecord(businessId);

    const forceJournalFail =
      process.env.NODE_ENV !== "production" &&
      request.headers.get("x-test-force-journal-fail") === "1";

    const result = await prisma.$transaction(
      async (tx) => {
        const finalized = await finalizeInvoiceInTransaction(tx, {
          businessId,
          branchId: scopedBranchId,
          sessionRole: session.role,
          createdById: session.id,
          payload: body,
          movementSourceLabel: "Retail Invoice",
          idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
          forceJournalFailForTest: forceJournalFail,
        });
        return finalized;
      },
      { maxWait: 20000, timeout: 90000 }
    );

    return apiSuccessResponse(
      {
        invoice: result.invoice,
        officialInvoiceNumber: result.officialInvoiceNumber,
        idempotentReplay: Boolean((result as any).idempotentReplay),
      },
      { status: (result as any).idempotentReplay ? 200 : 201, requestId }
    );
  } catch (error: any) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/invoices",
      fallbackMessage: "Failed to persist invoice transaction.",
    });
  }
}

export async function PATCH(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "PROCESS_SALES_RETURN", rawBody);
    const businessId = session.businessId;
    const body = validateWithSchema(SalesReturnPatchSchema, rawBody);
    const {
      creditNoteNumber,
      originalInvoiceNumber,
      returnedItems = [],
      totalRefundAmount = 0,
      refundMethod = "Credit Note",
      customerPhone,
    } = body;

    const refundAmt = Number(totalRefundAmount || 0);
    if (!Number.isFinite(refundAmt) || refundAmt < 0) {
      throw new ApiContractError("VALIDATION_ERROR", "Validation Error: Refund amount cannot be negative.");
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

          await recordMetalTransferPairInTx(tx, {
            businessId,
            branchId: invoice.branchId || matchedStock.branchId || null,
            fromLocation: "EXTERNAL_SOLD",
            toLocation: inferCustodyLocationFromTray(toStatus, toLocation),
            metal: matchedStock.metal,
            purityKey: matchedStock.purityKey,
            grossWeight: Number(matchedStock.grossWeight || 0),
            netWeight: Number(matchedStock.netWeight || 0),
            fineWeight: Number(matchedStock.fineGoldEq || matchedStock.netWeight || 0),
            movementKind: "SALES_RETURN",
            stockItemId: matchedStock.id,
            sourceType: "SALES_RETURN",
            sourceId: creditNoteNumber,
            actorId: session.id || null,
            notes: `Sales Return ${creditNoteNumber} on Invoice ${originalInvoiceNumber}`,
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
          branchId: invoice.branchId || null,
          transactionType: "POS_RETURN",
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

    return apiSuccessResponse({ ...summary }, { requestId });
  } catch (error: any) {
    return apiErrorResponse(error, requestId, {
      route: "PATCH /api/invoices",
      fallbackMessage: "Failed to persist sales return.",
    });
  }
}
