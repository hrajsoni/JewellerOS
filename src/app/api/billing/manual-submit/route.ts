import { NextResponse } from "next/server";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { submitManualPaymentForReview } from "@/lib/payments/gatewayService";
import { BillingInterval } from "@prisma/client";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", body);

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
      businessId: session.businessId,
      planSlug: String(planSlug).trim().toLowerCase(),
      billingInterval: billingInterval as BillingInterval,
      promoCode: promoCode ? String(promoCode).trim() : undefined,
      paymentMethod,
      referenceNumber: String(referenceNumber).trim(),
      notes,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: error?.message || "Failed to submit manual payment.", details: String(error) },
      { status: 400 }
    );
  }
}
