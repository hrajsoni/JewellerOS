import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbCustomer } from "@/lib/prismaMappers";
import { ensureBusinessRecord, normalizeGstin, postBalancedJournalEntry } from "@/lib/prismaBusinessHelper";
import { requireAnyPermission, requirePermission } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  ApiContractError,
  CustomerCreateSchema,
  CustomerLedgerPatchSchema,
  PaginationQuerySchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  parseQueryParams,
  validateWithSchema,
} from "@/lib/api/contracts";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const query = parseQueryParams(request, PaginationQuerySchema);
    const session = await requireAnyPermission(request, [
      "MANAGE_CUSTOMERS",
      "FINALIZE_RETAIL_BILL",
      "MANAGE_GIRVI",
      "MANAGE_REPAIRS",
      "VIEW_OWNER_REPORTS",
    ]);
    const tenantId = session.businessId;

    const customers = await prisma.customer.findMany({
      where: { businessId: tenantId },
      include: { _count: { select: { invoices: true } } },
      orderBy: { createdAt: "desc" },
      take: query.limit ?? 500,
      ...(query.offset !== undefined
        ? { skip: query.offset }
        : query.page !== undefined
          ? { skip: (query.page - 1) * (query.limit ?? 500) }
          : {}),
    });

    return apiSuccessResponse(
      { customers: customers.map(mapDbCustomer) },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/customers",
      fallbackMessage: "Failed to fetch customers.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requireAnyPermission(
      request,
      ["MANAGE_CUSTOMERS", "FINALIZE_RETAIL_BILL", "MANAGE_GIRVI", "MANAGE_REPAIRS"],
      rawBody
    );
    const businessId = session.businessId;

    const access = await checkFeatureAccess(businessId, "module.customers");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Customers module restricted."
      );
    }

    const body = validateWithSchema(CustomerCreateSchema, rawBody);
    const {
      name,
      phone,
      email,
      city = "Jaipur",
      address,
      gstin,
      panNumber,
    } = body;

    await ensureBusinessRecord(businessId);

    const customer = await prisma.customer.upsert({
      where: {
        businessId_phone: {
          businessId,
          phone: phone.trim(),
        },
      },
      update: {
        name: name.trim().slice(0, 100),
        email: email || undefined,
        city: city ? city.trim().slice(0, 50) : undefined,
        address: address || undefined,
        gstin: normalizeGstin(gstin),
        panNumber: panNumber || undefined,
      },
      create: {
        businessId,
        name: name.trim().slice(0, 100),
        phone: phone.trim().slice(0, 20),
        email: email || undefined,
        city: city ? city.trim().slice(0, 50) : undefined,
        address: address || undefined,
        gstin: normalizeGstin(gstin),
        panNumber: panNumber || undefined,
      },
    });

    return apiSuccessResponse(
      { customer: mapDbCustomer(customer) },
      { status: 201, requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/customers",
      fallbackMessage: "Failed to save customer.",
    });
  }
}

export async function PATCH(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_CUSTOMERS", rawBody);
    const businessId = session.businessId;

    if (rawBody.entryType === "credit_adjustment") {
      await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    }

    const access = await checkFeatureAccess(businessId, "module.customers");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Customers module restricted."
      );
    }

    const body = validateWithSchema(CustomerLedgerPatchSchema, rawBody);
    const {
      customerId,
      customerPhone,
      customerName,
      paymentAmount,
      entryType,
      notes,
      idempotencyKey,
    } = body;
    const method = body.method || "Cash";
    const amt = paymentAmount;

    await ensureBusinessRecord(businessId);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

      if (idempotencyKey) {
        const dup = await tx.auditLog.findFirst({
          where: {
            entityType: "CUSTOMER_LEDGER_TXN",
            action: "CUSTOMER_LEDGER_ENTRY",
            newData: { path: ["idempotencyKey"], equals: String(idempotencyKey) },
          },
        });
        if (dup) {
          throw new Error("DUPLICATE_SUBMISSION: This customer payment reference was already processed.");
        }
      }

      let existing = null;
      if (customerId) {
        existing = await tx.customer.findFirst({ where: { id: customerId, businessId } });
        if (!existing) {
          throw new Error("Security Exception: Customer record does not belong to your showroom.");
        }
      }

      if (!existing && customerPhone) {
        existing = await tx.customer.findUnique({
          where: {
            businessId_phone: { businessId, phone: String(customerPhone).trim() },
          },
        });
      }

      if (!existing && customerPhone) {
        existing = await tx.customer.create({
          data: {
            businessId,
            name: customerName || "Showroom Customer",
            phone: String(customerPhone).trim(),
            city: "Jaipur",
            outstandingDue: new Prisma.Decimal(0),
          },
        });
      }

      if (!existing) {
        throw new Error("NOT_FOUND: Customer record not found in database.");
      }

      const currentDue = Number(existing.outstandingDue || 0);
      if ((entryType === "collect_udhar" || entryType === "credit_adjustment") && amt > currentDue + 0.01) {
        throw new Error(
          `OVERPAYMENT_CONFLICT: Collection/adjustment ₹${amt.toFixed(2)} exceeds current outstanding due ₹${currentDue.toFixed(2)}. Use 'record_advance' for customer advances.`
        );
      }

      const isCharge = entryType === "add_udhar";
      const isAdvance = entryType === "record_advance";
      const cust = isAdvance
        ? existing
        : await tx.customer.update({
            where: { id: existing.id },
            data: {
              outstandingDue: isCharge
                ? { increment: new Prisma.Decimal(amt) }
                : { decrement: new Prisma.Decimal(amt) },
            },
          });

      const lower = String(method).toLowerCase();
      const acctCode = lower.includes("upi")
        ? "1030"
        : lower.includes("bank") || lower.includes("card")
        ? "1020"
        : "1010";

      const branchId = session.branchId ?? null;
      const voucherNumber = `VCH-CUST-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      if (isCharge) {
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Customer Udhar added for ${existing.name}`,
          date: new Date(),
          branchId,
          transactionType: "CUSTOMER_UDHAR",
          createdById: session.id,
          lines: [
            { accountCode: "1050", debit: amt, credit: 0 },
            { accountCode: "3010", debit: 0, credit: amt },
          ],
        });
      } else if (isAdvance) {
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Customer Advance received from ${existing.name} via ${method}`,
          date: new Date(),
          branchId,
          transactionType: "CUSTOMER_ADVANCE",
          createdById: session.id,
          lines: [
            { accountCode: acctCode, debit: amt, credit: 0 },
            { accountCode: "2030", debit: 0, credit: amt },
          ],
        });
      } else if (entryType === "credit_adjustment") {
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Customer Credit Adjustment for ${existing.name}`,
          date: new Date(),
          branchId,
          transactionType: "CUSTOMER_ADJUSTMENT",
          createdById: session.id,
          lines: [
            { accountCode: "3010", debit: amt, credit: 0 },
            { accountCode: "1050", debit: 0, credit: amt },
          ],
        });
      } else {
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Customer Udhar collection from ${existing.name} via ${method}`,
          date: new Date(),
          branchId,
          transactionType: "CUSTOMER_RECEIPT",
          createdById: session.id,
          lines: [
            { accountCode: acctCode, debit: amt, credit: 0 },
            { accountCode: "1050", debit: 0, credit: amt },
          ],
        });
      }

      await tx.auditLog.create({
        data: {
          userId: session.id || undefined,
          action: "CUSTOMER_LEDGER_ENTRY",
          entityType: "CUSTOMER_LEDGER_TXN",
          entityId: existing.id,
          newData: {
            businessId,
            entryType,
            amount: amt,
            method,
            voucherNumber,
            notes: notes ? String(notes).slice(0, 200) : undefined,
            ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey) } : {}),
          },
        },
      });

      return cust;
    });

    return apiSuccessResponse({ customer: mapDbCustomer(updated) }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "PATCH /api/customers",
      fallbackMessage: "Failed to update customer balance.",
    });
  }
}
