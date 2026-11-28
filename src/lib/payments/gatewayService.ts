import crypto from "node:crypto";
import { Prisma, PrismaClient, SubscriptionStatus, BillingInterval } from "@prisma/client";
import prisma from "@/lib/prisma";
import { validatePromoCode, redeemPromoCode } from "@/lib/promo/service";
import { queueOutboxEvent } from "@/lib/events/durableWorker";

const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || "whsec_jewelbill_production_default_secret_2026";

export interface CreateOrderParams {
  businessId: string;
  planSlug: string;
  billingInterval?: BillingInterval;
  promoCode?: string;
  paymentMethod?: string;
  notes?: string;
}

export interface ManualPaymentSubmissionParams {
  businessId: string;
  planSlug: string;
  billingInterval?: BillingInterval;
  promoCode?: string;
  paymentMethod: "UPI" | "BANK_TRANSFER" | "CHEQUE" | "CASH";
  referenceNumber: string;
  notes?: string;
}

/**
 * Creates a cryptographically indexed pending payment order.
 * Does NOT activate subscription until payment signature is verified or admin confirms.
 */
export async function createPaymentOrder(
  params: CreateOrderParams,
  dbClient: Prisma.TransactionClient | PrismaClient = prisma
) {
  const {
    businessId,
    planSlug,
    billingInterval = BillingInterval.MONTHLY,
    promoCode,
    paymentMethod = "GATEWAY_ONLINE",
    notes,
  } = params;

  const plan = await dbClient.plan.findUnique({
    where: { slug: planSlug },
  });

  if (!plan) {
    throw new Error(`Plan with slug '${planSlug}' does not exist.`);
  }

  // Calculate pricing
  let basePrice = Number(plan.monthlyPrice);
  if (billingInterval === BillingInterval.YEARLY && plan.yearlyPrice) {
    basePrice = Number(plan.yearlyPrice);
  } else if (billingInterval === BillingInterval.QUARTERLY && plan.quarterlyPrice) {
    basePrice = Number(plan.quarterlyPrice);
  }

  // Validate promo code if entered
  let discountAmount = 0;
  let promoId: string | undefined = undefined;

  if (promoCode && promoCode.trim()) {
    const promoCheck = await validatePromoCode(promoCode, plan.slug, basePrice, dbClient);
    if (!promoCheck.valid) {
      throw new Error(promoCheck.error || "Invalid promo code.");
    }
    discountAmount = promoCheck.discountAmount || 0;
    promoId = promoCheck.promoCodeId;
  }

  const netAmount = Math.max(0, basePrice - discountAmount);
  const now = new Date();

  // Find latest active subscription to link
  const currentSub = await dbClient.businessSubscription.findFirst({
    where: { businessId },
    orderBy: { createdAt: "desc" },
  });

  if (!currentSub) {
    throw new Error(`No existing business subscription found to attach payment.`);
  }

  const gatewayOrderId = `order_jb_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  const payment = await dbClient.subscriptionPayment.create({
    data: {
      subscriptionId: currentSub.id,
      amount: new Prisma.Decimal(basePrice),
      discountAmount: new Prisma.Decimal(discountAmount),
      netPaid: new Prisma.Decimal(netAmount),
      currency: "INR",
      paymentMethod,
      gateway: "RAZORPAY_COMPLIANT",
      gatewayOrderId,
      status: "PENDING",
      promoCodeId: promoId || null,
      notes: notes || `Order for ${plan.name} (${billingInterval})`,
    },
  });

  return {
    orderId: gatewayOrderId,
    paymentId: payment.id,
    amount: netAmount,
    currency: "INR",
    planName: plan.name,
    billingInterval,
    discountAmount,
    keyId: process.env.PAYMENT_GATEWAY_KEY_ID || "rzp_live_jewelbill",
  };
}

/**
 * Cryptographically verifies webhook signature using HMAC SHA-256 with constant-time equality.
 */
export function verifyGatewayWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string = WEBHOOK_SECRET
): boolean {
  if (!rawBody || !signature || !secret) return false;

  try {
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");

    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSignature);

    if (sigBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expectedBuf);
  } catch {
    return false;
  }
}

/**
 * Atomically marks payment COMPLETED, preserves subscription history by superseding old subscription,
 * activates new subscription, and queues outbox event.
 */
export async function completePaymentAndActivateSubscription(params: {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  gatewaySignature?: string;
  verifiedByAdminId?: string;
}) {
  const { gatewayOrderId, gatewayPaymentId, gatewaySignature, verifiedByAdminId } = params;

  return await prisma.$transaction(
    async (tx) => {
      const payment = await tx.subscriptionPayment.findUnique({
        where: { gatewayOrderId },
        include: {
          subscription: {
            include: { business: true },
          },
          promoCode: true,
        },
      });

      if (!payment) {
        throw new Error(`Payment order '${gatewayOrderId}' not found.`);
      }

      if (payment.status === "COMPLETED") {
        console.log(`[GatewayService] Order '${gatewayOrderId}' already completed (Idempotent).`);
        return { success: true, payment, idempotent: true };
      }

      const businessId = payment.subscription.businessId;
      const now = new Date();

      // Redeem promo code if one was applied
      if (payment.promoCodeId) {
        await redeemPromoCode(payment.promoCodeId, tx);
      }

      // Generate immutable formal tax invoice number
      const invoiceNumber = `JB-INV-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

      // 1. Mark Payment COMPLETED
      const updatedPayment = await tx.subscriptionPayment.update({
        where: { id: payment.id },
        data: {
          status: "COMPLETED",
          invoiceNumber,
          gatewayPaymentId,
          gatewaySignature: gatewaySignature || null,
          verifiedByAdminId: verifiedByAdminId || null,
          paidAt: now,
        },
      });

      // 2. Preserve Subscription History: Mark old subscription SUPERSEDED
      const previousSub = payment.subscription;
      await tx.businessSubscription.update({
        where: { id: previousSub.id },
        data: {
          status: SubscriptionStatus.SUPERSEDED,
          cancelledAt: now,
          notes: `Superseded by payment ${updatedPayment.invoiceNumber} on ${now.toISOString()}`,
        },
      });

      // 3. Create Fresh Active Subscription Record (Full historical contract preservation)
      const interval = previousSub.billingInterval;
      const periodEnd = new Date(now);
      if (interval === BillingInterval.YEARLY) {
        periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      } else if (interval === BillingInterval.QUARTERLY) {
        periodEnd.setMonth(periodEnd.getMonth() + 3);
      } else {
        periodEnd.setMonth(periodEnd.getMonth() + 1);
      }

      const newSubscription = await tx.businessSubscription.create({
        data: {
          businessId,
          planId: previousSub.planId,
          status: SubscriptionStatus.ACTIVE,
          billingInterval: interval,
          agreedPrice: updatedPayment.netPaid,
          startedAt: now,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          notes: `Activated via verified payment ${updatedPayment.invoiceNumber}`,
        },
      });

      // 4. Queue Durable Outbox Event
      await queueOutboxEvent(
        {
          eventType: "SUBSCRIPTION_PAYMENT_CONFIRMED",
          businessId,
          aggregateType: "Payment",
          aggregateId: updatedPayment.id,
          idempotencyKey: `pay_conf_${updatedPayment.id}_${now.getTime()}`,
          payload: {
            paymentId: updatedPayment.id,
            invoiceNumber: updatedPayment.invoiceNumber,
            amount: Number(updatedPayment.netPaid),
            previousSubscriptionId: previousSub.id,
            newSubscriptionId: newSubscription.id,
            periodEnd: periodEnd.toISOString(),
            verifiedByAdminId,
          },
        },
        tx
      );

      return {
        success: true,
        payment: updatedPayment,
        newSubscription,
        invoiceNumber,
      };
    },
    { maxWait: 15000, timeout: 30000 }
  );
}

/**
 * Handles offline / manual payment submissions (NEFT/RTGS/UPI QR).
 * Sets status to PENDING_VERIFICATION for Super Admin review.
 * Does NOT activate subscription immediately.
 */
export async function submitManualPaymentForReview(params: ManualPaymentSubmissionParams) {
  const {
    businessId,
    planSlug,
    billingInterval = BillingInterval.MONTHLY,
    promoCode,
    paymentMethod,
    referenceNumber,
    notes,
  } = params;

  const plan = await prisma.plan.findUnique({ where: { slug: planSlug } });
  if (!plan) throw new Error(`Plan '${planSlug}' does not exist.`);

  let basePrice = Number(plan.monthlyPrice);
  if (billingInterval === BillingInterval.YEARLY && plan.yearlyPrice) {
    basePrice = Number(plan.yearlyPrice);
  }

  let discountAmount = 0;
  let promoId: string | undefined = undefined;

  if (promoCode && promoCode.trim()) {
    const promoCheck = await validatePromoCode(promoCode, plan.slug, basePrice);
    if (!promoCheck.valid) throw new Error(promoCheck.error || "Invalid promo code.");
    discountAmount = promoCheck.discountAmount || 0;
    promoId = promoCheck.promoCodeId;
  }

  const netAmount = Math.max(0, basePrice - discountAmount);

  const currentSub = await prisma.businessSubscription.findFirst({
    where: { businessId },
    orderBy: { createdAt: "desc" },
  });

  if (!currentSub) throw new Error("No subscription record found for business.");

  const orderId = `manual_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;

  const payment = await prisma.subscriptionPayment.create({
    data: {
      subscriptionId: currentSub.id,
      amount: new Prisma.Decimal(basePrice),
      discountAmount: new Prisma.Decimal(discountAmount),
      netPaid: new Prisma.Decimal(netAmount),
      currency: "INR",
      paymentMethod,
      gatewayOrderId: orderId,
      gatewayPaymentId: referenceNumber,
      status: "PENDING_VERIFICATION",
      promoCodeId: promoId || null,
      notes: notes || `Manual payment submitted for approval (Ref: ${referenceNumber})`,
    },
  });

  // Notify Super Admin via outbox event
  await queueOutboxEvent({
    eventType: "SUBSCRIPTION_PAYMENT_FAILED", // Or manual submission notification
    businessId,
    aggregateType: "Payment",
    aggregateId: payment.id,
    idempotencyKey: `man_sub_${payment.id}`,
    payload: {
      action: "MANUAL_PAYMENT_SUBMITTED",
      paymentId: payment.id,
      referenceNumber,
      netAmount,
      planName: plan.name,
    },
  });

  return {
    success: true,
    paymentId: payment.id,
    status: "PENDING_VERIFICATION",
    message: "Payment reference submitted successfully. Super Admin verification in progress.",
  };
}

/**
 * Super Admin manually approves a pending bank wire or UPI payment.
 */
export async function approveManualPaymentByAdmin(paymentId: string, adminId: string, notes?: string) {
  const payment = await prisma.subscriptionPayment.findUnique({
    where: { id: paymentId },
  });

  if (!payment) throw new Error("Payment record not found.");
  if (payment.status !== "PENDING_VERIFICATION" && payment.status !== "PENDING") {
    throw new Error(`Cannot approve payment with status '${payment.status}'.`);
  }

  return await completePaymentAndActivateSubscription({
    gatewayOrderId: payment.gatewayOrderId || `manual_${payment.id}`,
    gatewayPaymentId: payment.gatewayPaymentId || `MANUAL_UTR_${Date.now()}`,
    verifiedByAdminId: adminId,
  });
}

/**
 * Super Admin rejects an invalid or fraudulent manual payment reference.
 */
export async function rejectManualPaymentByAdmin(paymentId: string, adminId: string, reason: string) {
  const payment = await prisma.subscriptionPayment.findUnique({
    where: { id: paymentId },
    include: { subscription: true },
  });

  if (!payment) throw new Error("Payment record not found.");

  const updated = await prisma.subscriptionPayment.update({
    where: { id: paymentId },
    data: {
      status: "REJECTED",
      rejectionReason: reason,
      verifiedByAdminId: adminId,
    },
  });

  await queueOutboxEvent({
    eventType: "SUBSCRIPTION_PAYMENT_FAILED",
    businessId: payment.subscription.businessId,
    aggregateType: "Payment",
    aggregateId: payment.id,
    idempotencyKey: `pay_rej_${payment.id}`,
    payload: {
      action: "PAYMENT_REJECTED",
      paymentId: payment.id,
      reason,
      adminId,
    },
  });

  return { success: true, payment: updated };
}
