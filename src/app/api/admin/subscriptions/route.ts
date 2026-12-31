import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/adminAuth";
import prisma from "@/lib/prisma";
import { Prisma, SubscriptionStatus } from "@prisma/client";
import { executeAndPropagateEvent } from "@/lib/events/propagationEngine";
import {
  snapshotPlanVersionForTx,
  supersedeOtherActiveSubscriptionsInTx,
} from "@/lib/entitlements/service";
import {
  computeSaasGstTotals,
  generateNextSaasInvoiceNumberInTx,
  handleRefundProcessed,
  reconcilePendingOrderFromGateway,
} from "@/lib/payments/gatewayService";

export async function GET(request: Request) {
  const auth = await requireAdminSession(request);
  if ("error" in auth) return auth.error;

  try {
    const subscriptions = await prisma.businessSubscription.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        business: { select: { id: true, name: true, phone: true, city: true } },
        plan: true,
        payments: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });

    return NextResponse.json({ subscriptions });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch subscriptions.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminSession(request, ["SUPER_ADMIN", "BILLING_OPS"]);
  if ("error" in auth) return auth.error;

  try {
    const body = await request.json();
    const {
      subscriptionId,
      amount,
      taxMode = "EXCLUSIVE",
      paymentMethod = "OFFLINE_TRANSFER",
      referenceNumber,
      extendMonths = 1,
      notes,
    } = body;

    if (!subscriptionId || amount === undefined || Number(amount) <= 0) {
      return NextResponse.json(
        { error: "subscriptionId and positive amount are required." },
        { status: 400 }
      );
    }

    const sub = await prisma.businessSubscription.findUnique({
      where: { id: subscriptionId },
      include: { plan: true },
    });

    if (!sub) {
      return NextResponse.json({ error: "Subscription not found." }, { status: 404 });
    }

    const now = new Date();
    const currentEnd = sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
    const newEnd = new Date(currentEnd);
    newEnd.setMonth(newEnd.getMonth() + Math.max(1, Number(extendMonths) || 1));

    const enteredAmount = Math.round(Number(amount) * 100) / 100;
    const { taxableAmount, taxAmount, netAmount } =
      String(taxMode).toUpperCase() === "INCLUSIVE"
        ? (() => {
            const taxable = Math.round((enteredAmount / 1.18) * 100) / 100;
            const tax = Math.round((enteredAmount - taxable) * 100) / 100;
            return { taxableAmount: taxable, taxAmount: tax, netAmount: enteredAmount };
          })()
        : computeSaasGstTotals(enteredAmount, 0);

    const { payment, invoiceNumber } = await prisma.$transaction(async (tx) => {
      const invNum = await generateNextSaasInvoiceNumberInTx(tx, now);
      const p = await tx.subscriptionPayment.create({
        data: {
          subscriptionId: sub.id,
          invoiceNumber: invNum,
          amount: new Prisma.Decimal(taxableAmount),
          taxAmount: new Prisma.Decimal(taxAmount),
          netPaid: new Prisma.Decimal(netAmount),
          paymentMethod,
          gatewayPaymentId: referenceNumber || `MANUAL_${Date.now()}`,
          status: "COMPLETED",
          verifiedByAdminId: auth.session.id,
          paidAt: now,
          notes: notes || `Manual payment recorded by ${auth.session.name}`,
        },
      });

      const needsSnap = !(sub as any).planVersionId || !(sub as any).entitlementsSnapshot;
      const snap = needsSnap ? await snapshotPlanVersionForTx(tx, sub.planId) : null;

      await supersedeOtherActiveSubscriptionsInTx(
        tx,
        sub.businessId,
        sub.id,
        `Superseded by admin manual payment ${invNum} on ${now.toISOString()}`,
        now
      );

      await tx.businessSubscription.update({
        where: { id: sub.id },
        data: {
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: now,
          currentPeriodEnd: newEnd,
          graceEndsAt: null,
          ...(snap
            ? {
                planVersionId: snap.planVersionId,
                entitlementsSnapshot: snap.entitlementsSnapshot as any,
              }
            : {}),
        } as any,
      });

      return { payment: p, invoiceNumber: invNum };
    });

    await executeAndPropagateEvent({
      eventType: "SUBSCRIPTION_PAYMENT_CONFIRMED",
      businessId: sub.businessId,
      aggregateType: "Payment",
      aggregateId: payment.id,
      idempotencyKey: `manual_pay_${payment.id}`,
      payload: {
        adminId: auth.session.id,
        subscriptionId: sub.id,
        invoiceNumber,
        amount: netAmount,
        taxAmount,
        planName: sub.plan.name,
        newPeriodEnd: newEnd.toISOString(),
      },
    });

    return NextResponse.json({ success: true, payment, newPeriodEnd: newEnd });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to record manual payment.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminSession(request, ["SUPER_ADMIN", "BILLING_OPS"]);
  if ("error" in auth) return auth.error;

  try {
    const body = await request.json();
    const { action, paymentId, gatewayOrderId, refundAmountInr, reason } = body;

    if (action === "RECONCILE_PAYMENT") {
      if (!paymentId && !gatewayOrderId) {
        return NextResponse.json({ error: "paymentId or gatewayOrderId is required." }, { status: 400 });
      }
      const res = await reconcilePendingOrderFromGateway({
        paymentId: paymentId ? String(paymentId) : undefined,
        gatewayOrderId: gatewayOrderId ? String(gatewayOrderId) : undefined,
      });
      return NextResponse.json({ success: true, ...res });
    }

    if (action !== "ISSUE_REFUND" || !paymentId) {
      return NextResponse.json({ error: "action='ISSUE_REFUND' or 'RECONCILE_PAYMENT' and paymentId required." }, { status: 400 });
    }

    const refundPaise = refundAmountInr !== undefined ? Math.round(Number(refundAmountInr) * 100) : undefined;
    const updated = await handleRefundProcessed({
      paymentId: String(paymentId),
      gatewayRefundId: `ADM_REF_${Date.now()}`,
      refundAmountPaise: refundPaise,
      issuedByAdminId: auth.session.id,
      reason: reason ? String(reason) : `Admin refund by ${auth.session.name}`,
    });

    if (!updated) {
      return NextResponse.json({ error: "Payment record not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, payment: updated });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to issue refund." }, { status: 400 });
  }
}
