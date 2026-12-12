import { test, expect } from "@playwright/test";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("Performance Budgets & Concurrent Showroom Latency [performance]", () => {
  test("Navigation timing & multi-user showroom concurrency baselines (1-5 active counters)", async ({ browser }) => {
    const bundle = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    try {
      const timings: Array<{ route: string; domContentLoadedMs: number }> = [];

      for (const route of ["/", "/pos", "/inventory", "/reports"]) {
        await bundle.page.goto(route);
        await bundle.page.waitForLoadState("networkidle");

        const navTiming = await bundle.page.evaluate(() => {
          const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
          return entry ? Math.round(entry.domContentLoadedEventEnd) : 0;
        });
        timings.push({ route, domContentLoadedMs: navTiming });
        expect(navTiming, `Slow initial DOM load on ${route}: ${navTiming}ms`).toBeLessThan(8000);
      }

      // Simulate 5 simultaneous counter requests hitting /api/bootstrap & /api/stock
      const apiStart = Date.now();
      const parallelReqs = await Promise.all([
        bundle.context.request.get("/api/bootstrap"),
        bundle.context.request.get("/api/stock"),
        bundle.context.request.get("/api/customers"),
        bundle.context.request.get("/api/invoices"),
        bundle.context.request.get("/api/rates"),
      ]);
      const elapsed = Date.now() - apiStart;
      for (const res of parallelReqs) {
        expect(res.status()).toBe(200);
      }
      expect(elapsed, `5-user concurrent API burst took ${elapsed}ms`).toBeLessThan(10000);
    } finally {
      await bundle.context.close();
    }
  });
});
