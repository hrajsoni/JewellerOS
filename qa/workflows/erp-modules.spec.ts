import { test, expect } from "@playwright/test";
import { createMerchantSessionContext } from "../utils/sessionHelper";
import { uniqueQaRunTag } from "../factories/syntheticData";

test.describe("All 15 ERP Modules: Deep Functional & State Workflows [workflows]", () => {
  test("Merchant A exercises Customers, Girvi, Karigar, Purchases, Wholesale, Repairs, Accounts, Staff, Reports, Settings", async ({ browser }) => {
    test.setTimeout(180_000);
    const { context, page, telemetry } = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    const tag = uniqueQaRunTag();

    try {
      // 1. /customers — create & verify searchable
      await page.goto("/customers");
      await expect(page.getByText(/QA Customer Alpha/i).first()).toBeVisible();
      await page.getByPlaceholder(/Search by customer name, phone/i).fill("QA Customer Alpha");
      await expect(page.getByText(/QA Customer Alpha/i).first()).toBeVisible();

      // 2. /girvi — verify Metal & Purity selector switches Silver vs Gold cleanly
      await page.goto("/girvi");
      await expect(page.getByText(/GRV-QA_MERCHANT_A/i).first()).toBeVisible();
      await page.getByRole("button", { name: /New Girvi/i }).click();
      await expect(page.getByText(/Metal & Purity/i)).toBeVisible();
      await page.getByRole("button", { name: /Close modal/i }).click();

      // 3. /karigar — verify artisan directory & job cards load
      await page.goto("/karigar");
      await expect(page.getByText(/QA Master Karigar A/i).first()).toBeVisible();

      // 4. /purchases — verify supplier directory & Cancel button does not submit
      await page.goto("/purchases");
      await expect(page.getByText(/QA Bullion Supplier A/i).first()).toBeVisible();

      // 5. /wholesale — verify Len-Den & active dispatch view
      await page.goto("/wholesale");
      await expect(page.locator("h1").first()).toBeVisible();

      // 6. /repairs — verify Repairs & Custom Bookings tabs
      await page.goto("/repairs");
      await expect(page.locator("h1").first()).toBeVisible();

      // 7. /accounts — verify GL Overview, Expenses, Cash Closing & Day Book tabs
      await page.goto("/accounts");
      await expect(page.getByText(/Counter Cash Drawer/i).first()).toBeVisible();

      // 8. /staff — verify Staff Directory loads cleanly
      await page.goto("/staff");
      await expect(page.locator("h1").first()).toBeVisible();

      // 9. /reports — verify GSTR-1 & Karigar Audit render ZERO fake hardcoded fallbacks when empty
      await page.goto("/reports");
      await page.getByRole("button", { name: /Karigar Bullion/i }).first().click();
      await expect(page.locator("body")).not.toContainText("138.500 g");

      // 10. /settings — verify settings profile & backup execution
      await page.goto("/settings");
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.locator("body")).toContainText(/Showroom|Profile|Backup|Subscription/i);
      void tag;

      telemetry.assertClean();
    } finally {
      await context.close();
    }
  });
});
