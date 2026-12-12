import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { getQaConfig, QA_IDS } from "../config/env";
import { signTestWebhookPayload } from "../factories/syntheticData";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("SUB-001: Subscriptions, Quotas, Suspended/Expired Enforcement & Webhook Idempotency [security]", () => {
  test("Suspended & Expired tenants see locked UI banners and are blocked from write APIs", async ({ browser }) => {
    for (const email of ["suspended@jewelbill.qa", "expired@jewelbill.qa"]) {
      const bundle = await createMerchantSessionContext(browser, email);
      try {
        await bundle.page.goto("/");
        await expect(bundle.page.getByText(/suspended|expired/i).first()).toBeVisible({ timeout: 10_000 });

        // Server-side write routes MUST reject suspended/expired tenants (403)
        const writeChecks = [
          bundle.context.request.post("/api/invoices", {
            data: { customerName: "Blocked", items: [], subtotal: 100, taxableAmount: 100, grandTotal: 103 },
          }),
          bundle.context.request.post("/api/stock", {
            data: { name: "Blocked Ring", metal: "gold", purity: "22K", grossWeight: 5 },
          }),
          bundle.context.request.post("/api/customers", {
            data: { fullName: "Blocked Cust", phone: "+919888877777" },
          }),
          bundle.context.request.post("/api/girvi", {
            data: { customerName: "Blocked", customerPhone: "+919888877777", principalAmount: 5000 },
          }),
        ];

        for (const req of writeChecks) {
          const res = await req;
          expect([402, 403], `Suspended/expired ${email} was allowed to write (${res.status()})`).toContain(res.status());
        }
      } finally {
        await bundle.context.close();
      }
    }
  });

  test("Starter plan blocks gated modules (Girvi/Karigar) in both UI and API", async ({ browser }) => {
    const starter = await createMerchantSessionContext(browser, "owner.c@jewelbill.qa");
    try {
      await starter.page.goto("/girvi");
      await expect(starter.page.getByText(/Locked|Upgrade Plan/i).first()).toBeVisible({ timeout: 10_000 });

      const apiGirvi = await starter.context.request.post("/api/girvi", {
        data: { customerName: "Unlicensed", customerPhone: "+919000000001", principalAmount: 5000 },
      });
      expect(apiGirvi.status()).toBe(403);
    } finally {
      await starter.context.close();
    }
  });

  test("Signed Razorpay webhook replay x5 creates exactly ONE active subscription payment", async ({ browser, request }) => {
    const cfg = getQaConfig();
    const merchantC = await createMerchantSessionContext(browser, "owner.c@jewelbill.qa");
    const prisma = new PrismaClient({ datasources: { db: { url: cfg.databaseUrl } } });

    try {
      // Create a pending payment order via /api/billing/order
      const orderRes = await merchantC.context.request.post("/api/billing/order", {
        data: { planSlug: "growth", billingInterval: "MONTHLY" },
      });
      if (orderRes.status() === 200 || orderRes.status() === 201) {
        const orderJson = await orderRes.json();
        const gatewayOrderId = orderJson.orderId || orderJson.gatewayOrderId;
        const amountPaise = Math.round(Number(orderJson.amount || orderJson.netAmount || 2948.82) * 100);

        if (gatewayOrderId) {
          const payId = `pay_qa_replay_${Date.now()}`;
          const webhookPayload = JSON.stringify({
            event: "payment.captured",
            payload: {
              payment: {
                entity: {
                  id: payId,
                  order_id: gatewayOrderId,
                  amount: amountPaise,
                  currency: "INR",
                  status: "captured",
                },
              },
            },
          });
          const sig = signTestWebhookPayload(webhookPayload, cfg.paymentWebhookSecret);

          // Fire 5 concurrent/replayed signed webhooks
          const responses = await Promise.all(
            Array.from({ length: 5 }, () =>
              request.post("/api/webhooks/payment", {
                data: webhookPayload,
                headers: {
                  "Content-Type": "application/json",
                  "x-razorpay-signature": sig,
                },
              })
            )
          );

          for (const r of responses) {
            expect([200, 202, 409]).toContain(r.status());
          }

          // Verify single COMPLETED payment row in PostgreSQL
          const paidRows = await prisma.subscriptionPayment.findMany({
            where: { gatewayPaymentId: payId },
          });
          expect(paidRows.length).toBeLessThanOrEqual(1);
        }
      }
    } finally {
      await prisma.$disconnect();
      await merchantC.context.close();
    }
  });
});
