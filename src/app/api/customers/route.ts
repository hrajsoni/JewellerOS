import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbCustomer } from "@/lib/prismaMappers";
import { ensureBusinessRecord, adjustAccountBalance, normalizeGstin } from "@/lib/prismaBusinessHelper";
import { resolveRequestBusinessId, authErrorResponse } from "@/lib/authSessionHelper";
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
    const resolvedBusinessId = await resolveRequestBusinessId(request, body);
    const {
      businessId = resolvedBusinessId,
      customerId,
      customerPhone,
      customerName,
      paymentAmount = 0,
      entryType = "collect_udhar",
      method = "Cash",
    } = body;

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

      const isCharge = entryType === "add_udhar";
      const cust = await tx.customer.update({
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

      if (isCharge) {
        await adjustAccountBalance(tx, businessId, "1050", amt);
      } else {
        await adjustAccountBalance(tx, businessId, acctCode, amt);
        if (entryType === "record_advance") {
          await adjustAccountBalance(tx, businessId, "2030", amt);
        } else {
          await adjustAccountBalance(tx, businessId, "1050", -amt);
        }
      }

      return cust;
    });

    return NextResponse.json({ success: true, customer: mapDbCustomer(updated) });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Failed to update customer balance.", details: String(error) },
      { status: 500 }
    );
  }
}
