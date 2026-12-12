import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("WCAG 2.1 AA Automated Accessibility & Keyboard Audit [accessibility]", () => {
  test("Public & Login surfaces pass axe-core without critical violations", async ({ page }) => {
    for (const route of ["/", "/contact", "/privacy", "/admin/login"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();

      const critical = results.violations.filter((v) => v.impact === "critical");
      expect(
        critical,
        `Critical axe-core violations on ${route}: ${JSON.stringify(critical.map((c) => c.id))}`
      ).toEqual([]);
    }
  });

  test("Authenticated ERP routes support Escape-key dialog close and reduced-motion", async ({ browser }) => {
    test.setTimeout(180_000);
    const bundle = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    try {
      await bundle.page.emulateMedia({ reducedMotion: "reduce" });
      for (const route of ["/", "/pos", "/inventory", "/customers", "/billing"]) {
        await bundle.page.goto(route);
        await bundle.page.waitForLoadState("networkidle", { timeout: 45_000 });

        const results = await new AxeBuilder({ page: bundle.page })
          .withTags(["wcag2a", "wcag2aa"])
          .analyze();

        const critical = results.violations.filter((v) => v.impact === "critical");
        expect(
          critical,
          `Critical axe violations on ${route}: ${JSON.stringify(critical.map((c) => c.id))}`
        ).toEqual([]);
      }

      // Keyboard Escape test on Inventory modal
      await bundle.page.goto("/inventory");
      await bundle.page.getByRole("button", { name: /Add New Ornament/i }).click();
      await expect(bundle.page.getByRole("dialog")).toBeVisible();
      await bundle.page.keyboard.press("Escape");
      await expect(bundle.page.getByRole("dialog")).toBeHidden();
    } finally {
      await bundle.context.close();
    }
  });
});
