import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  createPurchaseInTransaction,
  processPurchaseReturnInTransaction,
} from "@/modules/suppliers/service";

function mapPurchaseRouteError(error: unknown, fallbackMessage: string) {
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
  if (
    msg.includes("DUPLICATE_SUBMISSION:") ||
    msg.includes("BARCODE_CONFLICT:") ||
    msg.includes("CONFLICT_") ||
    msg.includes("REVERSAL_CONFLICT:")
  ) {
    return NextResponse.json({ error: msg }, { status: 409 });
  }
  if (msg.includes("allowance reached")) {
    return NextResponse.json({ error: msg }, { status: 403 });
  }
  return NextResponse.json(
    { error: fallbackMessage, details: String(error) },
    { status: 500 }
  );
}

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "VIEW_PURCHASE_COSTS");
    const tenantId = session.businessId;

    const url = new URL(request.url);
    const supplierId = url.searchParams.get("supplierId");

    const purchases = await prisma.purchaseInvoice.findMany({
      where: {
        businessId: tenantId,
        ...(supplierId ? { supplierId } : {}),
      },
      include: {
        items: true,
        supplier: true,
      },
      orderBy: { invoiceDate: "desc" },
      take: 100,
    });

    return NextResponse.json({ success: true, purchases });
  } catch (error) {
    return mapPurchaseRouteError(error, "Failed to fetch purchases from database.");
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

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Purchase & stock inwarding disabled for your current plan." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);

    const result = await prisma.$transaction(
      async (tx) =>
        createPurchaseInTransaction(tx, {
          businessId,
          branchId: session.branchId ?? null,
          createdById: session.id,
          payload: body,
        }),
      { maxWait: 10000, timeout: 20000 }
    );

    return NextResponse.json(
      {
        success: true,
        purchase: result.purchase,
        stockItemsCount: result.stockItems.length,
        allocationSummary: result.allocationSummary,
      },
      { status: 201 }
    );
  } catch (error: any) {
    return mapPurchaseRouteError(error, "Failed to inward wholesale purchase.");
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

    if (body?.action !== "purchase_return" || !body?.purchaseId) {
      return NextResponse.json(
        { error: "action='purchase_return' and purchaseId are required." },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(
      async (tx) =>
        processPurchaseReturnInTransaction(tx, {
          businessId,
          branchId: session.branchId ?? null,
          createdById: session.id,
          payload: body,
        }),
      { maxWait: 10000, timeout: 20000 }
    );

    return NextResponse.json({ success: true, purchase: result.purchase });
  } catch (error: any) {
    return mapPurchaseRouteError(error, "Failed to process purchase return.");
  }
}
