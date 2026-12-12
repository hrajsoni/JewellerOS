import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { getQaConfig, QA_IDS } from "../config/env";
import { uniqueQaRunTag } from "../factories/syntheticData";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("POS-001 / INV-001 / INVCE-001 / CAT-001: End-to-End Showroom Billing Workflow [workflows]", () => {
  test("Owner adds Ornament -> weighs in Counter POS -> settles GST invoice -> verified in PostgreSQL", async ({ browser }) => {
    test.setTimeout(120_000);
    const cfg = getQaConfig();
    const tag = uniqueQaRunTag();
    const itemName = `QA Chain ${tag}`;
    const { context, page, telemetry } = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    const prisma = new PrismaClient({ datasources: { db: { url: cfg.databaseUrl } } });

    try {
      // 1. Navigate to Inventory & wait for Neon bootstrap hydration before mutating stock
      const invBootstrapPromise = page.waitForResponse(
        (r) => r.url().includes("/api/bootstrap") && r.request().method() === "GET",
        { timeout: 35_000 }
      );
      await page.goto("/inventory");
      const invBootstrapResp = await invBootstrapPromise;
      expect(invBootstrapResp.status()).toBe(200);
      await expect(page.getByText(/QA Merchant A Royal/i).first()).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole("button", { name: /Add New Ornament/i })).toBeVisible();
      await page.getByRole("button", { name: /Add New Ornament/i }).click();

      await page.getByPlaceholder(/22K Gold Ring/i).fill(itemName);
      await page.getByLabel(/Gross Weight/i).first().fill("12.500");

      const addStockRes = page.waitForResponse(
        (r) => r.url().includes("/api/stock") && r.request().method() === "POST",
        { timeout: 45_000 }
      );
      await page.getByRole("button", { name: /Save to Stock/i }).click();
      const stockResp = await addStockRes;
      expect(stockResp.status()).toBe(201);

      await expect(page.getByText(itemName).first()).toBeVisible({ timeout: 10_000 });

      // 2. Open POS Counter, wait for rates/bootstrap, add weighted item to Quick Cart
      const posBootstrapPromise = page.waitForResponse(
        (r) => r.url().includes("/api/bootstrap") && r.request().method() === "GET",
        { timeout: 35_000 }
      );
      await page.goto("/pos");
      const posBootstrapResp = await posBootstrapPromise;
      expect(posBootstrapResp.status()).toBe(200);
      await expect(page.getByRole("button", { name: /Add to Active Cart/i })).toBeVisible();
      await page.getByRole("button", { name: /Add to Active Cart/i }).click();

      // Open Tax Invoice Cart -> Finalize & Generate Tax Bill
      await page.getByRole("button", { name: /Tax Invoice Cart/i }).click();
      await expect(page.getByText(/Tax Invoice Cart & Settlement/i)).toBeVisible();

      const finalBillRes = page.waitForResponse(
        (r) => r.url().includes("/api/invoices") && r.request().method() === "POST",
        { timeout: 45_000 }
      );
      await page.getByRole("button", { name: /Finalize & Generate Tax Bill/i }).click();
      const invResp = await finalBillRes;
      expect(invResp.status()).toBe(201);

      // TaxInvoiceModal opens cleanly
      await expect(page.getByRole("button", { name: /Print Invoice/i })).toBeVisible({ timeout: 10_000 });

      // Verify persisted records in PostgreSQL for Merchant A
      const dbStock = await prisma.stockItem.findFirst({
        where: { businessId: QA_IDS.MERCHANT_A_ID, title: itemName },
        orderBy: { dateAcquired: "desc" },
      });
      expect(dbStock).toBeTruthy();

      const latestInv = await prisma.invoice.findFirst({
        where: { businessId: QA_IDS.MERCHANT_A_ID },
        orderBy: { createdAt: "desc" },
      });
      expect(latestInv).toBeTruthy();
      expect(Number(latestInv!.grandTotal)).toBeGreaterThan(0);

      // Reload /invoices and confirm persisted invoice appears
      const invPageBootstrapPromise = page.waitForResponse(
        (r) => r.url().includes("/api/bootstrap") && r.request().method() === "GET",
        { timeout: 35_000 }
      );
      await page.goto("/invoices");
      const invPageBootstrapResp = await invPageBootstrapPromise;
      expect(invPageBootstrapResp.status()).toBe(200);
      await expect(page.getByText(latestInv!.invoiceNumber).first()).toBeVisible({ timeout: 15_000 });

      telemetry.assertClean();
    } finally {
      await prisma.$disconnect();
      await context.close();
    }
  });
});
