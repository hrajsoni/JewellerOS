import { test, expect } from "@playwright/test";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("Exploratory Sanity Crawl (Read-Only Surface & Boundary Probe)", () => {
  test("Owner persona traverses all 15 ERP routes via sidebar without dead routes or runtime exceptions", async ({ browser }) => {
    const { context, page, telemetry } = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    try {
      await page.goto("/");
      await expect(page.getByText(/QA Golden Crown Jewellers/i).first()).toBeVisible();

      const navLabels = [
        "Overview",
        "Counter POS",
        "Invoices",
        "Inventory",
        "Catalogue",
        "Customers",
        "Girvi Loans",
        "Karigar",
        "Purchases",
        "Wholesale",
        "Repairs",
        "Accounts",
        "Staff & Payroll",
        "Reports",
        "Settings",
      ];

      for (const label of navLabels) {
        const btn = page.locator("aside nav button", { hasText: label }).first();
        await btn.click();
        await page.waitForLoadState("domcontentloaded");
        await expect(page.locator("main")).toBeVisible();
      }

      telemetry.assertClean();
    } finally {
      await context.close();
    }
  });
});
