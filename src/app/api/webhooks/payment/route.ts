import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  verifyGatewayWebhookSignature,
  completePaymentAndActivateSubscription,
  handlePaymentFailure,
  handleRefundProcessed,
} from "@/lib/payments/gatewayService";

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature =
      request.headers.get("x-razorpay-signature") ||
      request.headers.get("x-webhook-signature");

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
    const externalEventId =
      request.headers.get("x-razorpay-event-id") ||
      event.event_id ||
      event.id ||
      `${eventType}:${event.payload?.payment?.entity?.id || event.payload?.refund?.entity?.id || signature.slice(0, 24)}`;

    if (externalEventId && typeof (prisma as any).paymentWebhookEvent?.findUnique === "function") {
      try {
        const dup = await (prisma as any).paymentWebhookEvent.findUnique({
          where: { externalEventId: String(externalEventId) },
        });
        if (dup) {
          return NextResponse.json({ success: true, processed: false, idempotent: true });
        }
        await (prisma as any).paymentWebhookEvent.create({
          data: {
            provider: "RAZORPAY",
            externalEventId: String(externalEventId),
            eventType: String(eventType),
            payload: event,
          },
        });
      } catch {}
    }

    // 1. Payment Captured / Succeeded
    if (eventType === "payment.captured" || eventType === "order.paid" || eventType === "payment_intent.succeeded") {
      const payload = event.payload?.payment?.entity || event.data?.object || event;
      const gatewayOrderId = payload.order_id || payload.orderId || payload.id;
      const gatewayPaymentId = payload.id || payload.paymentId;
      if (!gatewayPaymentId) {
        return NextResponse.json(
          { error: "Missing payment identifier in webhook payload." },
          { status: 400 }
        );
      }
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

    // 2. Payment Failed
    if (eventType === "payment.failed" || eventType === "payment_intent.payment_failed") {
      const payload = event.payload?.payment?.entity || event.data?.object || event;
      const gatewayOrderId = payload.order_id || payload.orderId;
      const gatewayPaymentId = payload.id || payload.paymentId;
      const reason = payload.error_description || payload.error_reason || "Payment capture failed";

      const updated = await handlePaymentFailure({
        gatewayOrderId,
        gatewayPaymentId,
        reason,
      });

      return NextResponse.json({ success: true, processed: true, action: "PAYMENT_FAILED", record: updated });
    }

    // 3. Refund Processed
    if (eventType === "refund.processed" || eventType === "refund.created" || eventType === "charge.refunded") {
      const payload = event.payload?.refund?.entity || event.data?.object || event;
      const gatewayPaymentId = payload.payment_id || payload.charge;
      const gatewayRefundId = payload.id;
      const refundAmountPaise = payload.amount;
      const reason = payload.notes?.reason || "Customer refund processed via gateway";

      const updated = await handleRefundProcessed({
        gatewayPaymentId,
        gatewayRefundId,
        refundAmountPaise,
        reason,
      });

      return NextResponse.json({ success: true, processed: true, action: "REFUND_PROCESSED", record: updated });
    }

    return NextResponse.json({ success: true, message: `Webhook '${eventType}' received and logged.` });
  } catch (error: any) {
    return NextResponse.json(
      { error: "Webhook processing failure.", details: String(error) },
      { status: 500 }
    );
  }
}
