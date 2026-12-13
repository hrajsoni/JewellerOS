import { test, expect } from "@playwright/test";
import { createMerchantSessionContext, createAdminSessionContext } from "../utils/sessionHelper";
import { uniqueQaRunTag } from "../factories/syntheticData";

test.describe("Remediation Regression: RBAC, Admin Roles & UI-to-DB Persistence [workflows]", () => {
  test("SALESPERSON is blocked (403) from privileged ERP write endpoints", async ({ browser }) => {
    const sales = await createMerchantSessionContext(browser, "sales.a@jewelbill.qa");
    try {
      const checks = [
        { url: "/api/staff", data: { action: "add_staff", payload: { name: "Unauthorized" } } },
        { url: "/api/rates", data: { rates: [{ metal: "GOLD", purityKey: "24K", sellingRate: 150000 }] } },
        { url: "/api/purchases", data: { supplierId: "x", invoiceNumber: "x", supplierName: "x", items: [] } },
        { url: "/api/suppliers", data: { action: "add_supplier", payload: { name: "x" } } },
        { url: "/api/accounts", data: { action: "record_expense", payload: { amount: 100 } } },
        { url: "/api/girvi", data: { customerName: "x", customerPhone: "999", ornamentName: "Ring", principalAmount: 1000 } },
        { url: "/api/karigar", data: { action: "add_karigar", payload: { name: "x" } } },
        { url: "/api/branches", data: { name: "Branch X", code: "BX" } },
        { url: "/api/billing/order", data: { planSlug: "growth" } },
        { url: "/api/billing/upgrade", data: { targetPlanSlug: "growth" } },
      ];

      for (const c of checks) {
        const res = await sales.context.request.post(c.url, { data: c.data });
        expect(res.status(), `Expected 403 for SALESPERSON on POST ${c.url}`).toBe(403);
      }

      const settingsRes = await sales.context.request.patch("/api/settings", {
        data: { businessName: "Hijacked" },
      });
      expect(settingsRes.status()).toBe(403);
    } finally {
      await sales.context.close();
    }
  });

  test("SUPPORT admin is blocked (403) from SUPER_ADMIN / BILLING_OPS mutations", async ({ browser }) => {
    const support = await createAdminSessionContext(browser, "qa-support@jewelbill.qa");
    try {
      const planRes = await support.context.request.post("/api/admin/plans", {
        data: { name: "Fake", slug: "fake", monthlyPrice: 1 },
      });
      expect(planRes.status()).toBe(403);

      const promoRes = await support.context.request.post("/api/admin/promos", {
        data: { code: "FREE100", discountValue: 100 },
      });
      expect(promoRes.status()).toBe(403);

      const tenantRes = await support.context.request.post("/api/tenants", {
        data: { businessName: "Unauthorized Tenant" },
      });
      expect(tenantRes.status()).toBe(403);
    } finally {
      await support.context.close();
    }
  });

  test("UI-to-DB persistence on /customers and /staff survives hard reload + clean UI defaults", async ({ browser }) => {
    test.setTimeout(120_000);
    const owner = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    const tag = uniqueQaRunTag();
    const custName = `QA Persist Cust ${tag}`;
    const custPhone = `98${String(Date.now()).slice(-8)}`;
    const staffName = `QA Persist Staff ${tag}`;

    try {
      // 1. /customers — add customer via UI and verify persistence after page.reload()
      await owner.page.goto("/customers");
      await owner.page.getByRole("button", { name: /\+ Add Customer|Add Customer/i }).first().click();
      await owner.page.getByPlaceholder(/Rameshwar Sharma/i).first().fill(custName);
      await owner.page.getByPlaceholder(/98290/i).first().fill(custPhone);
      await owner.page.getByRole("button", { name: /Save Customer Profile/i }).first().click();
      await expect(owner.page.getByText(custName).first()).toBeVisible({ timeout: 15_000 });
      await owner.page.reload({ waitUntil: "networkidle" });
      await expect(owner.page.getByText(custName).first()).toBeVisible({ timeout: 15_000 });

      // 2. /staff — verify dynamic salary month (not hardcoded September 2026) and add staff persistence
      await owner.page.goto("/staff");
      await expect(owner.page.locator("body")).not.toContainText("September 2026");
      await owner.page.getByRole("button", { name: /\+ Add Staff/i }).first().click();
      await owner.page.getByPlaceholder(/Ramesh Soni/i).first().fill(staffName);
      await owner.page.getByRole("button", { name: /Save Employee/i }).first().click();
      await expect(owner.page.getByText(staffName).first()).toBeVisible({ timeout: 15_000 });
      await owner.page.reload({ waitUntil: "networkidle" });
      await expect(owner.page.getByText(staffName).first()).toBeVisible({ timeout: 15_000 });

      // 3. /accounts — Cash Closing denomination total starts at 0, not hardcoded ₹81,100
      await owner.page.goto("/accounts");
      await owner.page.getByRole("button", { name: /Cash Closing|Daily Closing/i }).first().click();
      await expect(owner.page.locator("body")).not.toContainText("81,100");

      owner.telemetry.assertClean();
    } finally {
      await owner.context.close();
    }
  });
});
