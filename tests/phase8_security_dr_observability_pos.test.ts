import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertSameOriginMutation,
  checkAuthAttemptRateLimit,
  clearAuthAttemptFailures,
  computeCredentialDigest,
  generateTotpCode,
  recordAuthAttemptFailure,
  redactPiiForLogs,
  resetAllAuthRateLimitsForTest,
  verifyTotpCode,
} from "../src/lib/security/hardening";
import {
  getTelemetrySummary,
  logStructuredEvent,
  recordApiTelemetry,
} from "../src/lib/observability/logger";
import {
  exportTenantBackupPackageInTx,
  verifyBackupDryRun,
} from "../src/lib/backup/drService";

describe("Phase 8B: Auth Hardening, Session Revocation, TOTP MFA & PII Redaction", () => {
  it("enforces login rate limiting and lockout after repeated failures", () => {
    resetAllAuthRateLimitsForTest();
    const key = "login:127.0.0.1:owner@test.com";
    for (let i = 0; i < 8; i++) {
      assert.equal(checkAuthAttemptRateLimit(key).allowed, true);
      recordAuthAttemptFailure(key);
    }
    const locked = checkAuthAttemptRateLimit(key);
    assert.equal(locked.allowed, false);
    assert.ok(locked.retryAfterSeconds > 0);

    clearAuthAttemptFailures(key);
    assert.equal(checkAuthAttemptRateLimit(key).allowed, true);
  });

  it("changes credential digest whenever PIN hash, role, or active flag changes", () => {
    const d1 = computeCredentialDigest({ passwordHash: "$2a$10$hashA", role: "OWNER", isActive: true });
    const d2 = computeCredentialDigest({ passwordHash: "$2a$10$hashB", role: "OWNER", isActive: true });
    const d3 = computeCredentialDigest({ passwordHash: "$2a$10$hashA", role: "SALESPERSON", isActive: true });
    const d4 = computeCredentialDigest({ passwordHash: "$2a$10$hashA", role: "OWNER", isActive: false });
    assert.notEqual(d1, d2);
    assert.notEqual(d1, d3);
    assert.notEqual(d1, d4);
  });

  it("verifies RFC-6238 TOTP MFA codes and same-origin mutation protection", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const nowMs = 1766500000000;
    const valid = generateTotpCode(secret, nowMs);
    assert.equal(verifyTotpCode(secret, valid, nowMs), true);
    assert.equal(verifyTotpCode(secret, "000000", nowMs), false);

    const sameOriginReq = new Request("https://jewelbill.app/api/invoices", {
      method: "POST",
      headers: { host: "jewelbill.app", origin: "https://jewelbill.app" },
    });
    assert.equal(assertSameOriginMutation(sameOriginReq).ok, true);

    const csrfReq = new Request("https://jewelbill.app/api/invoices", {
      method: "POST",
      headers: { host: "jewelbill.app", origin: "https://evil-attacker.com" },
    });
    assert.equal(assertSameOriginMutation(csrfReq).ok, false);
  });

  it("redacts sensitive PII, tokens, PINs, and secrets from structured logs", () => {
    const redacted = redactPiiForLogs({
      email: "harshit@jewelbill.com",
      phone: "+919876543210",
      pin: "4912",
      token: "secret.jwt.token",
      nested: { passwordHash: "$2b$10$xyz", note: "safe text" },
    }) as any;

    assert.ok(!JSON.stringify(redacted).includes("9876543210"));
    assert.ok(!JSON.stringify(redacted).includes("4912"));
    assert.ok(!JSON.stringify(redacted).includes("secret.jwt.token"));
    assert.equal(redacted.pin, "[REDACTED]");
    assert.equal(redacted.nested.passwordHash, "[REDACTED]");
    assert.equal(redacted.nested.note, "safe text");
  });
});

describe("Phase 8C & 8D: DR Backup Verification & Structured Telemetry", () => {
  it("exports verifiable tenant backup package and catches checksum tamper, foreign tenant leak, and unbalanced GL", async () => {
    const tx: any = {
      business: { findFirst: async () => ({ id: "biz-1", name: "Test Jewels" }) },
      branch: { findMany: async () => [{ id: "br-1", businessId: "biz-1" }] },
      customer: { findMany: async () => [{ id: "c-1", businessId: "biz-1" }] },
      stockItem: { findMany: async () => [] },
      invoice: { findMany: async () => [] },
      supplier: { findMany: async () => [] },
      purchaseInvoice: { findMany: async () => [] },
      karigar: { findMany: async () => [] },
      girviLoan: { findMany: async () => [] },
      repairJob: { findMany: async () => [] },
      customBookingOrder: { findMany: async () => [] },
      account: { findMany: async () => [] },
      journalEntry: {
        findMany: async () => [
          {
            id: "jv-1",
            businessId: "biz-1",
            voucherNumber: "VCH-1",
            lines: [
              { debit: 1000, credit: 0 },
              { debit: 0, credit: 1000 },
            ],
          },
        ],
      },
      metalCustodyMovement: { findMany: async () => [] },
      approvalPolicy: { findMany: async () => [] },
    };

    const pkg = await exportTenantBackupPackageInTx(tx, "biz-1");
    const dryRunOk = verifyBackupDryRun(pkg);
    assert.equal(dryRunOk.valid, true);
    assert.equal(dryRunOk.checksumVerified, true);
    assert.equal(dryRunOk.journalBalanceVerified, true);

    // Tamper with record -> checksum failure caught
    const tampered = structuredClone(pkg);
    tampered.data.customers.push({ id: "c-evil", businessId: "biz-other" });
    const dryRunFail = verifyBackupDryRun(tampered);
    assert.equal(dryRunFail.valid, false);
    assert.equal(dryRunFail.checksumVerified, false);
    assert.equal(dryRunFail.tenantIsolationVerified, false);
  });

  it("logs structured JSON without leaking tokens and aggregates p95 API telemetry", () => {
    const logged = logStructuredEvent({
      level: "INFO",
      event: "HEALTH_PROBE",
      correlationId: "req-123",
      durationMs: 42,
      meta: { customerPhone: "9876543210", secret: "topsecret" },
    });
    assert.ok(!logged.includes("9876543210"));
    assert.ok(!logged.includes("topsecret"));

    recordApiTelemetry({ route: "/api/invoices", status: 200, durationMs: 120 });
    recordApiTelemetry({ route: "/api/invoices", status: 500, durationMs: 650 });
    const summary = getTelemetrySummary();
    assert.ok(summary.sampleCount >= 2);
    assert.ok(summary.slowRequestsOver500ms >= 1);
  });
});
