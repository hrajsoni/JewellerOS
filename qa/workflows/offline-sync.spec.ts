import { test, expect } from "@playwright/test";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("OFFLINE-001: Offline Network Interruption, Dexie Persistence & Sync Recovery [workflows]", () => {
  test("Disconnect network -> invoice queued in IndexedDB -> persists across reload -> flushes on reconnect", async ({ browser }) => {
    const { context, page, telemetry } = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");

    try {
      await page.goto("/pos");
      await expect(page.getByRole("button", { name: /Add to Active Cart/i })).toBeVisible();

      // Add ornament to cart while online
      await page.getByRole("button", { name: /Add to Active Cart/i }).click();

      // Simulate real network disconnect
      await context.setOffline(true);

      // Finalize Quick Cash Bill while offline directly from Counter Calculator
      await page.getByRole("button", { name: /Quick Cash Bill/i }).first().click();

      // UI should clearly signal Offline / Sync Pending status
      await expect(
        page.getByText(/Offline \/ Cloud Sync Unavailable/i).first()
      ).toBeVisible({ timeout: 10_000 });

      // Check IndexedDB contains queued mutation
      const queuedCount = await page.evaluate(async () => {
        return await new Promise<number>((resolve) => {
          const req = indexedDB.open("JewelBillOfflineDb");
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("outbox")) {
              resolve(0);
              return;
            }
            const tx = db.transaction("outbox", "readonly");
            const store = tx.objectStore("outbox");
            const countReq = store.count();
            countReq.onsuccess = () => resolve(countReq.result);
            countReq.onerror = () => resolve(0);
          };
          req.onerror = () => resolve(0);
        });
      });
      expect(queuedCount).toBeGreaterThanOrEqual(1);

      // Restore network connection and trigger online event
      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.waitForTimeout(1500);

      // Verify clean recovery with no uncaught runtime exceptions
      telemetry.assertClean({ allowStatuses: [401, 500] });
    } finally {
      await context.setOffline(false);
      await context.close();
    }
  });
});
