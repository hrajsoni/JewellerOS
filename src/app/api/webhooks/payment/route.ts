import { NextResponse } from "next/server";
import {
  verifyGatewayWebhookSignature,
  completePaymentAndActivateSubscription,
} from "@/lib/payments/gatewayService";

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature =
      request.headers.get("x-razorpay-signature") ||
      request.headers.get("x-webhook-signature") ||
      request.headers.get("stripe-signature");

    if (!signature) {
      return NextResponse.json(
        { error: "Missing cryptographic webhook signature." },
        { status: 401 }
      );
    }

    const isValid = verifyGatewayWebhookSignature(rawBody, signature);
    if (!isValid) {
      return NextResponse.json(
        { error: "Invalid cryptographic signature. Access denied." },
        { status: 403 }
      );
    }

    const event = JSON.parse(rawBody);
    const eventType = event.event || event.type || "payment.captured";

    // Handle payment capture / authorization
    if (eventType === "payment.captured" || eventType === "order.paid" || eventType === "payment_intent.succeeded") {
      const payload = event.payload?.payment?.entity || event.data?.object || event;
      const gatewayOrderId = payload.order_id || payload.orderId || payload.id;
      const gatewayPaymentId = payload.id || payload.paymentId || `pay_${Date.now()}`;
      const amountPaise = payload.amount;
      const currency = payload.currency || "INR";
      const status = payload.status;

      if (gatewayOrderId) {
        // Enforce captured status if provided
        if (status && !["captured", "paid", "succeeded"].includes(status.toLowerCase())) {
          return NextResponse.json(
            { error: `Payment not in captured state: ${status}` },
            { status: 400 }
          );
        }

        const result = await completePaymentAndActivateSubscription({
          gatewayOrderId,
          gatewayPaymentId,
          gatewaySignature: signature,
          expectedAmountPaise: typeof amountPaise === "number" ? amountPaise : undefined,
          expectedCurrency: currency,
        });

        return NextResponse.json({ success: true, processed: true, result });
      }
    }

    return NextResponse.json({ success: true, message: "Webhook received and logged." });
  } catch (error: any) {
    return NextResponse.json(
      { error: "Webhook processing failure.", details: String(error) },
      { status: 500 }
    );
  }
}
