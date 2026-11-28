import { NextResponse } from "next/server";
import { requireUserSession } from "@/lib/authSessionHelper";
import { submitManualPaymentForReview } from "@/lib/payments/gatewayService";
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
      paymentMethod = "UPI",
      referenceNumber,
      notes,
    } = body;

    if (!planSlug || !referenceNumber) {
      return NextResponse.json(
        { error: "planSlug and referenceNumber (UTR/Txn ID) are required." },
        { status: 400 }
      );
    }

    const result = await submitManualPaymentForReview({
      businessId: auth.session.businessId,
      planSlug: String(planSlug).trim().toLowerCase(),
      billingInterval: billingInterval as BillingInterval,
      promoCode: promoCode ? String(promoCode).trim() : undefined,
      paymentMethod,
      referenceNumber: String(referenceNumber).trim(),
      notes,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to submit manual payment.", details: String(error) },
      { status: 400 }
    );
  }
}
