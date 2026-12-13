import { NextResponse } from "next/server";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { createPaymentOrder } from "@/lib/payments/gatewayService";
import { BillingInterval } from "@prisma/client";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", body);

    const {
      planSlug,
      billingInterval = BillingInterval.MONTHLY,
      promoCode,
      paymentMethod = "GATEWAY_ONLINE",
      notes,
    } = body;

    if (!planSlug) {
      return NextResponse.json({ error: "planSlug is required." }, { status: 400 });
    }

    const order = await createPaymentOrder({
      businessId: session.businessId,
      planSlug: String(planSlug).trim().toLowerCase(),
      billingInterval: billingInterval as BillingInterval,
      promoCode: promoCode ? String(promoCode).trim() : undefined,
      paymentMethod,
      notes,
    });

    return NextResponse.json({ success: true, order });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: error?.message || "Failed to create payment order.", details: String(error) },
      { status: 400 }
    );
  }
}
