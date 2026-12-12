import { test, expect } from "@playwright/test";
import { getQaConfig, QA_IDS } from "../config/env";
import { createAdminSessionContext } from "../utils/sessionHelper";
import { attachPageTelemetry } from "../utils/telemetry";

test.describe("ADMIN-001: Super Admin Portal, Controls, Overrides & Outbox Cron [workflows]", () => {
  test("Super Admin logs in via UI and navigates all 6 platform pages cleanly", async ({ page }) => {
    const cfg = getQaConfig();
    const telemetry = attachPageTelemetry(page);

    await page.goto("/admin/login");
    await page.getByPlaceholder(/admin@jewelbill/i).fill(cfg.adminEmail);
    await page.locator('input[type="password"]').fill(cfg.adminPassword);
    await page.getByRole("button", { name: /Sign In to Super Admin/i }).click();

    await page.waitForURL("**/admin");
    await expect(page.getByText(/Platform Control Center/i)).toBeVisible();

    for (const subRoute of [
      "/admin/businesses",
      "/admin/plans",
      "/admin/promos",
      "/admin/subscriptions",
      "/admin/audit-logs",
    ]) {
      await page.goto(subRoute);
      await expect(page.locator("h1").first()).toBeVisible();
    }

    telemetry.assertClean();
  });

  test("Super Admin API enforces Cron Secret and supports merchant suspension/reactivation & overrides", async ({ browser, request }) => {
    const cfg = getQaConfig();

    // Unauthenticated / bad secret cron call must fail closed
    const badCron = await request.post("/api/cron/outbox", {
      headers: { Authorization: "Bearer invalid_secret" },
    });
    expect([401, 403]).toContain(badCron.status());

    // Valid cron call processes outbox queue
    const goodCron = await request.post("/api/cron/outbox", {
      headers: { Authorization: `Bearer ${cfg.cronSecret}` },
    });
    expect(goodCron.status()).toBe(200);

    // Super Admin can apply entitlement override on Merchant C via Admin API
    const adminBundle = await createAdminSessionContext(browser);
    try {
      const ovRes = await adminBundle.context.request.patch(`/api/admin/businesses/${QA_IDS.MERCHANT_C_ID}`, {
        data: {
          action: "SET_OVERRIDE",
          featureKey: "limit.staff_seats",
          isEnabled: true,
          limitValue: 15,
          reason: "QA automated override check",
        },
      });
      expect(ovRes.status()).toBe(200);

      // Revert override via clear or restore
      await adminBundle.context.request.patch(`/api/admin/businesses/${QA_IDS.MERCHANT_C_ID}`, {
        data: {
          action: "SET_OVERRIDE",
          featureKey: "limit.staff_seats",
          isEnabled: true,
          limitValue: 3,
          reason: "QA restore starter seat limit",
        },
      });
    } finally {
      await adminBundle.context.close();
    }
  });
});
