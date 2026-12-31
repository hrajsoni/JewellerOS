import { NextResponse } from "next/server";
import { resolveRequestBusinessId, authErrorResponse } from "@/lib/authSessionHelper";
import { ADDON_CATALOG, getBusinessEntitlementSummary } from "@/lib/entitlements/service";
import prisma from "@/lib/prisma";

export async function GET(request: Request) {
  try {
    const businessId = await resolveRequestBusinessId(request);
    if (!businessId) {
      return NextResponse.json({ error: "Missing business context." }, { status: 400 });
    }

    const [summary, availablePlans, recentPayments] = await Promise.all([
      getBusinessEntitlementSummary(businessId),
      prisma.plan.findMany({
        where: { isPublished: true, isArchived: false },
        orderBy: { sortOrder: "asc" },
        include: { entitlements: true },
      }),
      prisma.subscriptionPayment.findMany({
        where: { subscription: { businessId } },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          subscription: { select: { billingInterval: true, plan: { select: { name: true, slug: true } } } },
        },
      }),
    ]);

    const addonCatalog = Object.entries(ADDON_CATALOG).map(([addonType, spec]) => ({
      addonType,
      label: spec.label,
      unitPriceInr: spec.unitPriceInr,
      unitLabel: spec.unitLabel,
      metricKey: spec.metricKey,
    }));

    return NextResponse.json({
      summary,
      availablePlans,
      addonCatalog,
      recentPayments: recentPayments.map((p) => ({
        id: p.id,
        invoiceNumber: p.invoiceNumber,
        planName: p.subscription.plan.name,
        billingInterval: p.subscription.billingInterval,
        amount: Number(p.amount),
        discountAmount: Number(p.discountAmount),
        taxAmount: Number(p.taxAmount),
        netPaid: Number(p.netPaid),
        paymentMethod: p.paymentMethod,
        referenceNumber: p.gatewayPaymentId,
        status: p.status,
        rejectionReason: p.rejectionReason,
        paidAt: p.paidAt?.toISOString() || null,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch subscription status.", details: String(error) },
      { status: 500 }
    );
  }
}
