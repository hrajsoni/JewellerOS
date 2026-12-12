import crypto from "node:crypto";
import { Prisma, PrismaClient, SubscriptionStatus, BillingInterval } from "@prisma/client";
import prisma from "@/lib/prisma";
import { validatePromoCode, redeemPromoCode } from "@/lib/promo/service";
import { queueOutboxEvent } from "@/lib/events/durableWorker";

/**
 * Fail-Closed Webhook Secret Resolver:
 * Rejects startup or webhook processing if PAYMENT_WEBHOOK_SECRET is absent.
 */
function getWebhookSecret(): string {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error(
      "Configuration Error: PAYMENT_WEBHOOK_SECRET environment variable is missing. Webhook verification strictly fails closed."
    );
  }
  return secret.trim();
}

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

  // Statutory 18% SaaS GST (SAC 998314 - Information Technology Software Services)
  const taxableAmount = Math.max(0, basePrice - discountAmount);
  const taxAmount = Math.round(taxableAmount * 18) / 100;
  const netAmount = Math.round((taxableAmount + taxAmount) * 100) / 100;
  const now = new Date();

  // Find latest active subscription to link
  const currentSub = await dbClient.businessSubscription.findFirst({
    where: { businessId },
    orderBy: { createdAt: "desc" },
  });

  if (!currentSub) {
    throw new Error(`No existing business subscription found to attach payment.`);
  }

  let gatewayOrderId = `order_jb_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  // If live Razorpay API keys are configured, create real order on Razorpay
  const isProd = process.env.NODE_ENV === "production";
  const rzpKeyId = process.env.RAZORPAY_KEY_ID || process.env.PAYMENT_GATEWAY_KEY_ID;
  const rzpSecret = process.env.RAZORPAY_KEY_SECRET;

  if (isProd && (!rzpKeyId || !rzpSecret)) {
    throw new Error(
      "Production Error: Live Razorpay credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) must be configured."
    );
  }

  if (rzpKeyId && rzpSecret) {
    try {
      const auth = Buffer.from(`${rzpKeyId}:${rzpSecret}`).toString("base64");
      const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${auth}`,
        },
        body: JSON.stringify({
          amount: Math.round(netAmount * 100),
          currency: "INR",
          receipt: `rcpt_${Date.now()}`,
          notes: {
            businessId,
            planSlug,
            billingInterval,
            hsnSac: "998314",
            taxableAmount: String(taxableAmount),
            taxAmount: String(taxAmount),
            netAmount: String(netAmount),
          },
        }),
      });

      if (rzpRes.ok) {
        const rzpData = await rzpRes.json();
        if (rzpData?.id) {
          gatewayOrderId = rzpData.id;
        }
      } else if (isProd) {
        const errText = await rzpRes.text();
        throw new Error(`Razorpay Order API rejected request: ${errText}`);
      }
    } catch (e: any) {
      if (isProd) {
        throw new Error(`Razorpay Order Creation Failed in production: ${e?.message || e}`);
      }
      console.warn("[GatewayService] Live Razorpay order API call fell back to deterministic order ID in test:", e);
    }
  }

  const payment = await dbClient.subscriptionPayment.create({
    data: {
      subscriptionId: currentSub.id,
      amount: new Prisma.Decimal(basePrice),
      discountAmount: new Prisma.Decimal(discountAmount),
      taxAmount: new Prisma.Decimal(taxAmount),
      netPaid: new Prisma.Decimal(netAmount),
      currency: "INR",
      paymentMethod,
      gateway: "RAZORPAY_COMPLIANT",
      gatewayOrderId,
      status: "PENDING",
      promoCodeId: promoId || null,
      notes: JSON.stringify({
        targetPlanId: plan.id,
        targetPlanSlug: plan.slug,
        billingInterval,
        sacCode: "998314",
        gstRate: 0.18,
        taxableAmount,
        cgst: taxAmount / 2,
        sgst: taxAmount / 2,
        taxAmount,
        netAmount,
        userNotes: notes || `Order for ${plan.name} (${billingInterval})`,
      }),
    },
  });

  return {
    orderId: gatewayOrderId,
    paymentId: payment.id,
    basePrice,
    discountAmount,
    taxableAmount,
    taxAmount,
    amount: netAmount,
    currency: "INR",
    planName: plan.name,
    billingInterval,
    keyId: rzpKeyId || "rzp_test_U5rc4zjPtIoLQR",
    hsnSac: "998314",
    gstRate: 0.18,
  };
}

/**
 * Cryptographically verifies webhook signature using HMAC SHA-256 with constant-time equality.
 */
export function verifyGatewayWebhookSignature(
  rawBody: string,
  signature: string,
  customSecret?: string
): boolean {
  if (!rawBody || !signature) return false;

  const secret = customSecret || getWebhookSecret();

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
 * Cryptographically verifies frontend Razorpay checkout payment signature
 * using HMAC SHA-256 (order_id + "|" + razorpay_payment_id) with constant-time equality.
 */
export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret?: string;
}): boolean {
  const { orderId, paymentId, signature, secret } = params;
  if (!orderId || !paymentId || !signature) return false;

  const rzpSecret = secret || process.env.RAZORPAY_KEY_SECRET;
  if (!rzpSecret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Configuration Error: RAZORPAY_KEY_SECRET is required to verify payment signatures.");
    }
    return false;
  }

  try {
    const expected = crypto
      .createHmac("sha256", rzpSecret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expected);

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
  expectedAmountPaise?: number;
  expectedCurrency?: string;
  expectedBusinessId?: string;
}) {
  const {
    gatewayOrderId,
    gatewayPaymentId,
    gatewaySignature,
    verifiedByAdminId,
    expectedAmountPaise,
    expectedCurrency,
    expectedBusinessId,
  } = params;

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

      if (expectedBusinessId && payment.subscription.businessId !== expectedBusinessId) {
        throw new Error("Order ownership violation: payment order belongs to a different business.");
      }

      if (payment.status === "COMPLETED") {
        console.log(`[GatewayService] Order '${gatewayOrderId}' already completed (Idempotent).`);
        return { success: true, payment, idempotent: true };
      }

      // Fraud Prevention: Verify currency matches
      if (expectedCurrency && expectedCurrency.toUpperCase() !== payment.currency.toUpperCase()) {
        throw new Error(
          `Currency Security Violation: Gateway reports ${expectedCurrency}, but order requires ${payment.currency}.`
        );
      }

      // Fraud Prevention: Verify paid amount covers the order
      if (typeof expectedAmountPaise === "number") {
        const orderAmountPaise = Math.round(Number(payment.netPaid) * 100);
        if (expectedAmountPaise < orderAmountPaise) {
          throw new Error(
            `Underpayment Security Violation: Webhook reports ${expectedAmountPaise} paise, but order requires ${orderAmountPaise} paise. Activation strictly rejected.`
          );
        }
      }

      const businessId = payment.subscription.businessId;
      const now = new Date();

      // Redeem promo code if one was applied
      if (payment.promoCodeId) {
        await redeemPromoCode(payment.promoCodeId, tx);
      }

      // Generate immutable consecutive serial tax invoice according to Rule 46(b) CGST Rules
      // Format: JB-YYZZ-XXXX (where YYZZ is FY e.g. 2627, and XXXX is gapless 4-digit sequential count)
      const year = now.getFullYear();
      const month = now.getMonth(); // 0-indexed: April is 3
      const fyCode =
        month >= 3
          ? `${String(year).slice(-2)}${String(year + 1).slice(-2)}`
          : `${String(year - 1).slice(-2)}${String(year).slice(-2)}`;
      const prefix = `JB-${fyCode}-`;

      // Serialize sequential GST invoice number generation across concurrent webhook activations
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(998314)`;

      const existingInvoices = await tx.subscriptionPayment.findMany({
        where: { invoiceNumber: { startsWith: prefix } },
        select: { invoiceNumber: true },
      });

      let nextSeq = 1;
      for (const row of existingInvoices) {
        if (!row.invoiceNumber) continue;
        const parts = row.invoiceNumber.split("-");
        const parsed = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(parsed) && parsed >= nextSeq) {
          nextSeq = parsed + 1;
        }
      }
      const invoiceNumber = `${prefix}${String(nextSeq).padStart(4, "0")}`;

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
      let targetPlanId = previousSub.planId;
      let targetInterval = previousSub.billingInterval;

      if (payment.notes) {
        try {
          const parsed = JSON.parse(payment.notes);
          if (parsed.targetPlanId) targetPlanId = parsed.targetPlanId;
          if (parsed.billingInterval) targetInterval = parsed.billingInterval;
        } catch {}
      }

      const periodEnd = new Date(now);
      if (targetInterval === BillingInterval.YEARLY) {
        periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      } else if (targetInterval === BillingInterval.QUARTERLY) {
        periodEnd.setMonth(periodEnd.getMonth() + 3);
      } else {
        periodEnd.setMonth(periodEnd.getMonth() + 1);
      }

      const newSubscription = await tx.businessSubscription.create({
        data: {
          businessId,
          planId: targetPlanId,
          status: SubscriptionStatus.ACTIVE,
          billingInterval: targetInterval,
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

  const taxableAmount = Math.max(0, basePrice - discountAmount);
  const taxAmount = Math.round(taxableAmount * 18) / 100;
  const netAmount = Math.round((taxableAmount + taxAmount) * 100) / 100;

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
      taxAmount: new Prisma.Decimal(taxAmount),
      netPaid: new Prisma.Decimal(netAmount),
      currency: "INR",
      paymentMethod,
      gatewayOrderId: orderId,
      gatewayPaymentId: referenceNumber,
      status: "PENDING_VERIFICATION",
      promoCodeId: promoId || null,
      notes: JSON.stringify({
        targetPlanId: plan.id,
        targetPlanSlug: plan.slug,
        billingInterval,
        sacCode: "998314",
        gstRate: 0.18,
        taxableAmount,
        cgst: taxAmount / 2,
        sgst: taxAmount / 2,
        taxAmount,
        netAmount,
        userNotes: notes || `Manual payment submitted for approval (Ref: ${referenceNumber})`,
      }),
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
  const admin = await prisma.platformAdmin.findUnique({ where: { id: adminId } });
  if (!admin) {
    throw new Error("Admin authorization error: Only an authorized platform administrator can review and approve manual payments.");
  }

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
  const admin = await prisma.platformAdmin.findUnique({ where: { id: adminId } });
  if (!admin) {
    throw new Error("Admin authorization error: Only an authorized platform administrator can reject manual payments.");
  }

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

/**
 * Handles payment failure webhook events.
 */
export async function handlePaymentFailure(params: {
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  reason?: string;
}) {
  const { gatewayOrderId, gatewayPaymentId, reason } = params;

  const payment = await prisma.subscriptionPayment.findFirst({
    where: {
      OR: [
        gatewayOrderId ? { gatewayOrderId } : undefined,
        gatewayPaymentId ? { gatewayPaymentId } : undefined,
      ].filter(Boolean) as any,
    },
    include: { subscription: true },
  });

  if (!payment) return null;

  const updated = await prisma.subscriptionPayment.update({
    where: { id: payment.id },
    data: {
      status: "FAILED",
      rejectionReason: reason || "Payment failed or was declined by bank",
    },
  });

  await queueOutboxEvent({
    eventType: "SUBSCRIPTION_PAYMENT_FAILED",
    businessId: payment.subscription.businessId,
    aggregateType: "Payment",
    aggregateId: payment.id,
    idempotencyKey: `pay_fail_${payment.id}_${Date.now()}`,
    payload: {
      action: "GATEWAY_PAYMENT_FAILED",
      paymentId: payment.id,
      gatewayOrderId,
      gatewayPaymentId,
      reason,
    },
  });

  return updated;
}

/**
 * Handles refund processed webhook events.
 */
export async function handleRefundProcessed(params: {
  gatewayPaymentId?: string;
  gatewayRefundId?: string;
  refundAmountPaise?: number;
  reason?: string;
}) {
  const { gatewayPaymentId, gatewayRefundId, refundAmountPaise, reason } = params;

  const payment = await prisma.subscriptionPayment.findFirst({
    where: {
      OR: [
        gatewayPaymentId ? { gatewayPaymentId } : undefined,
      ].filter(Boolean) as any,
    },
    include: { subscription: true },
  });

  if (!payment) return null;

  const updated = await prisma.subscriptionPayment.update({
    where: { id: payment.id },
    data: {
      status: "REFUNDED",
      notes: payment.notes
        ? `${payment.notes} | Refund: ${gatewayRefundId || "processed"} (${reason || "No reason given"})`
        : `Refund: ${gatewayRefundId || "processed"}`,
    },
  });

  // Downgrade subscription to CANCELLED
  await prisma.businessSubscription.update({
    where: { id: payment.subscriptionId },
    data: {
      status: SubscriptionStatus.CANCELLED,
      cancelledAt: new Date(),
      notes: `Cancelled due to payment refund ${gatewayRefundId || ""}`.trim(),
    },
  });

  await queueOutboxEvent({
    eventType: "REFUND_PROCESSED",
    businessId: payment.subscription.businessId,
    aggregateType: "Subscription",
    aggregateId: payment.subscriptionId,
    idempotencyKey: `refund_${payment.id}_${Date.now()}`,
    payload: {
      action: "PAYMENT_REFUNDED",
      paymentId: payment.id,
      subscriptionId: payment.subscriptionId,
      gatewayRefundId,
      refundAmountPaise,
      reason,
    },
  });

  return updated;
}
