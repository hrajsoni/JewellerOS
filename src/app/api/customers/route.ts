import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbCustomer } from "@/lib/prismaMappers";
import { ensureBusinessRecord, adjustAccountBalance, normalizeGstin, postBalancedJournalEntry } from "@/lib/prismaBusinessHelper";
import { resolveRequestBusinessId, requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);

    const customers = await prisma.customer.findMany({
      where: { businessId: tenantId },
      include: { _count: { select: { invoices: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    });

    return NextResponse.json({
      success: true,
      customers: customers.map(mapDbCustomer),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch customers.", details: String(error) },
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
      name,
      phone,
      email,
      city = "Jaipur",
      address,
      gstin,
      panNumber,
    } = body;

    const access = await checkFeatureAccess(businessId, "module.customers");
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason || "Customers module restricted." }, { status: 403 });
    }

    if (!name || !phone) {
      return NextResponse.json({ error: "Customer name and phone are required." }, { status: 400 });
    }

    await ensureBusinessRecord(businessId);

    const customer = await prisma.customer.upsert({
      where: {
        businessId_phone: {
          businessId,
          phone: String(phone).trim(),
        },
      },
      update: {
        name: String(name).trim().slice(0, 100),
        email: email || undefined,
        city: city ? String(city).trim().slice(0, 50) : undefined,
        address: address || undefined,
        gstin: normalizeGstin(gstin),
        panNumber: panNumber || undefined,
      },
      create: {
        businessId,
        name: String(name).trim().slice(0, 100),
        phone: String(phone).trim().slice(0, 20),
        email: email || undefined,
        city: city ? String(city).trim().slice(0, 50) : undefined,
        address: address || undefined,
        gstin: normalizeGstin(gstin),
        panNumber: panNumber || undefined,
      },
    });

    return NextResponse.json({ success: true, customer: mapDbCustomer(customer) }, { status: 201 });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Failed to save customer.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_CUSTOMERS", body);
    const businessId = session.businessId;
    const {
      customerId,
      customerPhone,
      customerName,
      paymentAmount = 0,
      entryType = "collect_udhar",
      method = "Cash",
      notes,
      idempotencyKey,
    } = body;

    const validEntryTypes = ["collect_udhar", "record_advance", "add_udhar", "credit_adjustment"];
    if (!validEntryTypes.includes(entryType)) {
      return NextResponse.json({ error: `Unsupported customer entryType '${entryType}'.` }, { status: 400 });
    }
    if (entryType === "credit_adjustment") {
      await requirePermission(request, "MANAGE_EMPLOYEES", body);
    }

    const access = await checkFeatureAccess(businessId, "module.customers");
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason || "Customers module restricted." }, { status: 403 });
    }

    const amt = Number(paymentAmount);
    if ((!customerId && !customerPhone) || !amt || amt <= 0) {
      return NextResponse.json(
        { error: "customerId or customerPhone and positive paymentAmount required." },
        { status: 400 }
      );
    }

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
        throw new Error("Customer record not found in database.");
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

      const voucherNumber = `VCH-CUST-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      if (isCharge) {
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Customer Udhar added for ${existing.name}`,
          date: new Date(),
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

    return NextResponse.json({ success: true, customer: mapDbCustomer(updated) });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    const msg = error?.message || "";
    if (msg.startsWith("DUPLICATE_SUBMISSION:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.startsWith("OVERPAYMENT_CONFLICT:")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Failed to update customer balance.", details: String(error) },
      { status: 500 }
    );
  }
}
