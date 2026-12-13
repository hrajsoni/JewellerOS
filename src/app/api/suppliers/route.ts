import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbSupplier, mapDbSupplierPayment } from "@/lib/prismaMappers";
import { ensureBusinessRecord, adjustAccountBalance } from "@/lib/prismaBusinessHelper";
import { resolveRequestBusinessId, requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);

    const [suppliers, payments] = await Promise.all([
      prisma.supplier.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
      prisma.supplierPayment.findMany({
        where: { businessId: tenantId },
        include: { supplier: { select: { name: true } } },
        orderBy: { date: "desc" },
        take: 100,
      }),
    ]);

    return NextResponse.json({
      success: true,
      suppliers: suppliers.map(mapDbSupplier),
      payments: payments.map(mapDbSupplierPayment),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch suppliers.", details: String(error) },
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
    const { action, payload = {} } = body;

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Supplier operations disabled for current plan." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);

    if (action === "record_payment") {
      const targetSupplierId = payload.supplierId || body.supplierId;
      if (!targetSupplierId) {
        return NextResponse.json({ error: "supplierId is required to record payment." }, { status: 400 });
      }
      const amount = Number(payload.amount || 0);
      const res = await prisma.$transaction(async (tx) => {
        const existingSupplier = await tx.supplier.findFirst({
          where: { id: String(targetSupplierId), businessId },
        });
        if (!existingSupplier) {
          throw new Error("SUPPLIER_NOT_FOUND");
        }
        const supplier = await tx.supplier.update({
          where: { id: existingSupplier.id },
          data: { outstandingDue: { decrement: new Prisma.Decimal(amount) } },
        });
        const payment = await tx.supplierPayment.create({
          data: {
            businessId,
            supplierId: supplier.id,
            amount: new Prisma.Decimal(amount),
            method: payload.method || "Cash",
            referenceNo: payload.referenceNo || undefined,
            notes: payload.notes || undefined,
          },
          include: { supplier: { select: { name: true } } },
        });
        const cashAcct = String(payload.method || "Cash").toLowerCase().includes("bank")
          ? "1020"
          : String(payload.method || "Cash").toLowerCase().includes("upi")
          ? "1030"
          : "1010";
        await adjustAccountBalance(tx, businessId, cashAcct, -amount);
        await adjustAccountBalance(tx, businessId, "2010", -amount);
        return { supplier, payment };
      });
      return NextResponse.json({
        success: true,
        supplier: mapDbSupplier(res.supplier),
        payment: mapDbSupplierPayment(res.payment),
      });
    }

    if (action && action !== "add_supplier") {
      return NextResponse.json({ error: `Unsupported supplier action: ${action}` }, { status: 400 });
    }
    if (!payload.name && !body.name) {
      return NextResponse.json({ error: "Supplier name is required." }, { status: 400 });
    }
    const supplier = await prisma.supplier.create({
      data: {
        businessId,
        name: payload.name || body.name,
        contactPerson: payload.contactPerson || undefined,
        phone: payload.phone || "",
        city: payload.city || "Jaipur",
        gstin: payload.gstin || undefined,
        metalSupplied: String(payload.metalSupplied || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
      },
    });
    return NextResponse.json({ success: true, supplier: mapDbSupplier(supplier) }, { status: 201 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (String(error?.message || error).includes("SUPPLIER_NOT_FOUND")) {
      return NextResponse.json({ error: "Supplier not found for this business." }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Failed to save supplier operation.", details: String(error) },
      { status: 500 }
    );
  }
}
