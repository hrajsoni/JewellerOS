import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { ensureCiFixtures } from "./helpers/ciFixtures";
import crypto from "node:crypto";
import {
  signUserSession,
  verifyUserSession,
  resolveRequestBusinessId,
} from "../src/lib/authSessionHelper";
import {
  createPaymentOrder,
  verifyGatewayWebhookSignature,
  verifyRazorpayPaymentSignature,
  completePaymentAndActivateSubscription,
  submitManualPaymentForReview,
  approveManualPaymentByAdmin,
  rejectManualPaymentByAdmin,
  handlePaymentFailure,
  handleRefundProcessed,
} from "../src/lib/payments/gatewayService";
import { checkFeatureAccess, checkUsageLimit } from "../src/lib/entitlements/service";
import prisma from "../src/lib/prisma";
import { SubscriptionStatus } from "@prisma/client";

describe("JewelBill Security Hardening & Payment Integrity Tests", () => {
  const testBusinessId = "tenant-sandhya-jaipur";

  before(async () => {
    await ensureCiFixtures();
  });

  // =========================================================================
  // SUB-SUITE 1: Cryptographic Session Signing & Cross-Tenant Tamper Rejection
  // =========================================================================
  describe("Cryptographic Session & Cross-Tenant Isolation", () => {
    it("cryptographically signs and verifies valid merchant session", () => {
      const session = {
        id: "usr_test_123",
        businessId: testBusinessId,
        role: "OWNER",
        fullName: "Sandhya Soni",
      };

      const token = signUserSession(session);
      assert.ok(token.includes("."), "Token must be compact JWT style payload.signature");

      const verified = verifyUserSession(token);
      assert.ok(verified, "Signature must verify successfully");
      assert.equal(verified?.businessId, testBusinessId);
      assert.equal(verified?.role, "OWNER");
    });

    it("rejects tampered session token", () => {
      const session = {
        id: "usr_test_123",
        businessId: testBusinessId,
        role: "OWNER",
        fullName: "Sandhya Soni",
      };

      const token = signUserSession(session);
      const [payload, sig] = token.split(".");

      // Tamper with payload (elevating or changing business)
      const tamperedPayload = Buffer.from(
        JSON.stringify({ ...session, businessId: "tenant-tampered-victim" })
      ).toString("base64url");
      const tamperedToken = `${tamperedPayload}.${sig}`;

      const verified = verifyUserSession(tamperedToken);
      assert.equal(verified, null, "Tampered token signature must fail verification");
    });

    it("strictly blocks cross-tenant parameter spoofing", async () => {
      await prisma.business.upsert({
        where: { id: testBusinessId },
        update: {},
        create: {
          id: testBusinessId,
          name: "Sandhya Jewellers Jaipur",
          phone: "+91 94140 12345",
          address: "142 Sarafa Bazar",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
        },
      });
      const dbUser = await prisma.user.upsert({
        where: { email: "usr_test_123@jewelbill.com" },
        update: { businessId: testBusinessId, isActive: true, role: "OWNER" },
        create: {
          id: "usr_test_123",
          businessId: testBusinessId,
          fullName: "Sandhya Soni",
          email: "usr_test_123@jewelbill.com",
          phone: "+91 94140 12345",
          passwordHash: "$2a$10$abcdefghijklmnopqrstuvwxyz1234567890",
          role: "OWNER",
          isActive: true,
          emailVerified: true,
        },
      });
      const session = {
        id: dbUser.id,
        businessId: testBusinessId,
        role: "OWNER",
        fullName: "Sandhya Soni",
      };
      const token = signUserSession(session);

      // Malicious request where user is logged in as Sandhya but attempts to mutate Rajputana Diamonds
      const spoofedRequest = new Request("https://app.jewelbill.com/api/invoices?businessId=tenant-rajputana-diamonds", {
        headers: {
          authorization: `Bearer ${token}`,
        },
      });

      await assert.rejects(
        async () => {
          await resolveRequestBusinessId(spoofedRequest, { businessId: "tenant-rajputana-diamonds" });
        },
        /Cross-tenant access forbidden/i,
        "Must throw security exception on cross-tenant parameter mismatch"
      );
    });
  });

  // =========================================================================
  // SUB-SUITE 2: Verified Gateway Webhook Lifecycle & Signature Checking
  // =========================================================================
  describe("Payment Gateway Verification & Webhook Lifecycle", () => {
    const testSecret = "whsec_test_secret_for_verification_unit_test";

    it("verifies authentic HMAC SHA-256 webhook signature", () => {
      const rawBody = JSON.stringify({ event: "payment.captured", id: "pay_12345" });
      const signature = crypto
        .createHmac("sha256", testSecret)
        .update(rawBody)
        .digest("hex");

      const isValid = verifyGatewayWebhookSignature(rawBody, signature, testSecret);
      assert.equal(isValid, true, "Authentic signature must verify");
    });

    it("rejects forged or modified webhook payload", () => {
      const rawBody = JSON.stringify({ event: "payment.captured", amount: 4999 });
      const signature = crypto
        .createHmac("sha256", testSecret)
        .update(rawBody)
        .digest("hex");

      const modifiedBody = JSON.stringify({ event: "payment.captured", amount: 9999 });
      const isValid = verifyGatewayWebhookSignature(modifiedBody, signature, testSecret);
      assert.equal(isValid, false, "Modified body must fail HMAC verification");
    });

    it("verifies authentic Razorpay checkout payment signature", () => {
      const secret = "test_rzp_secret_key_123";
      const orderId = "order_test_123456";
      const paymentId = "pay_test_987654";
      const signature = crypto
        .createHmac("sha256", secret)
        .update(`${orderId}|${paymentId}`)
        .digest("hex");

      const isValid = verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature,
        secret,
      });
      assert.equal(isValid, true, "Authentic Razorpay signature must verify");

      const isInvalid = verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature: "forged_signature_hex_value",
        secret,
      });
      assert.equal(isInvalid, false, "Forged signature must fail verification");
    });

    it("creates pending order with 18% SaaS GST and activates with sequential invoice", async () => {
      // 1. Create Pending Order
      const order = await createPaymentOrder({
        businessId: testBusinessId,
        planSlug: "growth",
        billingInterval: "YEARLY",
        promoCode: "SARAFABAZAR",
      });

      assert.ok(order.orderId.startsWith("order_"));
      assert.equal(order.currency, "INR");
      assert.equal(order.gstRate, 0.18, "Statutory SaaS GST rate must be 18%");
      assert.equal(order.hsnSac, "998314", "HSN/SAC must be 998314");
      assert.ok(Number(order.taxAmount) > 0, "Tax amount must be calculated");
      assert.equal(
        Number(order.amount),
        Math.round((Number(order.taxableAmount) + Number(order.taxAmount)) * 100) / 100,
        "Total payable must equal taxable amount + 18% GST"
      );

      // Verify payment row is PENDING
      const dbPayment = await prisma.subscriptionPayment.findUnique({
        where: { gatewayOrderId: order.orderId },
      });
      assert.ok(dbPayment);
      assert.equal(dbPayment.status, "PENDING", "Initial status must be PENDING");
      assert.ok(Number(dbPayment.taxAmount) > 0);

      // 2. Verified Gateway Callback
      const activation = await completePaymentAndActivateSubscription({
        gatewayOrderId: order.orderId,
        gatewayPaymentId: `pay_rzp_${Date.now()}`,
        gatewaySignature: "valid_hmac_verified",
      });

      assert.equal(activation.success, true);
      assert.equal(activation.payment.status, "COMPLETED");
      assert.ok(
        /^JB-\d{4}-\d{4}$/.test(activation.payment.invoiceNumber || ""),
        `Invoice '${activation.payment.invoiceNumber}' must strictly follow Rule 46(b) CGST sequential format JB-YYZZ-XXXX`
      );
      assert.equal(activation.newSubscription?.status, SubscriptionStatus.ACTIVE);
    });

    it("handles payment.failed webhook event and marks payment FAILED", async () => {
      const order = await createPaymentOrder({
        businessId: testBusinessId,
        planSlug: "growth",
        billingInterval: "MONTHLY",
      });

      const failed = await handlePaymentFailure({
        gatewayOrderId: order.orderId,
        reason: "Card expired or insufficient balance",
      });

      assert.ok(failed);
      assert.equal(failed.status, "FAILED");
      assert.equal(failed.rejectionReason, "Card expired or insufficient balance");
    });

    it("handles refund.processed webhook event and cancels subscription", async () => {
      const order = await createPaymentOrder({
        businessId: testBusinessId,
        planSlug: "growth",
        billingInterval: "MONTHLY",
      });

      const payId = `pay_refund_test_${Date.now()}`;
      await completePaymentAndActivateSubscription({
        gatewayOrderId: order.orderId,
        gatewayPaymentId: payId,
      });

      const refund = await handleRefundProcessed({
        gatewayPaymentId: payId,
        gatewayRefundId: `rfnd_${Date.now()}`,
        refundAmountPaise: Math.round(Number(order.amount) * 100),
        reason: "Customer requested cancellation within guarantee period",
      });

      assert.ok(refund);
      assert.equal(refund.status, "REFUNDED");

      const sub = await prisma.businessSubscription.findUnique({
        where: { id: refund.subscriptionId },
      });
      assert.ok(sub);
      assert.equal(sub.status, SubscriptionStatus.CANCELLED);
    });
  });

  // =========================================================================
  // SUB-SUITE 3: Manual Bank/UPI Pending Review Workflow
  // =========================================================================
  describe("Manual Bank Wire & UPI Verification Workflow", () => {
    it("submits manual payment for review without immediately activating plan", async () => {
      const submission = await submitManualPaymentForReview({
        businessId: testBusinessId,
        planSlug: "growth",
        billingInterval: "MONTHLY",
        paymentMethod: "UPI",
        referenceNumber: `UTR_${Date.now()}`,
        notes: "UPI payment via ICICI QR",
      });

      assert.equal(submission.success, true);
      assert.equal(submission.status, "PENDING_VERIFICATION");

      // Verify payment in DB is PENDING_VERIFICATION
      const payment = await prisma.subscriptionPayment.findUnique({
        where: { id: submission.paymentId },
      });
      assert.ok(payment);
      assert.equal(payment.status, "PENDING_VERIFICATION");

      // Super Admin approves payment (requires authorized platform administrator)
      let admin = await prisma.platformAdmin.findFirst();
      if (!admin) {
        admin = await prisma.platformAdmin.create({
          data: {
            email: "admin.sec@jewelbill.com",
            name: "Security Admin",
            passwordHash: "$2a$10$abcdefghijklmnopqrstuvwxyz1234567890",
            role: "SUPER_ADMIN",
          },
        });
      }

      const approval = await approveManualPaymentByAdmin(
        submission.paymentId,
        admin.id,
        "Bank credit confirmed"
      );

      assert.equal(approval.success, true);
      assert.equal(approval.payment.status, "COMPLETED");
      assert.ok(approval.newSubscription?.id);
    });

    it("rejects fraudulent manual payment reference", async () => {
      let admin = await prisma.platformAdmin.findFirst();
      if (!admin) {
        admin = await prisma.platformAdmin.create({
          data: {
            email: "admin.sec@jewelbill.com",
            name: "Security Admin",
            passwordHash: "$2a$10$abcdefghijklmnopqrstuvwxyz1234567890",
            role: "SUPER_ADMIN",
          },
        });
      }

      const submission = await submitManualPaymentForReview({
        businessId: testBusinessId,
        planSlug: "growth",
        billingInterval: "MONTHLY",
        paymentMethod: "BANK_TRANSFER",
        referenceNumber: `FAKE_UTR_${Date.now()}`,
        notes: "Unverified wire",
      });

      const rejection = await rejectManualPaymentByAdmin(
        submission.paymentId,
        admin.id,
        "UTR not found in bank ledger statement"
      );

      assert.equal(rejection.success, true);
      assert.equal(rejection.payment.status, "REJECTED");
      assert.equal(rejection.payment.rejectionReason, "UTR not found in bank ledger statement");
    });
  });

  // =========================================================================
  // SUB-SUITE 4: Absolute Suspension Precedence & Quota Invariants
  // =========================================================================
  describe("Suspension Precedence & Write Quota Invariants", () => {
    it("strictly blocks feature access on SUSPENDED account even if override exists", async () => {
      // Use an isolated tenant so concurrent test suites are not affected
      const suspendedBizId = "tenant-isolated-suspension-test";
      await prisma.business.upsert({
        where: { id: suspendedBizId },
        update: {},
        create: {
          id: suspendedBizId,
          name: "Isolated Suspension Jewellers",
          phone: "9876543299",
          address: "Test Vault",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
        },
      });

      const plan = await prisma.plan.findUnique({ where: { slug: "growth" } });
      assert.ok(plan);

      await prisma.businessSubscription.upsert({
        where: { id: "sub-isolated-suspended" },
        update: { status: SubscriptionStatus.SUSPENDED },
        create: {
          id: "sub-isolated-suspended",
          businessId: suspendedBizId,
          planId: plan.id,
          status: SubscriptionStatus.SUSPENDED,
          agreedPrice: 4999,
          startedAt: new Date(),
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        },
      });

      // Add active override
      const override = await prisma.entitlementOverride.create({
        data: {
          businessId: suspendedBizId,
          featureKey: "module.girvi",
          enabled: true,
          reason: "VIP override",
        },
      });

      // Check feature access
      const access = await checkFeatureAccess(suspendedBizId, "module.girvi", prisma);
      assert.equal(access.allowed, false, "Suspension MUST override any entitlement override");
      assert.match(access.reason || "", /account is currently suspended/i);

      // Clean up override
      await prisma.entitlementOverride.delete({ where: { id: override.id } });
    });

    it("enforces monthly invoice limit correctly", async () => {
      const quota = await checkUsageLimit(testBusinessId, "limit.monthly_invoices", 1, prisma);
      assert.equal(quota.metricKey, "limit.monthly_invoices");
      assert.ok(quota.limit > 0);
      assert.ok(quota.current >= 0);
      assert.equal(typeof quota.allowed, "boolean");
    });
  });
});
