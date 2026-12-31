import { NextResponse } from "next/server";
import { requireBillingAuthority, authErrorResponse } from "@/lib/authSessionHelper";
import {
  createPaymentOrder,
  submitManualPaymentForReview,
  verifyRazorpayPaymentSignature,
  completePaymentAndActivateSubscription,
} from "@/lib/payments/gatewayService";
import { BillingInterval } from "@prisma/client";

/**
 * Consolidated Merchant Upgrade Route (Strictly OWNER authorized):
 * - Online verified payment: cryptographically verifies razorpaySignature before activation.
 * - Offline wire/UPI payments: creates a payment with status PENDING_VERIFICATION for admin audit.
 * - Online order intent: generates a pending order with gatewayOrderId for Razorpay checkout.
 * - Under NO circumstances is an unverified reference number trusted for instant activation.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requireBillingAuthority(request, body);
    const businessId = session.businessId;

    const {
      targetPlanSlug,
      billingInterval = "MONTHLY",
      promoCode,
      paymentMethod = "GATEWAY_ONLINE",
      referenceNumber,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      notes,
    } = body;

    // 1. Online Payment Verification & Activation Callback
    if (razorpayOrderId && razorpayPaymentId && razorpaySignature) {
      const isValid = verifyRazorpayPaymentSignature({
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        signature: razorpaySignature,
      });

      if (!isValid) {
        return NextResponse.json(
          { error: "Cryptographic signature verification failed. Untrusted payment." },
          { status: 403 }
        );
      }

      const activation = await completePaymentAndActivateSubscription({
        gatewayOrderId: razorpayOrderId,
        gatewayPaymentId: razorpayPaymentId,
        gatewaySignature: razorpaySignature,
        expectedBusinessId: businessId,
      });

      return NextResponse.json({
        success: true,
        workflow: "ONLINE_VERIFIED",
        activated: true,
        subscription: activation.newSubscription,
        invoiceNumber: activation.invoiceNumber,
      });
    }

    if (!targetPlanSlug) {
      return NextResponse.json({ error: "targetPlanSlug is required." }, { status: 400 });
    }

    // 2. Offline Manual Workflow -> requires platform admin review
    const isOffline = ["BANK_TRANSFER", "UPI", "CHEQUE", "CASH"].includes(paymentMethod.toUpperCase()) && referenceNumber;

    if (isOffline) {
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

    // 3. Online gateway workflow -> creates secure order requiring cryptographic signature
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
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: error?.message || "Failed to process plan upgrade.", details: String(error) },
      { status: 400 }
    );
  }
}
