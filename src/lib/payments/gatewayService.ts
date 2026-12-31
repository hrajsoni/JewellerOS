import crypto from "node:crypto";
import { Prisma, PrismaClient, SubscriptionStatus, BillingInterval } from "@prisma/client";
import prisma from "@/lib/prisma";
import { validatePromoCode, redeemPromoCode } from "@/lib/promo/service";
import { queueOutboxEvent } from "@/lib/events/durableWorker";
import {
  snapshotPlanVersionForTx,
  supersedeOtherActiveSubscriptionsInTx,
} from "@/lib/entitlements/service";
import { getActivePaymentProcessor } from "./paymentProcessor";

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

export function computeSaasGstTotals(basePrice: number, discountAmount = 0) {
  const safeBase = Math.max(0, Number(basePrice) || 0);
  const safeDiscount = Math.min(safeBase, Math.max(0, Number(discountAmount) || 0));
  const taxableAmount = Math.round((safeBase - safeDiscount) * 100) / 100;
  const taxAmount = Math.round(taxableAmount * 18) / 100;
  const netAmount = Math.round((taxableAmount + taxAmount) * 100) / 100;
  return { basePrice: safeBase, discountAmount: safeDiscount, taxableAmount, taxAmount, netAmount };
}

/**
 * Generates an immutable Rule 46(b) CGST sequential SaaS invoice number (JB-YYZZ-XXXX)
 * serialized inside the calling PostgreSQL transaction via pg_advisory_xact_lock(998314).
 */
export async function generateNextSaasInvoiceNumberInTx(
  tx: Prisma.TransactionClient | PrismaClient,
  now: Date = new Date()
): Promise<string> {
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed: April is 3
  const fyCode =
    month >= 3
      ? `${String(year).slice(-2)}${String(year + 1).slice(-2)}`
      : `${String(year - 1).slice(-2)}${String(year).slice(-2)}`;
  const prefix = `JB-${fyCode}-`;

  if (typeof (tx as any).$executeRaw === "function") {
    try {
      await (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(998314)`;
    } catch {}
  }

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
  return `${prefix}${String(nextSeq).padStart(4, "0")}`;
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
  const { taxableAmount, taxAmount, netAmount } = computeSaasGstTotals(basePrice, discountAmount);
  const now = new Date();

  // Find latest active subscription to link
  const currentSub = await dbClient.businessSubscription.findFirst({
    where: { businessId },
    orderBy: { createdAt: "desc" },
  });

  if (!currentSub) {
    throw new Error(`No existing business subscription found to attach payment.`);
  }

  const processor = getActivePaymentProcessor();
  const orderCreated = await processor.createOrder({
    amountInr: netAmount,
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
  });
  const gatewayOrderId = orderCreated.gatewayOrderId;
  const rzpKeyId = orderCreated.keyId;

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
  return getActivePaymentProcessor().verifyWebhookSignature(rawBody, signature, customSecret);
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
  return getActivePaymentProcessor().verifyCheckoutSignature(
    params.orderId,
    params.paymentId,
    params.signature,
    params.secret
  );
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
      if (typeof (tx as any).$executeRaw === "function") {
        try {
          await (tx as any).$executeRaw`SELECT id FROM "businesses" WHERE id = ${businessId} FOR UPDATE`;
        } catch {}
      }
      const now = new Date();

      // Redeem promo code if one was applied
      if (payment.promoCodeId) {
        await redeemPromoCode(payment.promoCodeId, tx);
      }

      // Generate immutable consecutive serial tax invoice according to Rule 46(b) CGST Rules
      const invoiceNumber = await generateNextSaasInvoiceNumberInTx(tx, now);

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

      // 2. Preserve Subscription History: Supersede ALL active/trialing/grace/past_due rows for this business
      const previousSub = payment.subscription;
      const supersedeReason = `Superseded by payment ${updatedPayment.invoiceNumber} on ${now.toISOString()}`;
      await supersedeOtherActiveSubscriptionsInTx(tx, businessId, null, supersedeReason, now);
      if (previousSub.status !== SubscriptionStatus.CANCELLED) {
        await tx.businessSubscription.update({
          where: { id: previousSub.id },
          data: {
            status: SubscriptionStatus.SUPERSEDED,
            cancelledAt: now,
            notes: supersedeReason,
          },
        });
      }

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

      const snap = await snapshotPlanVersionForTx(tx, targetPlanId);
      const newSubscription = await tx.businessSubscription.create({
        data: {
          businessId,
          planId: targetPlanId,
          planVersionId: snap.planVersionId,
          entitlementsSnapshot: snap.entitlementsSnapshot as any,
          status: SubscriptionStatus.ACTIVE,
          billingInterval: targetInterval,
          agreedPrice: updatedPayment.netPaid,
          startedAt: now,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          notes: `Activated via verified payment ${updatedPayment.invoiceNumber}`,
        } as any,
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
    idempotencyKey: `pay_fail_${payment.id}`,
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
 * Handles refund processed webhook events and admin-initiated refunds.
 * Preserves active service on partial refunds; only cancels subscription when full net amount is refunded.
 */
export async function handleRefundProcessed(params: {
  gatewayPaymentId?: string;
  paymentId?: string;
  gatewayRefundId?: string;
  refundAmountPaise?: number;
  issuedByAdminId?: string;
  reason?: string;
}) {
  const { gatewayPaymentId, paymentId, gatewayRefundId, refundAmountPaise, issuedByAdminId, reason } = params;

  const payment = await prisma.subscriptionPayment.findFirst({
    where: {
      OR: [
        paymentId ? { id: paymentId } : undefined,
        gatewayPaymentId ? { gatewayPaymentId } : undefined,
      ].filter(Boolean) as any,
    },
    include: { subscription: true },
  });

  if (!payment) return null;

  const totalPaidPaise = Math.round(Number(payment.netPaid) * 100);
  const refundedPaise = typeof refundAmountPaise === "number" && refundAmountPaise > 0
    ? refundAmountPaise
    : totalPaidPaise;
  const isFullRefund = refundedPaise >= totalPaidPaise;
  const refundInr = Math.round(refundedPaise) / 100;

  const updated = await prisma.$transaction(async (tx) => {
    try {
      await (tx as any).subscriptionRefund.create({
        data: {
          paymentId: payment.id,
          subscriptionId: payment.subscriptionId,
          amount: new Prisma.Decimal(refundInr),
          reason: reason || "Payment refund processed",
          gatewayRefundId: gatewayRefundId || null,
          status: "PROCESSED",
          issuedByAdminId: issuedByAdminId || null,
        },
      });
    } catch {}

    const p = await tx.subscriptionPayment.update({
      where: { id: payment.id },
      data: {
        status: isFullRefund ? "REFUNDED" : "PARTIALLY_REFUNDED",
        notes: payment.notes
          ? `${payment.notes} | Refund ₹${refundInr}: ${gatewayRefundId || "processed"} (${reason || "No reason"})`
          : `Refund ₹${refundInr}: ${gatewayRefundId || "processed"}`,
      },
    });

    if (isFullRefund) {
      await tx.businessSubscription.update({
        where: { id: payment.subscriptionId },
        data: {
          status: SubscriptionStatus.CANCELLED,
          cancelledAt: new Date(),
          notes: `Cancelled due to full payment refund ${gatewayRefundId || ""}`.trim(),
        },
      });
    }
    return p;
  });

  await queueOutboxEvent({
    eventType: "REFUND_PROCESSED",
    businessId: payment.subscription.businessId,
    aggregateType: "Subscription",
    aggregateId: payment.subscriptionId,
    idempotencyKey: `refund_${payment.id}_${gatewayRefundId || (isFullRefund ? "full" : "partial")}`,
    payload: {
      action: isFullRefund ? "PAYMENT_REFUNDED" : "PAYMENT_PARTIALLY_REFUNDED",
      paymentId: payment.id,
      subscriptionId: payment.subscriptionId,
      gatewayRefundId,
      refundAmountInr: refundInr,
      isFullRefund,
      issuedByAdminId,
      reason,
    },
  });

  return updated;
}

/**
 * Canonical gateway state synchronization (Open SaaS reconciliation pattern):
 * queries the active payment processor directly when webhooks lag or drop.
 */
export async function reconcilePendingOrderFromGateway(params: {
  businessId?: string;
  paymentId?: string;
  gatewayOrderId?: string;
}) {
  const { businessId, paymentId, gatewayOrderId } = params;
  const payment = await prisma.subscriptionPayment.findFirst({
    where: {
      ...(paymentId ? { id: paymentId } : {}),
      ...(gatewayOrderId ? { gatewayOrderId } : {}),
      ...(businessId ? { subscription: { businessId } } : {}),
    },
    include: { subscription: true },
  });

  if (!payment) {
    throw new Error("Subscription payment record not found for this showroom.");
  }
  if (payment.status === "COMPLETED") {
    return { status: "COMPLETED", idempotent: true, payment };
  }
  if (!payment.gatewayOrderId) {
    return { status: payment.status, message: "Manual payment awaiting Super Admin confirmation.", payment };
  }

  const processor = getActivePaymentProcessor();
  const snapshot = await processor.fetchOrderPayments(payment.gatewayOrderId);
  if (!snapshot) {
    return {
      status: payment.status,
      message: "Live Razorpay gateway keys are not configured for pull reconciliation.",
      payment,
    };
  }

  if (snapshot.status === "CAPTURED" && snapshot.gatewayPaymentId) {
    const activated = await completePaymentAndActivateSubscription({
      gatewayOrderId: payment.gatewayOrderId,
      gatewayPaymentId: snapshot.gatewayPaymentId,
      expectedAmountPaise: snapshot.amountPaise,
      expectedCurrency: snapshot.currency,
      expectedBusinessId: payment.subscription.businessId,
    });
    return { status: "COMPLETED", reconciled: true, ...activated };
  }

  if (snapshot.status === "FAILED") {
    const failed = await handlePaymentFailure({
      gatewayOrderId: payment.gatewayOrderId,
      gatewayPaymentId: snapshot.gatewayPaymentId,
      reason: snapshot.failureReason,
    });
    return { status: "FAILED", reconciled: true, payment: failed };
  }

  return { status: "PENDING", message: "Gateway still reports payment pending.", payment };
}
