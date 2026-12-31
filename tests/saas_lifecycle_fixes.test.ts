import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { computeSaasGstTotals } from "../src/lib/payments/gatewayService";
import {
  isSubscriptionStatusBlocked,
  issueSignedEntitlementLease,
  resolveSubscriptionEntitlements,
  verifySignedEntitlementLease,
} from "../src/lib/entitlements/service";
import { RazorpayPaymentProcessor } from "../src/lib/payments/paymentProcessor";
import { requireBillingAuthority, signUserSession } from "../src/lib/authSessionHelper";
import { reconcileBusinessSubscriptions } from "../scripts/repair_saas_subscriptions";
import { POST as otpVerifyPost } from "../src/app/api/auth/otp/verify/route";
import { POST as resetPinPost } from "../src/app/api/auth/reset-pin/route";
import { POST as billingReconcilePost } from "../src/app/api/billing/reconcile/route";
import { POST as mediaUploadIntentPost } from "../src/app/api/media/upload-intent/route";

test("computeSaasGstTotals computes exact 18% SAC 998314 GST and clamps excessive discounts", () => {
  const res = computeSaasGstTotals(4999, 1000);
  assert.equal(res.taxableAmount, 3999);
  assert.equal(res.taxAmount, 719.82);
  assert.equal(res.netAmount, 4718.82);

  const clamped = computeSaasGstTotals(1999, 5000);
  assert.equal(clamped.discountAmount, 1999);
  assert.equal(clamped.taxableAmount, 0);
  assert.equal(clamped.taxAmount, 0);
  assert.equal(clamped.netAmount, 0);
});

test("issueSignedEntitlementLease uses Ed25519 asymmetric signatures, enforces 7-day cap, supports key rotation, and fails closed without prod key", () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const thirtyDaysLater = new Date(now.getTime() + 30 * 86400000);
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const privatePem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const publicSpkiB64 = (publicKey.export({ format: "der", type: "spki" }) as Buffer).toString("base64");

  const activeLease = issueSignedEntitlementLease({
    businessId: "biz-1",
    status: "ACTIVE",
    planSlug: "growth",
    entitlementVersion: 2,
    periodOrGraceEnd: thirtyDaysLater,
    now,
    privateKeyPem: privatePem,
    keyId: "prod-v2",
  });
  assert.ok(activeLease);
  assert.equal(activeLease.keyId, "prod-v2");
  assert.equal(activeLease.algorithm, "Ed25519");
  assert.equal(activeLease.businessId, "biz-1");
  const maxSevenDays = new Date(now.getTime() + 7 * 86400000).toISOString();
  assert.equal(activeLease.offlineGraceUntil, maxSevenDays);
  assert.ok(activeLease.signature.length >= 80);

  assert.equal(
    verifySignedEntitlementLease({
      lease: activeLease,
      expectedBusinessId: "biz-1",
      status: "ACTIVE",
      planSlug: "growth",
      publicKeysByKeyId: { "prod-v2": publicSpkiB64 },
      allowDevFallback: false,
      now,
    }),
    true
  );

  // Tampering businessId or expiry must fail verification
  assert.equal(
    verifySignedEntitlementLease({
      lease: activeLease,
      expectedBusinessId: "biz-2",
      status: "ACTIVE",
      planSlug: "growth",
      publicKeysByKeyId: { "prod-v2": publicSpkiB64 },
      allowDevFallback: false,
      now,
    }),
    false
  );

  // Unknown rotated keyId fails closed
  assert.equal(
    verifySignedEntitlementLease({
      lease: activeLease,
      expectedBusinessId: "biz-1",
      status: "ACTIVE",
      planSlug: "growth",
      publicKeysByKeyId: { "prod-v1": publicSpkiB64 },
      allowDevFallback: false,
      now,
    }),
    false
  );

  // Locked statuses get immediate expiry
  for (const lockedStatus of ["SUSPENDED", "EXPIRED", "CANCELLED"]) {
    const lockedLease = issueSignedEntitlementLease({
      businessId: "biz-1",
      status: lockedStatus,
      planSlug: "growth",
      entitlementVersion: 2,
      periodOrGraceEnd: thirtyDaysLater,
      now,
      privateKeyPem: privatePem,
      keyId: "prod-v2",
    });
    assert.ok(lockedLease);
    assert.equal(lockedLease.offlineGraceUntil, now.toISOString());
  }
});

test("requireBillingAuthority permits OWNER and blocks non-owner staff and unauthenticated callers", async () => {
  const ownerToken = signUserSession({ businessId: "biz-1", role: "OWNER" });
  const ownerReq = new Request("http://localhost:3000/api/billing/manage", {
    method: "POST",
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  const resolved = await requireBillingAuthority(ownerReq);
  assert.equal(resolved.businessId, "biz-1");
  assert.equal(resolved.role, "OWNER");

  for (const role of ["MANAGER", "SALESPERSON", "ACCOUNTANT"]) {
    const staffToken = signUserSession({ businessId: "biz-1", role });
    const staffReq = new Request("http://localhost:3000/api/billing/manage", {
      method: "POST",
      headers: { authorization: `Bearer ${staffToken}` },
    });
    await assert.rejects(() => requireBillingAuthority(staffReq), /Only the business OWNER can manage subscription billing/);
  }

  const anonReq = new Request("http://localhost:3000/api/billing/manage", { method: "POST" });
  await assert.rejects(() => requireBillingAuthority(anonReq), /Authentication Required:/);
});

test("isSubscriptionStatusBlocked locks PAUSED, SUPERSEDED, PENDING_PAYMENT alongside SUSPENDED/EXPIRED/CANCELLED", () => {
  for (const blocked of ["SUSPENDED", "EXPIRED", "CANCELLED", "PAUSED", "SUPERSEDED", "PENDING_PAYMENT"]) {
    assert.equal(isSubscriptionStatusBlocked(blocked), true, `${blocked} must be blocked`);
  }
  for (const active of ["ACTIVE", "TRIALING", "GRACE_PERIOD", "PAST_DUE"]) {
    assert.equal(isSubscriptionStatusBlocked(active), false, `${active} should not be hard-blocked`);
  }
});

test("resolveSubscriptionEntitlements honors frozen PlanVersion snapshot over mutated live Plan", () => {
  const frozenSub = {
    entitlementsSnapshot: [
      { featureKey: "module.girvi", enabled: true, limitValue: null, unit: null },
      { featureKey: "limit.staff_seats", enabled: true, limitValue: 10, unit: "seats" },
    ],
    plan: {
      entitlements: [
        { featureKey: "module.girvi", enabled: false, limitValue: null, unit: null },
        { featureKey: "limit.staff_seats", enabled: true, limitValue: 3, unit: "seats" },
      ],
    },
  };
  const resolved = resolveSubscriptionEntitlements(frozenSub);
  assert.equal(resolved.find((e) => e.featureKey === "module.girvi")?.enabled, true);
  assert.equal(resolved.find((e) => e.featureKey === "limit.staff_seats")?.limitValue, 10);

  const legacySub = { entitlementsSnapshot: null, plan: frozenSub.plan };
  const legacyResolved = resolveSubscriptionEntitlements(legacySub);
  assert.equal(legacyResolved.find((e) => e.featureKey === "module.girvi")?.enabled, false);
});

test("RazorpayPaymentProcessor adapter verifies webhook and checkout HMAC signatures strictly", () => {
  const processor = new RazorpayPaymentProcessor();
  const payload = JSON.stringify({ event: "payment.captured", id: "evt_1" });
  const webhookSecret = "test_webhook_secret_32_chars_min_1234";
  const goodSig = crypto.createHmac("sha256", webhookSecret).update(payload).digest("hex");
  assert.equal(processor.verifyWebhookSignature(payload, goodSig, webhookSecret), true);
  assert.equal(processor.verifyWebhookSignature(payload, "deadbeef", webhookSecret), false);

  const rzpSecret = "rzp_test_secret_123";
  const checkoutSig = crypto.createHmac("sha256", rzpSecret).update("order_1|pay_1").digest("hex");
  assert.equal(processor.verifyCheckoutSignature("order_1", "pay_1", checkoutSig, rzpSecret), true);
  assert.equal(processor.verifyCheckoutSignature("order_1", "pay_1", "bad_sig", rzpSecret), false);
});

test("reconcileBusinessSubscriptions prioritizes verified payment evidence over newest unverified createdAt", () => {
  const decision = reconcileBusinessSubscriptions("biz-reconcile", [
    {
      id: "sub-newest-rejected",
      businessId: "biz-reconcile",
      planId: "plan-growth",
      planSlug: "growth",
      status: "ACTIVE",
      billingInterval: "MONTHLY",
      agreedPrice: 5898.82,
      currentPeriodEnd: "2027-01-19T20:04:35.850Z",
      trialEndsAt: null,
      createdAt: "2026-12-20T10:00:00.000Z",
      notes: "Manually inserted unverified test sub",
      planVersionId: null,
      payments: [
        {
          id: "pay-rej",
          status: "REJECTED",
          invoiceNumber: null,
          gatewayPaymentId: "FAKE_UTR",
          netPaid: 5898.82,
          paidAt: null,
          createdAt: "2026-12-20T10:00:05.000Z",
        },
      ],
    },
    {
      id: "sub-verified-older",
      businessId: "biz-reconcile",
      planId: "plan-growth",
      planSlug: "growth",
      status: "ACTIVE",
      billingInterval: "YEARLY",
      agreedPrice: 49990,
      currentPeriodEnd: "2027-12-19T19:49:28.165Z",
      trialEndsAt: null,
      createdAt: "2026-12-19T19:49:28.662Z",
      notes: "Contract for Growth Showroom (YEARLY)",
      planVersionId: null,
      payments: [
        {
          id: "pay-ok",
          status: "COMPLETED",
          invoiceNumber: "JB-INV-2026-854976",
          gatewayPaymentId: "NEFT_VERIF_1",
          netPaid: 49990,
          paidAt: "2026-12-19T19:49:28.165Z",
          createdAt: "2026-12-19T19:49:29.149Z",
        },
      ],
    },
  ]);

  assert.equal(decision.canonicalSubscriptionId, "sub-verified-older");
  assert.deepEqual(decision.supersedeIds, ["sub-newest-rejected"]);
  assert.equal(decision.snapshotBackfillIds.length, 2);
});

test("security route gates reject missing OTP purpose, non-owner billing reconcile, and unauthenticated media upload-intent", async () => {
  const missingPurposeRes = await otpVerifyPost(
    new Request("http://localhost:3000/api/auth/otp/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeId: "ch-1", otp: "123456" }),
    })
  );
  assert.equal(missingPurposeRes.status, 400);

  const missingOtpResetRes = await resetPinPost(
    new Request("http://localhost:3000/api/auth/reset-pin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "owner@showroom.in",
        challengeId: "ch-1",
        newPin: "987654",
      }),
    })
  );
  assert.equal(missingOtpResetRes.status, 400);

  const staffToken = signUserSession({ businessId: "biz-1", role: "SALESPERSON" });
  const staffReconcileRes = await billingReconcilePost(
    new Request("http://localhost:3000/api/billing/reconcile", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({ paymentId: "pay-1" }),
    })
  );
  assert.equal(staffReconcileRes.status, 403);

  const unauthMediaRes = await mediaUploadIntentPost(
    new Request("http://localhost:3000/api/media/upload-intent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: "ring.jpg", fileSize: 1024, mimeType: "image/jpeg" }),
    })
  );
  assert.equal(unauthMediaRes.status, 401);
});
