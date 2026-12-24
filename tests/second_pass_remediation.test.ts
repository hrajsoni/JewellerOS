import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import prisma from "../src/lib/prisma";
import { signUserSession } from "../src/lib/authSessionHelper";
import { ROLE_PERMISSIONS } from "../src/modules/auth/permissions";
import { ensureCiFixtures } from "./helpers/ciFixtures";
import { getQaConfig } from "../qa/config/env";
import { SubscriptionStatus, BillingInterval } from "@prisma/client";

describe("JewelBill Second-Pass Critical Remediation Regression Suite", () => {
  const bizId = `qa_sp_biz_${Date.now()}`;
  let ownerToken = "";
  let salesToken = "";
  let clerkToken = "";

  before(async () => {
    await ensureCiFixtures();
    const growthPlan = await prisma.plan.findUnique({ where: { slug: "growth" } });
    assert.ok(growthPlan, "Growth plan must exist from CI fixtures");

    await prisma.business.create({
      data: {
        id: bizId,
        name: "QA Second Pass Jewellers",
        phone: "+91 90000 11111",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        address: "Johari Bazar",
      },
    });

    const now = new Date();
    const nextMonth = new Date(now);
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    await prisma.businessSubscription.create({
      data: {
        businessId: bizId,
        planId: growthPlan.id,
        status: SubscriptionStatus.ACTIVE,
        billingInterval: BillingInterval.MONTHLY,
        agreedPrice: growthPlan.monthlyPrice,
        currentPeriodStart: now,
        currentPeriodEnd: nextMonth,
      },
    });

    ownerToken = signUserSession({ businessId: bizId, role: "OWNER", fullName: "Owner SP" });
    salesToken = signUserSession({ businessId: bizId, role: "SALESPERSON", fullName: "Sales SP" });
    clerkToken = signUserSession({ businessId: bizId, role: "INVENTORY_CLERK", fullName: "Clerk SP" });
  });

  after(async () => {
    // Clean up isolated test business in dependency order
    const invs = await prisma.invoice.findMany({ where: { businessId: bizId }, select: { id: true } });
    const invIds = invs.map((i) => i.id);
    if (invIds.length) {
      await prisma.invoiceItem.deleteMany({ where: { invoiceId: { in: invIds } } });
      await prisma.payment.deleteMany({ where: { invoiceId: { in: invIds } } });
      await prisma.invoice.deleteMany({ where: { id: { in: invIds } } });
    }
    const jEntries = await prisma.journalEntry.findMany({ where: { businessId: bizId }, select: { id: true } });
    if (jEntries.length) {
      await prisma.journalLine.deleteMany({ where: { journalEntryId: { in: jEntries.map((j) => j.id) } } });
      await prisma.journalEntry.deleteMany({ where: { businessId: bizId } });
    }
    const stocks = await prisma.stockItem.findMany({ where: { businessId: bizId }, select: { id: true } });
    if (stocks.length) {
      await prisma.stockMovement.deleteMany({ where: { stockItemId: { in: stocks.map((s) => s.id) } } });
      await prisma.stockItem.deleteMany({ where: { businessId: bizId } });
    }
    const prods = await prisma.product.findMany({ where: { businessId: bizId }, select: { id: true } });
    if (prods.length) {
      await prisma.productVariant.deleteMany({ where: { productId: { in: prods.map((p) => p.id) } } });
      await prisma.product.deleteMany({ where: { businessId: bizId } });
    }
    await (prisma as any).metalCustodyMovement?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).stockAuditScanItem?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).stockAuditSession?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).bankReconciliationMatch?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).bankStatementLine?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).approvalRequest?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).approvalPolicy?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).customerFollowUp?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).loyaltyPointTransaction?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).catalogueEnquiry?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).shareableCatalogue?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).karigarJobProgressUpdate?.deleteMany?.({ where: { businessId: bizId } });
    await (prisma as any).karigarPortalToken?.deleteMany?.({ where: { businessId: bizId } });
    await prisma.customer.deleteMany({ where: { businessId: bizId } });
    await prisma.account.deleteMany({ where: { businessId: bizId } });
    await (prisma as any).businessSequence.deleteMany({ where: { businessId: bizId } });
    await prisma.businessSubscription.deleteMany({ where: { businessId: bizId } });
    await prisma.business.deleteMany({ where: { id: bizId } });
  });

  it("QA env requires explicit QA_DATABASE_URL and contains no hardcoded Razorpay secrets in source", async () => {
    const fs = await import("node:fs");
    const envSrc = fs.readFileSync("qa/config/env.ts", "utf-8");
    assert.equal(envSrc.includes("rzp_test_"), false, "qa/config/env.ts must not contain hardcoded Razorpay key");
    assert.equal(envSrc.includes("2gl3y"), false, "qa/config/env.ts must not contain hardcoded Razorpay secret");
    assert.equal(envSrc.includes("884219"), false, "qa/config/env.ts must not contain static PIN fallback");

    const prevQa = process.env.QA_DATABASE_URL;
    const prevDb = process.env.DATABASE_URL;
    const prevSkip = process.env.QA_SKIP_ENV_FILES;
    try {
      delete process.env.QA_DATABASE_URL;
      process.env.QA_SKIP_ENV_FILES = "1";
      process.env.DATABASE_URL = "postgresql://should_not_fallback:5432/app";
      assert.throws(() => getQaConfig(), /QA_DATABASE_URL is required/);
    } finally {
      if (prevQa !== undefined) process.env.QA_DATABASE_URL = prevQa;
      else delete process.env.QA_DATABASE_URL;
      if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
      else delete process.env.DATABASE_URL;
      if (prevSkip !== undefined) process.env.QA_SKIP_ENV_FILES = prevSkip;
      else delete process.env.QA_SKIP_ENV_FILES;
    }
  });

  it("enforces inventory permissions, blocks SOLD barcode resurrection, and supports bulk lots", async () => {
    const { POST: stockPost, PATCH: stockPatch } = await import("../src/app/api/stock/route");
    const { POST: invPost } = await import("../src/app/api/invoices/route");

    // 1. SALESPERSON blocked from POST /api/stock
    const salesRes = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: `SP-DENY-${Date.now()}`,
          sku: "SKU-DENY",
          title: "Gold Ring",
          grossWeight: 5,
          netWeight: 5,
        }),
      })
    );
    assert.equal(salesRes.status, 403);

    // 2. INVENTORY_CLERK creates serialized item
    const serBarcode = `SP-SER-${Date.now()}`;
    const clerkRes = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${clerkToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: serBarcode,
          sku: "SKU-SER-1",
          title: "Serialized 22K Ring",
          grossWeight: 10,
          netWeight: 10,
          makingValue: 10,
        }),
      })
    );
    assert.equal(clerkRes.status, 201);

    // 3. Negative weight rejected
    const negRes = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${clerkToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: `SP-NEG-${Date.now()}`,
          sku: "SKU-NEG",
          title: "Negative Ring",
          grossWeight: -5,
          netWeight: -5,
        }),
      })
    );
    assert.equal(negRes.status, 400);

    // 4. Bulk-weight lot creation and replenishment
    const bulkBarcode = `SP-BULK-${Date.now()}`;
    const bulk1 = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${clerkToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: bulkBarcode,
          sku: "SKU-BULK-1",
          title: "Bulk Nosepins",
          grossWeight: 50,
          netWeight: 50,
          stockMode: "bulk_weight",
          pieceCount: 100,
        }),
      })
    );
    assert.equal(bulk1.status, 201);

    const bulk2 = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${clerkToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: bulkBarcode,
          sku: "SKU-BULK-1",
          title: "Bulk Nosepins",
          grossWeight: 25,
          netWeight: 25,
          stockMode: "bulk_weight",
          pieceCount: 50,
        }),
      })
    );
    assert.equal(bulk2.status, 201);
    const bulk2Json = await bulk2.json();
    assert.equal(Number(bulk2Json.item.netWeight), 75);

    // 5. Sell serialized item via POS invoice
    const sellRes = await invPost(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        headers: { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: "SP Buyer",
          customerPhone: "9888877777",
          subtotal: 100000,
          makingTotal: 10000,
          taxableAmount: 100000,
          cgstAmount: 1500,
          sgstAmount: 1500,
          grandTotal: 103000,
          netPayable: 103000,
          totalPaid: 103000,
          balanceDue: 0,
          items: [
            {
              barcode: serBarcode,
              description: "Serialized 22K Ring",
              metal: "GOLD",
              purityKey: "22K",
              grossWeight: 10,
              netWeight: 10,
              metalRate: 9000,
              metalValue: 90000,
              makingCharges: 10000,
              itemSubtotal: 100000,
            },
          ],
          payments: [{ method: "Cash", amount: 103000 }],
        }),
      })
    );
    assert.equal(sellRes.status, 201);

    // 6. Duplicate POST with SOLD barcode must fail with 409 (never resurrect to IN_SHOWCASE)
    const resurrectRes = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: serBarcode,
          sku: "SKU-SER-1",
          title: "Serialized 22K Ring",
          grossWeight: 10,
          netWeight: 10,
        }),
      })
    );
    assert.equal(resurrectRes.status, 409);

    // 7. PATCH SOLD -> IN_SHOWCASE blocked (409); edit_item on SOLD blocked (409)
    const statusBypass = await stockPatch(
      new Request("http://localhost/api/stock", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ barcode: serBarcode, status: "IN_SHOWCASE" }),
      })
    );
    assert.equal(statusBypass.status, 409);

    const editSold = await stockPatch(
      new Request("http://localhost/api/stock", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ barcode: serBarcode, action: "edit_item", netWeight: 12 }),
      })
    );
    assert.equal(editSold.status, 409);
  });

  it("enforces atomic journal rollback on POST /api/invoices when journal posting fails", async () => {
    const { POST: stockPost } = await import("../src/app/api/stock/route");
    const { POST: invPost } = await import("../src/app/api/invoices/route");

    const atomicBarcode = `SP-ATOMIC-${Date.now()}`;
    const stockRes = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: atomicBarcode,
          sku: "SKU-ATOMIC",
          title: "Atomic Test Bangle",
          grossWeight: 10,
          netWeight: 10,
        }),
      })
    );
    assert.equal(stockRes.status, 201);

    const failInvNum = `INV-FAIL-${Date.now()}`;
    const preInvoiceCount = await prisma.invoice.count({ where: { businessId: bizId } });

    const failInv = await invPost(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
          "x-test-force-journal-fail": "1",
        },
        body: JSON.stringify({
          invoiceNumber: failInvNum,
          customerName: "Atomic Fail Buyer",
          customerPhone: "9777766666",
          subtotal: 50000,
          makingTotal: 5000,
          taxableAmount: 50000,
          cgstAmount: 750,
          sgstAmount: 750,
          grandTotal: 51500,
          netPayable: 51500,
          totalPaid: 51500,
          balanceDue: 0,
          items: [
            {
              barcode: atomicBarcode,
              description: "Atomic Test Bangle",
              metal: "GOLD",
              purityKey: "22K",
              grossWeight: 10,
              netWeight: 10,
              metalRate: 4500,
              metalValue: 45000,
              makingCharges: 5000,
              itemSubtotal: 50000,
            },
          ],
          payments: [{ method: "Cash", amount: 51500 }],
        }),
      })
    );
    assert.equal(failInv.status, 500);

    // Verify FULL rollback: no invoice created & stock item remains IN_SHOWCASE
    const postInvoiceCount = await prisma.invoice.count({ where: { businessId: bizId } });
    assert.equal(postInvoiceCount, preInvoiceCount);
    const stockAfter = await prisma.stockItem.findUnique({
      where: { businessId_barcode: { businessId: bizId, barcode: atomicBarcode } },
    });
    assert.equal(stockAfter?.status, "IN_SHOWCASE");
  });

  it("enforces sales return validation, idempotency, and customer balance rules", async () => {
    const { POST: invPost, PATCH: invPatch } = await import("../src/app/api/invoices/route");
    const { POST: stockPost } = await import("../src/app/api/stock/route");
    const { POST: custPost, PATCH: custPatch } = await import("../src/app/api/customers/route");

    const retBarcode = `SP-RET-${Date.now()}`;
    await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          barcode: retBarcode,
          sku: "SKU-RET",
          title: "Returnable Chain",
          grossWeight: 10,
          netWeight: 10,
        }),
      })
    );

    // Create invoice with partial Udhar (balanceDue = 20000)
    const invNum = `INV-SP-${Date.now()}`;
    const custPhone = `96${String(Date.now()).slice(-8)}`;
    const invRes = await invPost(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceNumber: invNum,
          customerName: "Return Customer",
          customerPhone: custPhone,
          subtotal: 50000,
          makingTotal: 5000,
          taxableAmount: 50000,
          cgstAmount: 750,
          sgstAmount: 750,
          grandTotal: 51500,
          netPayable: 51500,
          totalPaid: 31500,
          balanceDue: 20000,
          items: [
            {
              barcode: retBarcode,
              description: "Returnable Chain",
              metal: "GOLD",
              purityKey: "22K",
              grossWeight: 10,
              netWeight: 10,
              metalRate: 4500,
              metalValue: 45000,
              makingCharges: 5000,
              itemSubtotal: 50000,
            },
          ],
          payments: [{ method: "Cash", amount: 31500 }],
        }),
      })
    );
    assert.equal(invRes.status, 201);

    // SALESPERSON blocked from PATCH /api/invoices (403)
    const salesRet = await invPatch(
      new Request("http://localhost/api/invoices", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sales_return",
          creditNoteNumber: `CN-DENY-${Date.now()}`,
          originalInvoiceNumber: invNum,
          returnedItems: [{ barcode: retBarcode }],
          totalRefundAmount: 1000,
        }),
      })
    );
    assert.equal(salesRet.status, 403);

    // Invalid invoice -> 404
    const badInv = await invPatch(
      new Request("http://localhost/api/invoices", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sales_return",
          creditNoteNumber: `CN-404-${Date.now()}`,
          originalInvoiceNumber: "INV-NONEXISTENT-999",
          returnedItems: [{ barcode: retBarcode }],
          totalRefundAmount: 1000,
        }),
      })
    );
    assert.equal(badInv.status, 404);

    // Excessive refund -> 400
    const excessRes = await invPatch(
      new Request("http://localhost/api/invoices", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sales_return",
          creditNoteNumber: `CN-EXCESS-${Date.now()}`,
          originalInvoiceNumber: invNum,
          returnedItems: [{ barcode: retBarcode }],
          totalRefundAmount: 999999,
        }),
      })
    );
    assert.equal(excessRes.status, 400);

    // Valid return -> 200, then duplicate Credit Note -> 409
    const cnNum = `CN-OK-${Date.now()}`;
    const okRet = await invPatch(
      new Request("http://localhost/api/invoices", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sales_return",
          creditNoteNumber: cnNum,
          originalInvoiceNumber: invNum,
          returnedItems: [{ barcode: retBarcode }],
          totalRefundAmount: 31500,
          refundMethod: "Cash",
        }),
      })
    );
    assert.equal(okRet.status, 200);

    const dupRet = await invPatch(
      new Request("http://localhost/api/invoices", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sales_return",
          creditNoteNumber: cnNum,
          originalInvoiceNumber: invNum,
          returnedItems: [{ barcode: retBarcode }],
          totalRefundAmount: 31500,
          refundMethod: "Cash",
        }),
      })
    );
    assert.equal(dupRet.status, 409);

    // Customer balance permissions: SALESPERSON blocked (403); overpayment on collect_udhar rejected (400)
    const cRes = await custPost(
      new Request("http://localhost/api/customers", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "SP Cust", phone: custPhone }),
      })
    );
    assert.equal(cRes.status, 201);
    const cJson = await cRes.json();

    const salesCust = await custPatch(
      new Request("http://localhost/api/customers", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: cJson.customer.id,
          paymentAmount: 1000,
          entryType: "collect_udhar",
        }),
      })
    );
    assert.equal(salesCust.status, 403);

    const overpay = await custPatch(
      new Request("http://localhost/api/customers", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: cJson.customer.id,
          paymentAmount: 999999,
          entryType: "collect_udhar",
        }),
      })
    );
    assert.equal(overpay.status, 400);

    // Reconciliation: every finalized invoice has a balanced JournalEntry
    const finalizedInvoices = await prisma.invoice.findMany({
      where: { businessId: bizId, status: "FINALIZED" },
    });
    assert.ok(finalizedInvoices.length >= 2);
    for (const inv of finalizedInvoices) {
      const je = await prisma.journalEntry.findFirst({
        where: { businessId: bizId, voucherNumber: `VCH-${inv.invoiceNumber}` },
        include: { lines: true },
      });
      assert.ok(je, `Missing balanced JournalEntry for invoice ${inv.invoiceNumber}`);
      const d = je.lines.reduce((s, l) => s + Number(l.debitAmount), 0);
      const c = je.lines.reduce((s, l) => s + Number(l.creditAmount), 0);
      assert.ok(Math.abs(d - c) < 0.01, `Unbalanced journal for ${inv.invoiceNumber}`);
    }

    assert.equal(ROLE_PERMISSIONS.INVENTORY_CLERK.MANAGE_INVENTORY, true);
  });
});
