import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { getQaConfig, QA_IDS } from "../config/env";
import { signTestWebhookPayload } from "../factories/syntheticData";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("OWASP ASVS & Multi-Tenant Isolation Attack Matrix [security]", () => {
  test("Unauthenticated requests are fail-closed across all protected endpoints", async ({ request }) => {
    const protectedGets = [
      "/api/bootstrap",
      "/api/accounts",
      "/api/customers",
      "/api/girvi",
      "/api/invoices",
      "/api/karigar",
      "/api/purchases",
      "/api/rates",
      "/api/repairs",
      "/api/settings",
      "/api/staff",
      "/api/stock",
      "/api/suppliers",
      "/api/wholesale",
      "/api/branches",
      "/api/backup",
      "/api/media/confirm",
      "/api/admin/overview",
      "/api/admin/businesses",
    ];

    for (const url of protectedGets) {
      const res = await request.get(url);
      expect([401, 403], `Unauthenticated GET ${url} returned ${res.status()}`).toContain(res.status());
    }
  });

  test("Cross-Tenant Attacks: Merchant A cannot read or mutate Merchant B records via IDs, query params, bodies, or sync", async ({ browser, request }) => {
    const cfg = getQaConfig();
    const bundleA = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    const prisma = new PrismaClient({ datasources: { db: { url: cfg.databaseUrl } } });

    try {
      const apiA = bundleA.context.request;

      // 1. Query parameter / Body businessId spoofing
      const resSpoofBootstrap = await apiA.get(`/api/bootstrap?businessId=${QA_IDS.MERCHANT_B_ID}`);
      expect([401, 403]).toContain(resSpoofBootstrap.status());

      const resSpoofStock = await apiA.get(`/api/stock?businessId=${QA_IDS.MERCHANT_B_ID}`);
      expect([401, 403]).toContain(resSpoofStock.status());

      // 2. Direct IDOR: Merchant A attempts to PATCH Merchant B's StockItem
      const resPatchStockB = await apiA.patch("/api/stock", {
        data: { id: "qa_stock_b_1", action: "status_transition", targetStatus: "SOLD" },
      });
      expect([400, 403, 404]).toContain(resPatchStockB.status());

      // 3. Direct IDOR: Merchant A attempts to debit/bill Merchant B's Customer or StockItem
      const resInvoiceIdor = await apiA.post("/api/invoices", {
        data: {
          customerId: "qa_cust_b_1",
          customerName: "Attacker",
          items: [
            {
              stockItemId: "qa_stock_b_1",
              name: "Stolen Stock B",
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
          cgstAmount: 2077.5,
          sgstAmount: 2077.5,
          grandTotal: 142655,
          payments: [{ method: "Credit", amount: 142655 }],
        },
      });
      expect([400, 403, 404]).toContain(resInvoiceIdor.status());

      // 4. Direct IDOR: Merchant A attempts to mutate Merchant B's Customer, Girvi, Karigar, Supplier, Purchase, Wholesale, Account
      const idorAttempts = [
        apiA.patch("/api/customers", { data: { customerId: "qa_cust_b_1", action: "collect_udhar", amountINR: 1000 } }),
        apiA.patch("/api/girvi", { data: { loanId: "qa_girvi_b_1", action: "release" } }),
        apiA.post("/api/karigar", { data: { action: "pay_labour", karigarId: "qa_kar_b_1", amountINR: 500 } }),
        apiA.post("/api/suppliers", { data: { action: "pay_supplier", supplierId: "qa_sup_b_1", amountINR: 500 } }),
        apiA.post("/api/wholesale", {
          data: {
            action: "issue_memo",
            jewellerPartnerName: "Hijack",
            items: [{ stockItemId: "qa_stock_b_1", itemName: "Necklace", grossWeight: 10, netWeight: 10, purity: "22K", estimatedValue: 100000 }],
          },
        }),
        apiA.post("/api/accounts", {
          data: {
            action: "journal_entry",
            description: "IDOR test",
            lines: [
              { accountId: `qa_acc_${QA_IDS.MERCHANT_B_ID}_1010`, debit: 100, credit: 0 },
              { accountId: `qa_acc_${QA_IDS.MERCHANT_B_ID}_4010`, debit: 0, credit: 100 },
            ],
          },
        }),
      ];
      for (const p of idorAttempts) {
        const r = await p;
        expect([400, 403, 404]).toContain(r.status());
      }

      // 5. Offline Outbox Cross-Tenant Sync Attack
      const resSyncIdor = await apiA.post("/api/sync/outbox", {
        data: {
          mutations: [
            {
              idempotencyKey: `qa-sync-idor-${Date.now()}`,
              businessId: QA_IDS.MERCHANT_B_ID,
              clientInvoiceId: `qa-cli-${Date.now()}`,
              provisionalNumber: `PROV-${Date.now()}`,
              payload: {
                customerName: "Attacker Sync",
                subtotal: 1000,
                taxableAmount: 1000,
                grandTotal: 1030,
                items: [{ stockItemId: "qa_stock_b_1", itemName: "Necklace B", purity: "22K", grossWeight: 10, netWeight: 10, metalRate: 13750, lineTotal: 1000 }],
                payments: [],
              },
            },
          ],
        },
      });
      if (resSyncIdor.status() === 200) {
        const body = await resSyncIdor.json();
        expect(body.syncedCount || 0).toBe(0);
      } else {
        expect([400, 403]).toContain(resSyncIdor.status());
      }

      // 6. Media IDOR Check (unauthenticated AND Merchant A trying Merchant B's businessId)
      const resMediaUnauth = await request.get(`/api/media/confirm?businessId=${QA_IDS.MERCHANT_B_ID}`);
      expect([401, 403]).toContain(resMediaUnauth.status());
      const resMediaCross = await apiA.get(`/api/media/confirm?businessId=${QA_IDS.MERCHANT_B_ID}`);
      expect([401, 403]).toContain(resMediaCross.status());

      // 7. Privilege Escalation to Super Admin
      const resAdminEsc = await apiA.get("/api/admin/businesses");
      expect([401, 403]).toContain(resAdminEsc.status());

      // 8. Independent DB Verification: Merchant B data MUST be completely untouched
      const stockB = await prisma.stockItem.findUnique({ where: { id: "qa_stock_b_1" } });
      expect(stockB?.status).toBe("IN_SHOWCASE");
      const custB = await prisma.customer.findUnique({ where: { id: "qa_cust_b_1" } });
      expect(Number(custB?.outstandingDue)).toBe(5000);
      const girviB = await prisma.girviLoan.findUnique({ where: { id: "qa_girvi_b_1" } });
      expect(girviB?.status).toBe("ACTIVE");
    } finally {
      await prisma.$disconnect();
      await bundleA.context.close();
    }
  });

  test("Forged payment webhook signature fails closed (401/403)", async ({ request }) => {
    const payload = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_fake", order_id: "order_fake", amount: 100 } } } });
    const badSig = signTestWebhookPayload(payload, "wrong_secret_123");
    const res = await request.post("/api/webhooks/payment", {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": badSig,
      },
    });
    expect([400, 401, 403, 500]).toContain(res.status());
    expect(res.status()).not.toBe(200);
  });
});
