import { PrismaClient } from "@prisma/client";
import { getQaConfig, verifyQaDatabaseIdentity } from "../config/env";
import { QA_MERCHANTS } from "../factories/syntheticData";

export async function runQaCleanup(): Promise<void> {
  const cfg = getQaConfig();
  const prisma = new PrismaClient({
    datasources: { db: { url: cfg.databaseUrl } },
  });

  try {
    await verifyQaDatabaseIdentity(prisma);
    console.log("==> [QA Cleanup] Removing ONLY deterministic qa_* and @jewelbill.qa test records...");

    // Find all QA businesses (deterministic + any registered during E2E journeys)
    const qaBusinesses = await prisma.business.findMany({
      where: {
        OR: [
          { id: { in: Object.values(QA_MERCHANTS).map((m) => m.businessId) } },
          { email: { endsWith: "@jewelbill.qa" } },
          { name: { startsWith: "QA " } },
        ],
      },
      select: { id: true },
    });

    const bizIds = qaBusinesses.map((b) => b.id);

    if (bizIds.length > 0) {
      // Child-first surgical delete scoped strictly by bizIds
      const invoices = await prisma.invoice.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      const invIds = invoices.map((i) => i.id);
      if (invIds.length > 0) {
        await prisma.payment.deleteMany({ where: { invoiceId: { in: invIds } } });
        await prisma.invoiceItem.deleteMany({ where: { invoiceId: { in: invIds } } });
        await prisma.invoice.deleteMany({ where: { id: { in: invIds } } });
      }

      const stocks = await prisma.stockItem.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      const stockIds = stocks.map((s) => s.id);
      if (stockIds.length > 0) {
        await prisma.stockMovement.deleteMany({ where: { stockItemId: { in: stockIds } } });
      }
      await prisma.mediaAsset.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.stockItem.deleteMany({ where: { businessId: { in: bizIds } } });

      const products = await prisma.product.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      const prodIds = products.map((p) => p.id);
      if (prodIds.length > 0) {
        await prisma.productVariant.deleteMany({ where: { productId: { in: prodIds } } });
        await prisma.product.deleteMany({ where: { id: { in: prodIds } } });
      }

      const journals = await prisma.journalEntry.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      const jIds = journals.map((j) => j.id);
      if (jIds.length > 0) {
        await prisma.journalLine.deleteMany({ where: { journalEntryId: { in: jIds } } });
        await prisma.journalEntry.deleteMany({ where: { id: { in: jIds } } });
      }

      await prisma.account.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.shopExpense.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.dailyCashClosing.deleteMany({ where: { businessId: { in: bizIds } } });

      const girvis = await prisma.girviLoan.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      if (girvis.length > 0) {
        await prisma.pledgedOrnament.deleteMany({ where: { girviLoanId: { in: girvis.map((g) => g.id) } } });
        await prisma.girviLoan.deleteMany({ where: { businessId: { in: bizIds } } });
      }

      const karigars = await prisma.karigar.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      if (karigars.length > 0) {
        await prisma.karigarTransaction.deleteMany({ where: { karigarId: { in: karigars.map((k) => k.id) } } });
      }
      await prisma.jobCard.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.karigar.deleteMany({ where: { businessId: { in: bizIds } } });

      const purchases = await prisma.purchaseInvoice.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      if (purchases.length > 0) {
        await prisma.purchaseItem.deleteMany({ where: { purchaseInvoiceId: { in: purchases.map((p) => p.id) } } });
        await prisma.purchaseInvoice.deleteMany({ where: { businessId: { in: bizIds } } });
      }
      await prisma.supplierPayment.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.supplier.deleteMany({ where: { businessId: { in: bizIds } } });

      const memos = await prisma.consignmentMemo.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      if (memos.length > 0) {
        await prisma.consignmentMemoItem.deleteMany({ where: { memoId: { in: memos.map((m) => m.id) } } });
        await prisma.consignmentMemo.deleteMany({ where: { businessId: { in: bizIds } } });
      }
      await prisma.b2BPartner.deleteMany({ where: { businessId: { in: bizIds } } });
      await (prisma as any).servicePayment?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await prisma.repairJob.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.customBookingOrder.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.staffPayment.deleteMany({ where: { businessId: { in: bizIds } } });
      await (prisma as any).staffSalaryPeriod?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await prisma.staffMember.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.customer.deleteMany({ where: { businessId: { in: bizIds } } });

      await (prisma as any).karigarJobProgressUpdate?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).karigarPortalToken?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).catalogueEnquiry?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).shareableCatalogue?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).loyaltyPointTransaction?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).customerFollowUp?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).bankReconciliationMatch?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).bankStatementLine?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).approvalRequest?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).approvalPolicy?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).stockAuditScanItem?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).stockAuditSession?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).metalCustodyMovement?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await (prisma as any).businessSequence?.deleteMany?.({ where: { businessId: { in: bizIds } } }).catch(() => {});
      await prisma.offlineOutboxMutation.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.platformOutboxEvent.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.barcodeTag.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.metalRate.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.showroomMasterSettings.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.entitlementOverride.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.usageCounter.deleteMany({ where: { businessId: { in: bizIds } } });

      const subs = await prisma.businessSubscription.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      if (subs.length > 0) {
        const subIds = subs.map((s) => s.id);
        await prisma.subscriptionPayment.deleteMany({ where: { subscriptionId: { in: subIds } } });
        await prisma.subscriptionAddon.deleteMany({ where: { subscriptionId: { in: subIds } } });
        await prisma.subscriptionEvent.deleteMany({ where: { subscriptionId: { in: subIds } } });
        await prisma.businessSubscription.deleteMany({ where: { id: { in: subIds } } });
      }

      const qaUsers = await prisma.user.findMany({ where: { businessId: { in: bizIds } }, select: { id: true } });
      if (qaUsers.length > 0) {
        await prisma.auditLog.deleteMany({ where: { userId: { in: qaUsers.map((u) => u.id) } } });
        await prisma.user.deleteMany({ where: { id: { in: qaUsers.map((u) => u.id) } } });
      }

      await prisma.branch.deleteMany({ where: { businessId: { in: bizIds } } });
      await prisma.business.deleteMany({ where: { id: { in: bizIds } } });
    }

    await prisma.promoCode.deleteMany({ where: { code: "QA20TEST" } });
    await prisma.platformAdmin.deleteMany({ where: { email: { endsWith: "@jewelbill.qa" } } });
    await prisma.otpChallenge.deleteMany({ where: { target: { endsWith: "@jewelbill.qa" } } });

    console.log(`==> [QA Cleanup] Cleaned ${bizIds.length} QA test business(es) cleanly.`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runQaCleanup().catch((err) => {
    console.error("[QA Cleanup Error]", err);
    process.exit(1);
  });
}
