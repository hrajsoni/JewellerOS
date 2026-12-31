import { NextResponse } from "next/server";
import { BillingInterval } from "@prisma/client";
import { requireBillingAuthority, authErrorResponse } from "@/lib/authSessionHelper";
import {
  getBusinessEntitlementSummary,
  purchaseSubscriptionAddon,
  schedulePlanDowngrade,
  scheduleSubscriptionCancellation,
} from "@/lib/entitlements/service";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requireBillingAuthority(request, body);
    const businessId = session.businessId;
    const { action } = body;

    if (action === "cancel_at_period_end") {
      const cancel = body.cancelAtPeriodEnd !== false;
      const sub = await scheduleSubscriptionCancellation({
        businessId,
        cancelAtPeriodEnd: cancel,
        reason: body.reason ? String(body.reason) : undefined,
        actorId: session.id,
      });
      const summary = await getBusinessEntitlementSummary(businessId);
      return NextResponse.json({
        success: true,
        subscription: sub,
        summary,
        message: cancel
          ? "Cancellation scheduled at period end. Paid access continues until expiry."
          : "Scheduled cancellation withdrawn.",
      });
    }

    if (action === "schedule_downgrade") {
      if (!body.targetPlanSlug) {
        return NextResponse.json({ error: "targetPlanSlug is required." }, { status: 400 });
      }
      const sub = await schedulePlanDowngrade({
        businessId,
        targetPlanSlug: String(body.targetPlanSlug).trim().toLowerCase(),
        billingInterval: (body.billingInterval as BillingInterval) || undefined,
        actorId: session.id,
      });
      const summary = await getBusinessEntitlementSummary(businessId);
      return NextResponse.json({
        success: true,
        subscription: sub,
        summary,
        message: "Downgrade scheduled for next renewal date. No showroom data or branches will be deleted.",
      });
    }

    if (action === "purchase_addon") {
      if (!body.addonType) {
        return NextResponse.json({ error: "addonType is required." }, { status: 400 });
      }
      const res = await purchaseSubscriptionAddon({
        businessId,
        addonType: String(body.addonType),
        quantity: Number(body.quantity || 1),
        paymentMethod: body.paymentMethod ? String(body.paymentMethod) : "UPI",
        referenceNumber: body.referenceNumber ? String(body.referenceNumber) : undefined,
        actorId: session.id,
      });
      const summary = await getBusinessEntitlementSummary(businessId);
      return NextResponse.json({
        success: true,
        addon: res.addon,
        invoiceNumber: res.invoiceNumber,
        summary,
        message: `Add-on activated (${res.invoiceNumber})`,
      });
    }

    return NextResponse.json(
      { error: "Invalid action. Use cancel_at_period_end, schedule_downgrade, or purchase_addon." },
      { status: 400 }
    );
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: error?.message || "Failed to update subscription configuration." },
      { status: 400 }
    );
  }
}
