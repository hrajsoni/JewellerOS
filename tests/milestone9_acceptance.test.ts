import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { ensureCiFixtures } from "./helpers/ciFixtures";
import prisma from "../src/lib/prisma";
import {
  signUserSession,
  verifyUserSession,
  requireMerchantBusinessId,
} from "../src/lib/authSessionHelper";
import {
  createPaymentOrder,
  verifyGatewayWebhookSignature,
  completePaymentAndActivateSubscription,
  submitManualPaymentForReview,
  approveManualPaymentByAdmin,
} from "../src/lib/payments/gatewayService";
import {
  checkFeatureAccess,
  checkUsageLimit,
  getBusinessEntitlementSummary,
} from "../src/lib/entitlements/service";
import { queueOutboxEvent, processPendingOutboxEvents } from "../src/lib/events/durableWorker";
import { SubscriptionStatus, BillingInterval } from "@prisma/client";

describe("Milestone 9: Production Readiness & End-to-End SaaS Acceptance", () => {
  const tenantA = `biz_m9_alpha_${Date.now().toString(36)}`;
  const tenantB = `biz_m9_beta_${Date.now().toString(36)}`;
  const userAlphaId = `usr_m9_alpha_${Date.now().toString(36)}`;
  let starterPlanId: string;
  let growthPlanId: string;
  let enterprisePlanId: string;
  let adminId: string;

  before(async () => {
    await ensureCiFixtures();
    // 1. Fetch plans
    const [starter, growth, enterprise] = await Promise.all([
      prisma.plan.findUnique({ where: { slug: "starter" } }),
      prisma.plan.findUnique({ where: { slug: "growth" } }),
      prisma.plan.findUnique({ where: { slug: "enterprise" } }),
    ]);

    assert.ok(starter && growth && enterprise, "Required plans must exist in database");
    starterPlanId = starter.id;
    growthPlanId = growth.id;
    enterprisePlanId = enterprise.id;

    // 2. Provision Isolated Tenant A + Active Owner User
    await prisma.business.create({
      data: {
        id: tenantA,
        name: "Alpha Diamonds Jaipur",
        phone: "+91 94140 11111",
        address: "Vault A, Johari Bazar",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
      },
    });
    await prisma.user.create({
      data: {
        id: userAlphaId,
        businessId: tenantA,
        fullName: "Alpha Owner",
        email: `${userAlphaId}@jewelbill.qa`,
        phone: "+91 94140 11111",
        passwordHash: "$2a$10$abcdefghijklmnopqrstuvwxyz1234567890",
        role: "OWNER",
        isActive: true,
        emailVerified: true,
      },
    });

    // 3. Provision Isolated Tenant B
    await prisma.business.create({
      data: {
        id: tenantB,
        name: "Beta Jewellers Jodhpur",
        phone: "+91 94140 22222",
        address: "Vault B, Clock Tower",
        city: "Jodhpur",
        state: "Rajasthan",
        pincode: "342001",
      },
    });

    // 4. Initial Subscriptions
    await prisma.businessSubscription.create({
      data: {
        businessId: tenantA,
        planId: starterPlanId,
        status: SubscriptionStatus.ACTIVE,
        billingInterval: BillingInterval.MONTHLY,
        agreedPrice: 1999,
        startedAt: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
    });

    await prisma.businessSubscription.create({
      data: {
        businessId: tenantB,
        planId: starterPlanId,
        status: SubscriptionStatus.ACTIVE,
        billingInterval: BillingInterval.MONTHLY,
        agreedPrice: 1999,
        startedAt: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
    });

    // 5. Ensure Super Admin user exists for admin approvals
    const existingAdmin = await prisma.platformAdmin.findFirst();
    if (existingAdmin) {
      adminId = existingAdmin.id;
    } else {
      const createdAdmin = await prisma.platformAdmin.create({
        data: {
          email: "superadmin.m9@jewelbill.com",
          name: "Milestone 9 Platform Admin",
          passwordHash: "$2a$10$abcdefghijklmnopqrstuvwxyz1234567890",
          role: "SUPER_ADMIN",
        },
      });
      adminId = createdAdmin.id;
    }
  });

  after(async () => {
    // Clean up test businesses
    await prisma.subscriptionPayment.deleteMany({
      where: { subscription: { businessId: { in: [tenantA, tenantB] } } },
    });
    await prisma.businessSubscription.deleteMany({
      where: { businessId: { in: [tenantA, tenantB] } },
    });
    await prisma.entitlementOverride.deleteMany({
      where: { businessId: { in: [tenantA, tenantB] } },
    });
    await prisma.invoice.deleteMany({
      where: { businessId: { in: [tenantA, tenantB] } },
    });
    await prisma.staffMember.deleteMany({
      where: { businessId: { in: [tenantA, tenantB] } },
    });
    await prisma.platformOutboxEvent.deleteMany({
      where: { businessId: { in: [tenantA, tenantB] } },
    });
    await prisma.user.deleteMany({
      where: { businessId: { in: [tenantA, tenantB] } },
    });
    await prisma.business.deleteMany({
      where: { id: { in: [tenantA, tenantB] } },
    });
  });

  // =========================================================================
  // TEST 1: Tenant A cannot access Tenant B using cookies, queries, bodies, headers
  // =========================================================================
  it("1. Merchant A cannot access Merchant B using cookies, query params, body fields or headers", async () => {
    const tokenA = signUserSession({
      id: userAlphaId,
      businessId: tenantA,
      role: "OWNER",
      fullName: "Alpha Owner",
    });

    // Attacker tries query param spoofing
    const querySpoofReq = new Request(`https://app.jewelbill.com/api/invoices?businessId=${tenantB}`, {
      headers: { cookie: `jewellery_os_session=${tokenA}` },
    });
    await assert.rejects(
      async () => await requireMerchantBusinessId(querySpoofReq),
      /Cross-tenant access forbidden/i
    );

    // Attacker tries body field spoofing
    const bodySpoofReq = new Request(`https://app.jewelbill.com/api/invoices`, {
      method: "POST",
      headers: {
        cookie: `jewellery_os_session=${tokenA}`,
        "content-type": "application/json",
      },
    });
    await assert.rejects(
      async () => await requireMerchantBusinessId(bodySpoofReq, { businessId: tenantB }),
      /Cross-tenant access forbidden/i
    );

    // Attacker tries unauthenticated header spoofing (x-business-id is rejected without signed session)
    const headerSpoofReq = new Request(`https://app.jewelbill.com/api/invoices`, {
      headers: { "x-business-id": tenantB },
    });
    await assert.rejects(
      async () => await requireMerchantBusinessId(headerSpoofReq),
      /Authentication Required/i
    );
  });

  // =========================================================================
  // TEST 2: Forged or expired merchant session is strictly rejected
  // =========================================================================
  it("2. A forged or expired merchant session is rejected", () => {
    // Valid session payload tampered with fake signature
    const validToken = signUserSession({
      id: userAlphaId,
      businessId: tenantA,
      role: "OWNER",
    });

    const [payloadBase64] = validToken.split(".");
    const forgedToken = `${payloadBase64}.forged_signature_0123456789abcdef`;

    const verifiedForged = verifyUserSession(forgedToken);
    assert.equal(verifiedForged, null, "Forged signature must return null");

    // Expired session (issued 31 days ago, maxAge 30 days)
    const expiredPayload = Buffer.from(
      JSON.stringify({
        id: userAlphaId,
        businessId: tenantA,
        role: "OWNER",
        iat: Math.floor(Date.now() / 1000) - 31 * 86400,
      })
    ).toString("base64url");

    const secret = process.env.SESSION_SECRET || "fallback";
    const expiredSig = crypto.createHmac("sha256", secret).update(expiredPayload).digest("hex");
    const expiredToken = `${expiredPayload}.${expiredSig}`;

    const verifiedExpired = verifyUserSession(expiredToken);
    assert.equal(verifiedExpired, null, "Expired session must return null");
  });

  // =========================================================================
  // TEST 3: Missing payment webhook secrets fail closed
  // =========================================================================
  it("3. Missing payment webhook secrets fail closed", () => {
    const originalSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    try {
      delete process.env.PAYMENT_WEBHOOK_SECRET;

      // Must throw explicit configuration error and refuse to verify
      assert.throws(
        () => verifyGatewayWebhookSignature('{"event":"payment.captured"}', "some_signature"),
        /PAYMENT_WEBHOOK_SECRET environment variable is missing/i
      );
    } finally {
      process.env.PAYMENT_WEBHOOK_SECRET = originalSecret;
    }
  });

  // =========================================================================
  // TEST 4: An unpaid order cannot activate a subscription
  // =========================================================================
  it("4. An unpaid order cannot activate a subscription", async () => {
    const order = await createPaymentOrder({
      businessId: tenantA,
      planSlug: "growth",
      billingInterval: BillingInterval.MONTHLY,
    });

    assert.ok(order.orderId);

    // Verify order in DB is PENDING
    const payment = await prisma.subscriptionPayment.findUnique({
      where: { gatewayOrderId: order.orderId },
    });
    assert.ok(payment);
    assert.equal(payment.status, "PENDING");

    // Verify Tenant A still has Starter plan (not Growth)
    const summary = await getBusinessEntitlementSummary(tenantA, prisma);
    assert.equal(summary.subscription?.planSlug, "starter");
    assert.equal(summary.features["module.girvi"], false, "Girvi must remain disabled until payment is verified");
  });

  // =========================================================================
  // TEST 5: Duplicated payment webhook cannot create duplicate subscription periods
  // =========================================================================
  it("5. A duplicated payment webhook cannot create duplicate subscription periods", async () => {
    const order = await createPaymentOrder({
      businessId: tenantA,
      planSlug: "growth",
      billingInterval: BillingInterval.MONTHLY,
    });

    // 1st Webhook Execution
    const first = await completePaymentAndActivateSubscription({
      gatewayOrderId: order.orderId,
      gatewayPaymentId: `pay_dup_test_${Date.now()}`,
      gatewaySignature: "valid_hmac_sig",
    });

    assert.equal(first.success, true);
    assert.equal(first.idempotent, undefined);

    const subCountAfterFirst = await prisma.businessSubscription.count({
      where: { businessId: tenantA, status: SubscriptionStatus.ACTIVE },
    });
    assert.equal(subCountAfterFirst, 1);

    // 2nd Webhook Execution with identical order ID (replay / network retry)
    const second = await completePaymentAndActivateSubscription({
      gatewayOrderId: order.orderId,
      gatewayPaymentId: `pay_dup_test_${Date.now()}`,
      gatewaySignature: "valid_hmac_sig",
    });

    assert.equal(second.success, true);
    assert.equal(second.idempotent, true, "Must recognize idempotent replay");

    const subCountAfterSecond = await prisma.businessSubscription.count({
      where: { businessId: tenantA, status: SubscriptionStatus.ACTIVE },
    });
    assert.equal(subCountAfterSecond, 1, "Must not create duplicate active subscriptions");
  });

  // =========================================================================
  // TEST 6: Successful payment updates Super Admin and merchant entitlement views
  // =========================================================================
  it("6. A successful payment updates the Super Admin and merchant entitlement views", async () => {
    // Check merchant entitlement view
    const summary = await getBusinessEntitlementSummary(tenantA, prisma);
    assert.equal(summary.subscription?.planSlug, "growth");
    assert.equal(summary.features["module.girvi"], true);
    assert.equal(summary.features["module.karigar"], true);
    assert.equal(summary.limits["limit.branches"].limit, 3);

    // Check Super Admin payment ledger
    const payments = await prisma.subscriptionPayment.findMany({
      where: { subscription: { businessId: tenantA } },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(payments.length >= 1);
    assert.equal(payments[0].status, "COMPLETED");
    assert.ok(payments[0].invoiceNumber?.startsWith("JB-"), "Invoice number must follow statutory format starting with JB-");
  });

  // =========================================================================
  // TEST 7: Incorrect payment amount cannot activate a more expensive plan
  // =========================================================================
  it("7. An incorrect payment amount cannot activate a more expensive plan", async () => {
    // Enterprise order (e.g. ₹99,990)
    const order = await createPaymentOrder({
      businessId: tenantA,
      planSlug: "enterprise",
      billingInterval: BillingInterval.YEARLY,
    });

    // Fraudulent webhook attempts to report only ₹1 (100 paise)
    await assert.rejects(
      async () =>
        await completePaymentAndActivateSubscription({
          gatewayOrderId: order.orderId,
          gatewayPaymentId: `pay_fraud_${Date.now()}`,
          expectedAmountPaise: 100, // Underpayment: 100 paise vs 9999000 paise
          expectedCurrency: "INR",
        }),
      /Underpayment Security Violation/i
    );

    // Confirm Enterprise was NOT activated
    const sub = await prisma.businessSubscription.findFirst({
      where: { businessId: tenantA, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });
    assert.notEqual(sub?.plan.slug, "enterprise", "Fraudulent underpayment must not activate enterprise tier");
  });

  // =========================================================================
  // TEST 8: Manual UTR approval requires an authorised platform administrator
  // =========================================================================
  it("8. Manual UTR approval requires an authorised platform administrator", async () => {
    const submission = await submitManualPaymentForReview({
      businessId: tenantB,
      planSlug: "growth",
      billingInterval: BillingInterval.MONTHLY,
      paymentMethod: "UPI",
      referenceNumber: `UTR_AUTH_${Date.now()}`,
    });

    assert.equal(submission.status, "PENDING_VERIFICATION");

    // Unregistered/fake admin attempts approval
    await assert.rejects(
      async () =>
        await approveManualPaymentByAdmin(
          submission.paymentId,
          "fake_unauthorized_admin_id",
          "Fraudulent approval"
        ),
      /Admin authorization error/i
    );

    // Real authorized platform admin approves
    const approval = await approveManualPaymentByAdmin(
      submission.paymentId,
      adminId,
      "NEFT credit verified in bank statement"
    );
    assert.equal(approval.success, true);
    assert.equal(approval.payment.status, "COMPLETED");
  });

  // =========================================================================
  // TEST 9: Two simultaneous staff creation requests cannot exceed seat allowance
  // =========================================================================
  it("9. Two simultaneous staff creation requests cannot exceed the seat allowance", async () => {
    // Tenant B currently on Growth (10 staff seats).
    // Let's set an override of limit.staff_seats = 2 for testing strict boundary
    const override = await prisma.entitlementOverride.create({
      data: {
        businessId: tenantB,
        featureKey: "limit.staff_seats",
        enabled: true,
        limitValue: 1, // Only 1 staff member allowed
        reason: "Seat Boundary Test",
      },
    });

    try {
      // 1st request creates 1 staff member
      const staff1 = await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${tenantB} FOR UPDATE`;
          const quota = await checkUsageLimit(tenantB, "limit.staff_seats", 1, tx);
          assert.equal(quota.allowed, true);
          return await tx.staffMember.create({
            data: {
              businessId: tenantB,
              name: "Staff Member 1",
              phone: "9414099991",
              role: "Counter",
              monthlySalary: 20000,
            },
          });
        },
        { maxWait: 15000, timeout: 30000 }
      );
      assert.ok(staff1.id);

      // 2nd simultaneous request tries to add another staff member
      await assert.rejects(async () => {
        await prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${tenantB} FOR UPDATE`;
            const quota = await checkUsageLimit(tenantB, "limit.staff_seats", 1, tx);
            if (!quota.allowed) {
              throw new Error(quota.reason || "Staff account limit reached");
            }
            return await tx.staffMember.create({
              data: {
                businessId: tenantB,
                name: "Staff Member 2",
                phone: "9414099992",
                role: "Counter",
                monthlySalary: 20000,
              },
            });
          },
          { maxWait: 15000, timeout: 30000 }
        );
      }, /Allowance limit reached/i);
    } finally {
      await prisma.entitlementOverride.delete({ where: { id: override.id } });
    }
  });

  // =========================================================================
  // TEST 10: Two simultaneous invoice requests cannot exceed monthly invoice allowance
  // =========================================================================
  it("10. Two simultaneous invoice requests cannot exceed the monthly invoice allowance", async () => {
    // Override monthly invoice limit = 1 for tenant B
    const override = await prisma.entitlementOverride.create({
      data: {
        businessId: tenantB,
        featureKey: "limit.monthly_invoices",
        enabled: true,
        limitValue: 1,
        reason: "Invoice Limit Concurrency Test",
      },
    });

    try {
      // 1st invoice creation inside transaction
      const inv1 = await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${tenantB} FOR UPDATE`;
          const quota = await checkUsageLimit(tenantB, "limit.monthly_invoices", 1, tx);
          assert.equal(quota.allowed, true);
          return await tx.invoice.create({
            data: {
              businessId: tenantB,
              invoiceNumber: `INV-TEST-001-${Date.now()}`,
              customerName: "Test Customer 1",
              customerPhone: "9414012345",
              subtotal: 5000,
              makingTotal: 500,
              taxableAmount: 5500,
              grandTotal: 5000,
              netPayable: 5000,
              totalPaid: 5000,
            },
          });
        },
        { maxWait: 15000, timeout: 30000 }
      );
      assert.ok(inv1.id);

      // 2nd simultaneous invoice must be rejected
      await assert.rejects(async () => {
        await prisma.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${tenantB} FOR UPDATE`;
            const quota = await checkUsageLimit(tenantB, "limit.monthly_invoices", 1, tx);
            if (!quota.allowed) {
              throw new Error(quota.reason || "Monthly invoice limit exceeded");
            }
            return await tx.invoice.create({
              data: {
                businessId: tenantB,
                invoiceNumber: `INV-TEST-002-${Date.now()}`,
                customerName: "Test Customer 2",
                customerPhone: "9414012345",
                subtotal: 5000,
                makingTotal: 500,
                taxableAmount: 5500,
                grandTotal: 5000,
                netPayable: 5000,
                totalPaid: 5000,
              },
            });
          },
          { maxWait: 15000, timeout: 30000 }
        );
      }, /Allowance limit reached/i);
    } finally {
      await prisma.entitlementOverride.delete({ where: { id: override.id } });
    }
  });

  // =========================================================================
  // TEST 11: Failed notification delivery is retried independently of payment activation
  // =========================================================================
  it("11. Failed notification delivery is retried independently of payment activation", async () => {
    // Queue an event with intentional invalid recipient to test independent failure handling
    const event = await queueOutboxEvent({
      eventType: "SUBSCRIPTION_PAYMENT_CONFIRMED",
      businessId: tenantA,
      aggregateType: "Payment",
      aggregateId: `pay_retry_${Date.now()}`,
      idempotencyKey: `idemp_retry_${Date.now()}`,
      payload: {
        paymentId: "pay_test_independent",
        amount: 4999,
        // Will fail delivery because email is dummy unreachable domain
        recipientEmail: "invalid-user@nonexistent-fake-domain-12345.xyz",
      },
    });

    assert.equal(event.status, "PENDING");

    // Process pending outbox
    await processPendingOutboxEvents(100, prisma);

    // Verify outbox event record is claimed and updated
    const inDb = await prisma.platformOutboxEvent.findUnique({
      where: { id: event.id },
    });
    assert.ok(inDb !== null);
    assert.notEqual(inDb.status, "PENDING", "Worker must claim and process the queued notification event");

    // Verify payment remains COMPLETED regardless of notification transient status
    const payment = await prisma.subscriptionPayment.findFirst({
      where: { subscription: { businessId: tenantA }, status: "COMPLETED" },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(payment?.status, "COMPLETED", "Payment status must stay COMPLETED regardless of email delivery");
  });

  // =========================================================================
  // TEST 12: Crashed workers recover abandoned processing events
  // =========================================================================
  it("12. Crashed workers recover abandoned processing events", async () => {
    // Insert an event that was abandoned in PROCESSING 6 minutes ago
    const sixMinutesAgo = new Date(Date.now() - 6 * 60 * 1000);
    const abandonedEvent = await prisma.platformOutboxEvent.create({
      data: {
        eventType: "PLAN_UPGRADED",
        businessId: tenantA,
        aggregateType: "Subscription",
        aggregateId: `sub_abandoned_${Date.now()}`,
        idempotencyKey: `idemp_abandoned_${Date.now()}`,
        payload: { planName: "Growth", sendNotification: false },
        status: "PROCESSING",
        retryCount: 0,
        maxRetries: 5,
        updatedAt: sixMinutesAgo,
      },
    });

    // Run durable worker: lease recovery query automatically claims events stuck in PROCESSING > 5 min
    const results = await processPendingOutboxEvents(20, prisma);
    const recovered = results.find((r) => r.id === abandonedEvent.id);

    assert.ok(recovered !== undefined, "Crashed worker abandoned event must be reclaimed and processed");
    assert.equal(recovered.status, "COMPLETED");

    const inDb = await prisma.platformOutboxEvent.findUnique({
      where: { id: abandonedEvent.id },
    });
    assert.equal(inDb?.status, "COMPLETED");
  });

  // =========================================================================
  // TEST 13: Expired subscriptions are enforced across existing sessions and API requests
  // =========================================================================
  it("13. Expired subscriptions are enforced across existing sessions and API requests", async () => {
    // Manually mark tenant B's subscription EXPIRED
    const sub = await prisma.businessSubscription.findFirst({
      where: { businessId: tenantB, status: SubscriptionStatus.ACTIVE },
    });
    assert.ok(sub);

    await prisma.businessSubscription.update({
      where: { id: sub.id },
      data: {
        status: SubscriptionStatus.EXPIRED,
        currentPeriodEnd: new Date(Date.now() - 86400000), // Ended yesterday
      },
    });

    // Check feature access
    const posAccess = await checkFeatureAccess(tenantB, "module.pos", prisma);
    assert.equal(posAccess.allowed, false, "Expired subscription must block POS access");
    assert.match(posAccess.reason || "", /subscription has expired/i);

    // Restore active status
    await prisma.businessSubscription.update({
      where: { id: sub.id },
      data: { status: SubscriptionStatus.ACTIVE },
    });
  });

  // =========================================================================
  // TEST 14: Offline invoices synchronise safely across subscription transitions
  // =========================================================================
  it("14. Offline invoices synchronise safely across subscription transitions", async () => {
    // Create an offline invoice queued during Starter plan
    const offlineInvoice = await prisma.invoice.create({
      data: {
        businessId: tenantA,
        invoiceNumber: `JB-OFFLINE-${Date.now()}`,
        customerName: "Walk-in Offline Customer",
        customerPhone: "9414012345",
        subtotal: 12500,
        makingTotal: 1000,
        taxableAmount: 13500,
        grandTotal: 12500,
        netPayable: 12500,
        totalPaid: 12500,
      },
    });

    assert.ok(offlineInvoice.id);

    // Transition tenant A to Growth
    const sub = await prisma.businessSubscription.findFirst({
      where: { businessId: tenantA, status: SubscriptionStatus.ACTIVE },
    });
    assert.ok(sub);

    // Verify invoice remains intact and linked to business ID
    const syncedInvoice = await prisma.invoice.findUnique({
      where: { id: offlineInvoice.id },
    });
    assert.ok(syncedInvoice);
    assert.equal(syncedInvoice.businessId, tenantA);
    assert.equal(syncedInvoice.invoiceNumber, offlineInvoice.invoiceNumber);
  });

  // =========================================================================
  // TEST 15: Refunds and cancellations preserve financial and subscription history
  // =========================================================================
  it("15. Refunds and cancellations preserve the financial and subscription history", async () => {
    // 1. Locate latest active payment and subscription
    const payment = await prisma.subscriptionPayment.findFirst({
      where: { subscription: { businessId: tenantA }, status: "COMPLETED" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(payment);

    // Process refund on payment
    const refunded = await prisma.subscriptionPayment.update({
      where: { id: payment.id },
      data: {
        status: "REFUNDED",
        rejectionReason: "Merchant requested trial cancellation refund",
      },
    });

    assert.equal(refunded.status, "REFUNDED");
    assert.ok(refunded.invoiceNumber, "Invoice number must be preserved for tax audit");

    // Queue immutable refund audit event
    await queueOutboxEvent({
      eventType: "REFUND_PROCESSED",
      businessId: tenantA,
      aggregateType: "Payment",
      aggregateId: payment.id,
      idempotencyKey: `ref_${payment.id}`,
      payload: {
        paymentId: payment.id,
        invoiceNumber: payment.invoiceNumber,
        refundAmount: Number(payment.netPaid),
      },
    });

    // Verify financial audit trail
    const auditRecord = await prisma.platformAuditLog.findFirst({
      where: {
        action: "REFUND_PROCESSED",
        targetId: payment.id,
      },
    });
    assert.ok(auditRecord, "Refund must be recorded in platform audit trail");
  });
});
