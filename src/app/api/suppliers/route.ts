import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbSupplier, mapDbSupplierPayment } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  buildSupplierStatement,
  recordSupplierPaymentInTransaction,
  reverseSupplierPaymentInTransaction,
  validateNewSupplierPayload,
} from "@/modules/suppliers/service";

function mapSupplierRouteError(error: unknown, fallbackMessage: string) {
  const authErr = authErrorResponse(error);
  if (authErr) return authErr;

  const msg = String((error as any)?.message || error);
  if (msg.includes("VALIDATION_ERROR:")) {
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  if (msg.includes("SUPPLIER_NOT_FOUND") || msg.includes("NOT_FOUND:")) {
    return NextResponse.json(
      { error: msg.includes("SUPPLIER_NOT_FOUND") ? "Supplier not found for this business." : msg },
      { status: 404 }
    );
  }
  if (msg.includes("DUPLICATE_SUBMISSION:") || msg.includes("REVERSAL_CONFLICT:")) {
    return NextResponse.json({ error: msg }, { status: 409 });
  }
  return NextResponse.json(
    { error: fallbackMessage, details: String(error) },
    { status: 500 }
  );
}

function enrichMappedSupplierPayment(raw: any) {
  return {
    ...mapDbSupplierPayment(raw),
    voucherNumber: raw.voucherNumber || undefined,
    status: raw.status === "REVERSED" ? ("REVERSED" as const) : ("POSTED" as const),
    reversedById: raw.reversedById ?? null,
    reversedAt: raw.reversedAt ? new Date(raw.reversedAt).toISOString() : null,
  };
}

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "VIEW_PURCHASE_COSTS");
    const tenantId = session.businessId;

    const url = new URL(request.url);
    const wantStatement = url.searchParams.get("statement") === "1";
    const supplierId = url.searchParams.get("supplierId");

    if (wantStatement && supplierId) {
      const [supplier, purchases, payments] = await Promise.all([
        prisma.supplier.findFirst({ where: { id: supplierId, businessId: tenantId } }),
        prisma.purchaseInvoice.findMany({
          where: { businessId: tenantId, supplierId },
          orderBy: { invoiceDate: "asc" },
        }),
        prisma.supplierPayment.findMany({
          where: { businessId: tenantId, supplierId },
          include: { supplier: { select: { name: true } } },
          orderBy: { date: "asc" },
        }),
      ]);

      if (!supplier) {
        return NextResponse.json({ error: "Supplier not found for this business." }, { status: 404 });
      }

      const statement = buildSupplierStatement(supplier, purchases, payments);
      return NextResponse.json({
        success: true,
        supplier: mapDbSupplier(supplier),
        statement,
      });
    }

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
      payments: payments.map(enrichMappedSupplierPayment),
    });
  } catch (error) {
    return mapSupplierRouteError(error, "Failed to fetch suppliers.");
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
      const mergedPayload = {
        ...payload,
        supplierId: payload.supplierId || body.supplierId,
        idempotencyKey: payload.idempotencyKey || body.idempotencyKey,
      };
      const res = await prisma.$transaction((tx) =>
        recordSupplierPaymentInTransaction(tx, {
          businessId,
          branchId: session.branchId ?? null,
          createdById: session.id,
          payload: mergedPayload,
        })
      );
      return NextResponse.json({
        success: true,
        supplier: mapDbSupplier(res.supplier),
        payment: enrichMappedSupplierPayment(res.payment),
      });
    }

    if (action && action !== "add_supplier") {
      return NextResponse.json({ error: `Unsupported supplier action: ${action}` }, { status: 400 });
    }

    const supInput = validateNewSupplierPayload({
      ...payload,
      name: payload.name || body.name,
    });

    const supplier = await prisma.supplier.create({
      data: {
        businessId,
        name: supInput.name,
        contactPerson: supInput.contactPerson || undefined,
        phone: supInput.phone || "",
        city: supInput.city || "Jaipur",
        gstin: supInput.gstin || undefined,
        metalSupplied:
          String(supInput.metalSupplied || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
        ...(supInput.openingBalanceINR
          ? { outstandingDue: new Prisma.Decimal(Number(supInput.openingBalanceINR).toFixed(2)) }
          : {}),
        ...(supInput.openingFineGoldGrams
          ? { fineGoldBalance: new Prisma.Decimal(Number(supInput.openingFineGoldGrams).toFixed(3)) }
          : {}),
      },
    });
    return NextResponse.json({ success: true, supplier: mapDbSupplier(supplier) }, { status: 201 });
  } catch (error: any) {
    return mapSupplierRouteError(error, "Failed to save supplier operation.");
  }
}

export async function PATCH(request: Request) {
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

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Supplier operations disabled for current plan." },
        { status: 403 }
      );
    }

    if (body?.action !== "reverse_payment") {
      return NextResponse.json(
        { error: `Unsupported PATCH action: ${String(body?.action || "")}` },
        { status: 400 }
      );
    }

    const mergedPayload = {
      ...(body.payload || {}),
      action: "reverse_payment" as const,
      paymentId: body.payload?.paymentId || body.paymentId,
      reason: body.payload?.reason ?? body.reason,
      idempotencyKey: body.payload?.idempotencyKey || body.idempotencyKey,
    };

    const res = await prisma.$transaction((tx) =>
      reverseSupplierPaymentInTransaction(tx, {
        businessId,
        branchId: session.branchId ?? null,
        createdById: session.id,
        payload: mergedPayload,
      })
    );

    return NextResponse.json({
      success: true,
      supplier: mapDbSupplier(res.supplier),
      payment: enrichMappedSupplierPayment(res.payment),
      reversalJournalEntryId: res.reversalJournalEntry?.id ?? null,
      reversalVoucherNumber: res.reversalJournalEntry?.voucherNumber ?? null,
    });
  } catch (error: any) {
    return mapSupplierRouteError(error, "Failed to reverse supplier payment.");
  }
}
