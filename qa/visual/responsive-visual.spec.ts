import { test, expect } from "@playwright/test";
import path from "node:path";
import { createMerchantSessionContext } from "../utils/sessionHelper";

const VIEWPORTS = [
  { name: "desktop-1920", width: 1920, height: 1080 },
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "laptop-1366", width: 1366, height: 768 },
  { name: "tablet-1024", width: 1024, height: 768 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "mobile-430", width: 430, height: 932 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "mobile-360", width: 360, height: 780 },
];

test.describe("Multi-Viewport Responsive & Layout Integrity Suite [visual]", () => {
  test("Core routes maintain zero horizontal overflow across 360px–1920px viewports", async ({ browser }) => {
    test.setTimeout(240_000);
    const bundle = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    try {
      const targetRoutes = ["/", "/pos", "/inventory", "/customers", "/billing"];

      for (const route of targetRoutes) {
        await bundle.page.goto(route);
        await bundle.page.waitForLoadState("networkidle", { timeout: 35_000 }).catch(() => {});
        await bundle.page.locator("h1").first().waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});

        for (const vp of VIEWPORTS) {
          await bundle.page.setViewportSize({ width: vp.width, height: vp.height });
          await bundle.page.waitForTimeout(150);

          const hasOverflow = await bundle.page.evaluate(() => {
            return document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
          });
          expect(hasOverflow, `Horizontal overflow at ${vp.name} on ${route}`).toBe(false);
        }
      }

      // Capture canonical responsive evidence screenshot at 390px POS
      await bundle.page.setViewportSize({ width: 390, height: 844 });
      await bundle.page.goto("/pos");
      await bundle.page.getByRole("button", { name: /Add to Active Cart/i }).waitFor({ state: "visible", timeout: 25_000 });
      await bundle.page.screenshot({
        path: path.resolve(process.cwd(), "UI-UX-AUDIT/QA-REPORTS/pos-mobile-390.png"),
        fullPage: false,
      });
    } finally {
      await bundle.context.close();
    }
  });
});
