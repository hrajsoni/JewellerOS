import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { getQaConfig, QA_IDS } from "../config/env";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("Financial, Server-Arithmetic & Anti-Double-Selling Integrity [security]", () => {
  test("Server rejects tampered client-supplied invoice totals (Grand Total != Item Sum + GST)", async ({ browser }) => {
    const bundleA = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    try {
      // Attacker submits ₹1,38,500 ring with tampered grandTotal: 1 (underpayment fraud!)
      const res = await bundleA.context.request.post("/api/invoices", {
        data: {
          customerName: "Tamper Attacker",
          items: [
            {
              stockItemId: "qa_stock_a_1",
              name: "QA Merchant A Royal 22K Gold Ring",
              metal: "gold",
              purity: "22K",
              grossWeight: 10,
              netWeight: 10,
              ratePerGram: 13750,
              makingCharges: 1000,
              stoneValue: 0,
              discount: 0,
              totalBeforeTax: 138500,
              fineWeight: 9.16,
              fineGoldValue24k: 137500,
            },
          ],
          subtotal: 138500,
          taxableAmount: 138500,
          cgstAmount: 0,
          sgstAmount: 0,
          grandTotal: 1,
          payments: [{ method: "Cash", amount: 1 }],
        },
      });
      // Authoritative server check must reject mismatched financials OR recompute >= 138500!
      if (res.status() === 201) {
        const json = await res.json();
        expect(Number(json.invoice?.grandTotal || 0)).toBeGreaterThanOrEqual(138500);
      } else {
        expect([400, 422]).toContain(res.status());
      }
    } finally {
      await bundleA.context.close();
    }
  });

  test("Concurrent Counter Sale: two simultaneous bills for the same physical barcode cannot double-sell", async ({ browser }) => {
    test.setTimeout(150_000);
    const cfg = getQaConfig();
    const bundle1 = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    const bundle2 = await createMerchantSessionContext(browser, "sales.a@jewelbill.qa");
    const prisma = new PrismaClient({ datasources: { db: { url: cfg.databaseUrl } } });

    try {
      // Reset stock item to IN_SHOWCASE before concurrent race
      await prisma.stockItem.update({
        where: { id: "qa_stock_a_1" },
        data: { status: "IN_SHOWCASE" },
      });

      const billPayload = {
        customerId: "qa_cust_a_1",
        customerName: "QA Customer Alpha",
        items: [
          {
            stockItemId: "qa_stock_a_1",
            barcode: "JB-QA-A001",
            name: "QA Merchant A Royal 22K Gold Ring",
            metal: "gold",
            purity: "22K",
            grossWeight: 10,
            netWeight: 10,
            ratePerGram: 13750,
            makingCharges: 16500,
            stoneValue: 0,
            discount: 0,
            totalBeforeTax: 154000,
            fineWeight: 9.16,
            fineGoldValue24k: 137500,
          },
        ],
        subtotal: 154000,
        taxableAmount: 154000,
        cgstAmount: 2310,
        sgstAmount: 2310,
        grandTotal: 158620,
        payments: [{ method: "UPI", amount: 158620 }],
      };

      const [r1, r2] = await Promise.all([
        bundle1.context.request.post("/api/invoices", { data: billPayload, timeout: 85_000 }),
        bundle2.context.request.post("/api/invoices", { data: billPayload, timeout: 85_000 }),
      ]);

      const successes = [r1, r2].filter((r) => r.status() === 201);
      expect(successes.length, "At most ONE counter can sell the same physical piece").toBeLessThanOrEqual(1);
    } finally {
      // Restore qa_stock_a_1 cleanly for downstream tests
      await prisma.stockItem.update({
        where: { id: "qa_stock_a_1" },
        data: { status: "IN_SHOWCASE" },
      });
      await prisma.$disconnect();
      await bundle1.context.close();
      await bundle2.context.close();
    }
  });

  test("Accounting Invariant: Every JournalEntry for Merchant A strictly satisfies SUM(debit) === SUM(credit)", async () => {
    const cfg = getQaConfig();
    const prisma = new PrismaClient({ datasources: { db: { url: cfg.databaseUrl } } });
    try {
      const journals = await prisma.journalEntry.findMany({
        where: { businessId: QA_IDS.MERCHANT_A_ID },
        include: { lines: true },
      });

      for (const j of journals) {
        const debitSum = j.lines.reduce((s, l) => s + Number(l.debitAmount), 0);
        const creditSum = j.lines.reduce((s, l) => s + Number(l.creditAmount), 0);
        expect(Math.abs(debitSum - creditSum), `Unbalanced journal ${j.id}`).toBeLessThan(0.01);
      }
    } finally {
      await prisma.$disconnect();
    }
  });
});
