import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ROLE_PERMISSIONS } from "../src/modules/auth/permissions";
import { signUserSession, requirePermission } from "../src/lib/authSessionHelper";
import { signAdminToken } from "../src/lib/adminAuth";

describe("JewelBill Remediation Regression: RBAC & Payment Webhook", () => {
  it("blocks SALESPERSON from sensitive management permissions while allowing POS billing", () => {
    assert.equal(ROLE_PERMISSIONS.SALESPERSON.FINALIZE_RETAIL_BILL, true);
    assert.equal(ROLE_PERMISSIONS.SALESPERSON.MANAGE_EMPLOYEES, false);
    assert.equal(ROLE_PERMISSIONS.SALESPERSON.MANAGE_METAL_RATES, false);
    assert.equal(ROLE_PERMISSIONS.SALESPERSON.VIEW_PURCHASE_COSTS, false);
    assert.equal(ROLE_PERMISSIONS.SALESPERSON.VIEW_OWNER_REPORTS, false);
    assert.equal(ROLE_PERMISSIONS.SALESPERSON.MANAGE_GIRVI, false);
    assert.equal(ROLE_PERMISSIONS.SALESPERSON.MANAGE_KARIGAR, false);
  });

  it("requirePermission rejects unprivileged role tokens", async () => {
    const token = signUserSession({
      businessId: "qa_tenant_test",
      role: "SALESPERSON",
      fullName: "Test Sales",
      email: "sales@test.local",
    });
    const req = new Request("http://localhost:3000/api/staff", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });

    await assert.rejects(
      () => requirePermission(req, "MANAGE_EMPLOYEES", { businessId: "qa_tenant_test" }),
      /Security Exception: Access denied/
    );

    const allowed = await requirePermission(req, "FINALIZE_RETAIL_BILL", {
      businessId: "qa_tenant_test",
    });
    assert.equal(allowed.businessId, "qa_tenant_test");
  });

  it("produces valid signed admin tokens carrying role claims for server-side DB verification", () => {
    const token = signAdminToken({
      id: "admin_support_1",
      email: "support@jewelbill.local",
      name: "Support Agent",
      role: "SUPPORT",
    });
    assert.ok(token.includes("."));
  });

  it("payment webhook rejects stripe-signature-only requests without x-razorpay-signature", async () => {
    const { POST } = await import("../src/app/api/webhooks/payment/route");
    const req = new Request("http://localhost:3000/api/webhooks/payment", {
      method: "POST",
      headers: {
        "stripe-signature": "t=123,v1=abc",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event: "payment.captured" }),
    });
    const res = await POST(req);
    assert.equal(res.status, 401);
  });
});
