import { NextResponse } from "next/server";
import { requireMerchantBusinessId } from "@/lib/authSessionHelper";
import { createPaymentOrder, submitManualPaymentForReview } from "@/lib/payments/gatewayService";
import { BillingInterval } from "@prisma/client";

/**
 * Consolidated Merchant Upgrade Route:
 * - Online payments: creates a pending payment order with gatewayOrderId.
 * - Offline wire/UPI payments: creates a payment with status PENDING_VERIFICATION for admin audit.
 * - Under NO circumstances is an unverified reference number trusted for instant activation.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const businessId = await requireMerchantBusinessId(request, body);

    const {
      targetPlanSlug,
      billingInterval = "MONTHLY",
      promoCode,
      paymentMethod = "GATEWAY_ONLINE",
      referenceNumber,
      notes,
    } = body;

    if (!targetPlanSlug) {
      return NextResponse.json({ error: "targetPlanSlug is required." }, { status: 400 });
    }

    const isOffline = ["BANK_TRANSFER", "UPI", "CHEQUE", "CASH"].includes(paymentMethod.toUpperCase()) && referenceNumber;

    if (isOffline) {
      // Manual offline workflow -> requires platform admin review
      const submission = await submitManualPaymentForReview({
        businessId,
        planSlug: targetPlanSlug,
        billingInterval: billingInterval as BillingInterval,
        promoCode,
        paymentMethod: paymentMethod.toUpperCase() as any,
        referenceNumber,
        notes: notes || "Merchant manual submission via billing upgrade",
      });

      return NextResponse.json({
        success: true,
        workflow: "MANUAL_REVIEW",
        status: submission.status,
        paymentId: submission.paymentId,
        message: "Your payment reference has been submitted and is pending verification by Super Admin.",
      });
    }

    // Online gateway workflow -> creates secure order requiring cryptographic signature
    const order = await createPaymentOrder({
      businessId,
      planSlug: targetPlanSlug,
      billingInterval: billingInterval as BillingInterval,
      promoCode,
      paymentMethod: "GATEWAY_ONLINE",
      notes,
    });

    return NextResponse.json({
      success: true,
      workflow: "ONLINE_GATEWAY",
      order,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to process plan upgrade.", details: String(error) },
      { status: 400 }
    );
  }
}
