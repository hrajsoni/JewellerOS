import { test, expect } from "@playwright/test";
import { createMerchantSessionContext, createAdminSessionContext } from "../utils/sessionHelper";

test.describe("Second-Pass Remediation: Admin PATCH, Inventory & Customer RBAC [workflows]", () => {
  test("SUPPORT admin is blocked (403) on PATCH /api/tenants and POST /api/admin/subscriptions", async ({ browser }) => {
    const support = await createAdminSessionContext(browser, "qa-support@jewelbill.qa");
    try {
      const patchTenant = await support.context.request.patch("/api/tenants", {
        data: { id: "qa_merchant_a", businessName: "Tampered Name" },
      });
      expect(patchTenant.status()).toBe(403);

      const postSub = await support.context.request.post("/api/admin/subscriptions", {
        data: { subscriptionId: "nonexistent", amount: 1000 },
      });
      expect(postSub.status()).toBe(403);
    } finally {
      await support.context.close();
    }
  });

  test("SALESPERSON is blocked (403) on /api/stock, PATCH /api/invoices, and PATCH /api/customers", async ({ browser }) => {
    const sales = await createMerchantSessionContext(browser, "sales.a@jewelbill.qa");
    try {
      const stockPost = await sales.context.request.post("/api/stock", {
        data: { barcode: "DENY-QA-1", sku: "SKU-1", title: "Ring", grossWeight: 5, netWeight: 5 },
      });
      expect(stockPost.status()).toBe(403);

      const stockPatch = await sales.context.request.patch("/api/stock", {
        data: { barcode: "JB-QA-A001", status: "IN_VAULT" },
      });
      expect(stockPatch.status()).toBe(403);

      const invPatch = await sales.context.request.patch("/api/invoices", {
        data: {
          action: "sales_return",
          creditNoteNumber: "CN-DENY-1",
          originalInvoiceNumber: "INV-2627-0001",
          returnedItems: [{ barcode: "JB-QA-A001" }],
          totalRefundAmount: 100,
        },
      });
      expect(invPatch.status()).toBe(403);

      const custPatch = await sales.context.request.patch("/api/customers", {
        data: { customerPhone: "9999999999", paymentAmount: 100, entryType: "collect_udhar" },
      });
      expect(custPatch.status()).toBe(403);
    } finally {
      await sales.context.close();
    }
  });
});
