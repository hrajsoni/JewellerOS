import { NextResponse } from "next/server";
import { requireUserSession } from "@/lib/authSessionHelper";
import { createPaymentOrder } from "@/lib/payments/gatewayService";
import { BillingInterval } from "@prisma/client";

export async function POST(request: Request) {
  try {
    const auth = requireUserSession(request);
    if ("error" in auth) return auth.error;

    const body = await request.json();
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
      businessId: auth.session.businessId,
      planSlug: String(planSlug).trim().toLowerCase(),
      billingInterval: billingInterval as BillingInterval,
      promoCode: promoCode ? String(promoCode).trim() : undefined,
      paymentMethod,
      notes,
    });

    return NextResponse.json({ success: true, order });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to create payment order.", details: String(error) },
      { status: 400 }
    );
  }
}
