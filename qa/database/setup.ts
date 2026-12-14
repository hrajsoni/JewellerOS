import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { getQaConfig, QA_IDS, verifyQaDatabaseIdentity } from "../config/env";
import { QA_MERCHANTS, QA_USERS } from "../factories/syntheticData";
import { runQaCleanup } from "./cleanup";

export async function runQaSetup(): Promise<void> {
  await runQaCleanup();
  const cfg = getQaConfig();
  const prisma = new PrismaClient({
    datasources: { db: { url: cfg.databaseUrl } },
  });

  try {
    const dbName = await verifyQaDatabaseIdentity(prisma);
    console.log(`==> [QA Setup] Verified QA database '${dbName}'. Seeding isolated multi-tenant QA environment...`);
    const now = new Date();
    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const in1Year = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
    const expiredDate = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

    // 1. Ensure Commercial Plans exist
    const planSpecs = [
      {
        slug: "trial",
        name: "Free Trial (30 Days)",
        monthlyPrice: 0,
        yearlyPrice: 0,
        trialDays: 30,
        isDefaultTrial: true,
        badge: "30-Day Free Trial",
        sortOrder: 0,
        features: [
          ["module.pos", true, undefined],
          ["module.inventory", true, undefined],
          ["module.customers", true, undefined],
          ["module.accounts", true, undefined],
          ["module.girvi", true, undefined],
          ["module.karigar", true, undefined],
          ["module.wholesale", true, undefined],
          ["module.consignment", true, undefined],
          ["module.advanced_reports", true, undefined],
          ["module.multi_branch", false, undefined],
          ["module.metal_rates", true, undefined],
          ["module.purchases", true, undefined],
          ["limit.staff_seats", true, 5],
          ["limit.monthly_invoices", true, 250],
          ["limit.branches", true, 1],
          ["limit.stock_items", true, 500],
          ["limit.storage_mb", true, 250],
        ] as [string, boolean, number | undefined][],
      },
      {
        slug: "starter",
        name: "Starter Showroom",
        monthlyPrice: 999,
        yearlyPrice: 9999,
        trialDays: 0,
        isDefaultTrial: false,
        badge: "Single Counter",
        sortOrder: 1,
        features: [
          ["module.pos", true, undefined],
          ["module.inventory", true, undefined],
          ["module.customers", true, undefined],
          ["module.accounts", true, undefined],
          ["module.girvi", false, undefined],
          ["module.karigar", false, undefined],
          ["module.wholesale", false, undefined],
          ["module.consignment", false, undefined],
          ["module.advanced_reports", false, undefined],
          ["module.multi_branch", false, undefined],
          ["module.metal_rates", true, undefined],
          ["module.purchases", true, undefined],
          ["limit.staff_seats", true, 3],
          ["limit.monthly_invoices", true, 300],
          ["limit.branches", true, 1],
          ["limit.stock_items", true, 1000],
          ["limit.storage_mb", true, 500],
        ] as [string, boolean, number | undefined][],
      },
      {
        slug: "growth",
        name: "Growth Showroom",
        monthlyPrice: 2499,
        yearlyPrice: 24999,
        trialDays: 0,
        isDefaultTrial: false,
        badge: "Most Popular",
        sortOrder: 2,
        features: [
          ["module.pos", true, undefined],
          ["module.inventory", true, undefined],
          ["module.customers", true, undefined],
          ["module.accounts", true, undefined],
          ["module.girvi", true, undefined],
          ["module.karigar", true, undefined],
          ["module.wholesale", true, undefined],
          ["module.consignment", true, undefined],
          ["module.advanced_reports", true, undefined],
          ["module.multi_branch", true, undefined],
          ["module.metal_rates", true, undefined],
          ["module.purchases", true, undefined],
          ["limit.staff_seats", true, 10],
          ["limit.monthly_invoices", true, 2000],
          ["limit.branches", true, 3],
          ["limit.stock_items", true, 5000],
          ["limit.storage_mb", true, 5120],
        ] as [string, boolean, number | undefined][],
      },
      {
        slug: "enterprise",
        name: "Enterprise Heritage",
        monthlyPrice: 5999,
        yearlyPrice: 59999,
        trialDays: 0,
        isDefaultTrial: false,
        badge: "Unlimited Chain",
        sortOrder: 3,
        features: [
          ["module.pos", true, undefined],
          ["module.inventory", true, undefined],
          ["module.customers", true, undefined],
          ["module.accounts", true, undefined],
          ["module.girvi", true, undefined],
          ["module.karigar", true, undefined],
          ["module.wholesale", true, undefined],
          ["module.consignment", true, undefined],
          ["module.advanced_reports", true, undefined],
          ["module.multi_branch", true, undefined],
          ["module.metal_rates", true, undefined],
          ["module.purchases", true, undefined],
          ["limit.staff_seats", true, 100],
          ["limit.monthly_invoices", true, 100000],
          ["limit.branches", true, 25],
          ["limit.stock_items", true, 100000],
          ["limit.storage_mb", true, 51200],
        ] as [string, boolean, number | undefined][],
      },
    ];

    const planMap = new Map<string, string>();
    for (const ps of planSpecs) {
      const plan = await prisma.plan.upsert({
        where: { slug: ps.slug },
        update: { name: ps.name, trialDays: ps.trialDays, badge: ps.badge, isPublished: true, isArchived: false },
        create: {
          name: ps.name,
          slug: ps.slug,
          description: `QA verified ${ps.name}`,
          monthlyPrice: ps.monthlyPrice,
          yearlyPrice: ps.yearlyPrice,
          trialDays: ps.trialDays,
          badge: ps.badge,
          sortOrder: ps.sortOrder,
          isPublished: true,
          isArchived: false,
        },
      });
      planMap.set(ps.slug, plan.id);
      for (const [featureKey, enabled, limitValue] of ps.features) {
        await prisma.planEntitlement.upsert({
          where: { planId_featureKey: { planId: plan.id, featureKey } },
          update: { enabled, limitValue: limitValue ?? null },
          create: {
            planId: plan.id,
            featureKey,
            enabled,
            limitValue: limitValue ?? null,
          },
        });
      }
    }

    // 2. Seed Platform Admins & Test Promo Code
    const adminHash = await bcrypt.hash(cfg.adminPassword, 10);
    await prisma.platformAdmin.upsert({
      where: { email: cfg.adminEmail },
      update: { passwordHash: adminHash, role: "SUPER_ADMIN", isActive: true },
      create: {
        id: QA_IDS.ADMIN_SUPER_ID,
        name: "QA Super Admin",
        email: cfg.adminEmail,
        passwordHash: adminHash,
        role: "SUPER_ADMIN",
        isActive: true,
      },
    });
    await prisma.platformAdmin.upsert({
      where: { email: "qa-support@jewelbill.qa" },
      update: { passwordHash: adminHash, role: "SUPPORT", isActive: true },
      create: {
        id: QA_IDS.ADMIN_SUPPORT_ID,
        name: "QA Support Agent",
        email: "qa-support@jewelbill.qa",
        passwordHash: adminHash,
        role: "SUPPORT",
        isActive: true,
      },
    });
    await prisma.platformAdmin.upsert({
      where: { email: "qa-billing@jewelbill.qa" },
      update: { passwordHash: adminHash, role: "BILLING_OPS", isActive: true },
      create: {
        id: QA_IDS.ADMIN_BILLING_ID,
        name: "QA Billing Ops",
        email: "qa-billing@jewelbill.qa",
        passwordHash: adminHash,
        role: "BILLING_OPS",
        isActive: true,
      },
    });

    await prisma.promoCode.upsert({
      where: { code: "QA20TEST" },
      update: { isActive: true, discountValue: 20, maxUses: 1000 },
      create: {
        id: "qa_promo_20",
        code: "QA20TEST",
        description: "QA 20% Off Promo",
        discountType: "PERCENTAGE",
        discountValue: 20,
        maxDiscount: 5000,
        minOrderValue: 500,
        maxUses: 1000,
        isActive: true,
      },
    });

    // 3. Seed Isolated Merchants A, B, C, Suspended, Expired
    const pinHash = await bcrypt.hash(cfg.testPin, 10);

    for (const m of Object.values(QA_MERCHANTS)) {
      await prisma.business.upsert({
        where: { id: m.businessId },
        update: {
          name: m.name,
          gstin: m.gstin,
          phone: m.phone,
          email: m.email,
          city: m.city,
          state: m.state,
        },
        create: {
          id: m.businessId,
          name: m.name,
          legalEntityName: `${m.name} Pvt Ltd`,
          gstin: m.gstin,
          phone: m.phone,
          email: m.email,
          address: `QA Sarafa Bazar, ${m.city}`,
          city: m.city,
          state: m.state,
          pincode: "302003",
        },
      });

      await prisma.branch.upsert({
        where: { id: m.branchId },
        update: { name: `${m.city} Main Vault` },
        create: {
          id: m.branchId,
          businessId: m.businessId,
          name: `${m.city} Main Vault`,
          code: "MAIN",
          isMainVault: true,
          address: `QA Sarafa Bazar, ${m.city}`,
        },
      });

      await prisma.showroomMasterSettings.upsert({
        where: { businessId: m.businessId },
        update: {},
        create: {
          businessId: m.businessId,
          showroomName: m.name,
          gstin: m.gstin,
          contactPhones: [m.phone],
          email: m.email,
          addressLine1: `QA Sarafa Bazar, ${m.city}`,
          city: m.city,
          state: m.state,
          pincode: "302003",
        },
      });

      await prisma.metalRate.upsert({
        where: { id: `qa_rate_${m.businessId}` },
        update: { sellingRate: 150000, purchaseRate: 147000 },
        create: {
          id: `qa_rate_${m.businessId}`,
          businessId: m.businessId,
          metal: "GOLD",
          purityKey: "24K",
          purityPercent: 0.999,
          sellingRate: 150000,
          purchaseRate: 147000,
          source: "QA_SEED",
        },
      });

      // Default Chart of Accounts (includes canonical invoice/girvi/karigar posting codes)
      const coa: Array<{ code: string; name: string; type: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE"; bal: number }> = [
        { code: "1010", name: "Counter Cash Drawer", type: "ASSET", bal: 50000 },
        { code: "1020", name: "Showroom Bank Current", type: "ASSET", bal: 250000 },
        { code: "1030", name: "UPI / Digital Merchant", type: "ASSET", bal: 40000 },
        { code: "1040", name: "Fine Bullion & Old Gold Safe", type: "ASSET", bal: 0 },
        { code: "1050", name: "Customer Credit Receivables", type: "ASSET", bal: 0 },
        { code: "1060", name: "Girvi Loan Book (Pawn Receivables)", type: "ASSET", bal: 0 },
        { code: "1110", name: "Customer Udhar Receivables", type: "ASSET", bal: 0 },
        { code: "1210", name: "Gold & Silver Stock", type: "ASSET", bal: 500000 },
        { code: "2010", name: "Bullion Supplier Payables", type: "LIABILITY", bal: 0 },
        { code: "2020", name: "Karigar Labour & Making Due", type: "LIABILITY", bal: 0 },
        { code: "2030", name: "Customer Booking Advances", type: "LIABILITY", bal: 0 },
        { code: "2040", name: "GST Output Payable Pool", type: "LIABILITY", bal: 0 },
        { code: "2050", name: "Customer Credit Notes Payable", type: "LIABILITY", bal: 0 },
        { code: "2210", name: "Output GST Liability", type: "LIABILITY", bal: 0 },
        { code: "2910", name: "Owner's Capital / Equity", type: "EQUITY", bal: 300000 },
        { code: "3010", name: "Retail Jewellery Sales Revenue", type: "REVENUE", bal: 0 },
        { code: "3020", name: "Making Charges Income (Ghadai)", type: "REVENUE", bal: 0 },
        { code: "3030", name: "Girvi Loan Interest Income", type: "REVENUE", bal: 0 },
        { code: "4010", name: "Ornament Sales Revenue", type: "REVENUE", bal: 0 },
        { code: "5010", name: "Showroom Petty Expenses", type: "EXPENSE", bal: 0 },
      ];
      await prisma.account.createMany({
        data: coa.map((acc) => ({
          id: `qa_acc_${m.businessId}_${acc.code}`,
          businessId: m.businessId,
          code: acc.code,
          name: acc.name,
          type: acc.type,
          currentBalance: acc.bal,
        })),
        skipDuplicates: true,
      });

      // Subscription record matching desired lifecycle state
      const planId = planMap.get(m.planSlug) || planMap.get("trial")!;
      await prisma.businessSubscription.upsert({
        where: { id: `qa_sub_${m.businessId}` },
        update: {
          planId,
          status: m.subscriptionStatus,
          trialEndsAt: m.subscriptionStatus === "EXPIRED" ? expiredDate : in30Days,
          currentPeriodEnd: m.subscriptionStatus === "EXPIRED" ? expiredDate : in1Year,
        },
        create: {
          id: `qa_sub_${m.businessId}`,
          businessId: m.businessId,
          planId,
          status: m.subscriptionStatus,
          billingInterval: m.planSlug === "trial" ? "MONTHLY" : "YEARLY",
          agreedPrice: 0,
          trialEndsAt: m.subscriptionStatus === "EXPIRED" ? expiredDate : in30Days,
          currentPeriodStart: now,
          currentPeriodEnd: m.subscriptionStatus === "EXPIRED" ? expiredDate : in1Year,
        },
      });
    }

    // 4. Upsert all QA Persona Users
    for (const u of QA_USERS) {
      await prisma.user.upsert({
        where: { email: u.email },
        update: {
          businessId: u.businessId,
          branchId: u.branchId,
          fullName: u.fullName,
          role: u.role,
          isActive: u.isActive,
          passwordHash: pinHash,
        },
        create: {
          id: u.id,
          businessId: u.businessId,
          branchId: u.branchId,
          fullName: u.fullName,
          email: u.email,
          phone: u.phone,
          passwordHash: pinHash,
          role: u.role,
          isActive: u.isActive,
          emailVerified: true,
        },
      });
    }

    // 5. Seed Isolated Operational Assets for Merchant A & Merchant B
    const assetPairs = [
      {
        bizId: QA_IDS.MERCHANT_A_ID,
        branchId: QA_IDS.BRANCH_A_MAIN_ID,
        prodId: "qa_prod_a_1",
        stockId: "qa_stock_a_1",
        barcode: "JB-QA-A001",
        sku: "QA-A-RING-001",
        itemName: "QA Merchant A Royal 22K Gold Ring",
        custId: "qa_cust_a_1",
        custName: "QA Customer Alpha",
        custPhone: "+919111110001",
        supId: "qa_sup_a_1",
        supName: "QA Bullion Supplier A",
        karId: "qa_kar_a_1",
        karName: "QA Master Karigar A",
        girviId: "qa_girvi_a_1",
        mediaId: "qa_media_a_1",
      },
      {
        bizId: QA_IDS.MERCHANT_B_ID,
        branchId: QA_IDS.BRANCH_B_MAIN_ID,
        prodId: "qa_prod_b_1",
        stockId: "qa_stock_b_1",
        barcode: "JB-QA-B001",
        sku: "QA-B-NECK-001",
        itemName: "QA Merchant B Secret 22K Necklace",
        custId: "qa_cust_b_1",
        custName: "QA Customer Beta Secret",
        custPhone: "+919222220001",
        supId: "qa_sup_b_1",
        supName: "QA Bullion Supplier B Secret",
        karId: "qa_kar_b_1",
        karName: "QA Master Karigar B Secret",
        girviId: "qa_girvi_b_1",
        mediaId: "qa_media_b_1",
      },
    ];

    for (const pair of assetPairs) {
      await prisma.product.upsert({
        where: { id: pair.prodId },
        update: { name: pair.itemName },
        create: {
          id: pair.prodId,
          businessId: pair.bizId,
          productCode: pair.sku,
          name: pair.itemName,
          category: "Rings",
          metal: "GOLD",
          defaultPurity: "22K",
          makingType: "PERCENTAGE",
          standardMaking: 12,
        },
      });

      await prisma.stockItem.upsert({
        where: { id: pair.stockId },
        update: { status: "IN_SHOWCASE", grossWeight: 10.0, netWeight: 10.0 },
        create: {
          id: pair.stockId,
          businessId: pair.bizId,
          branchId: pair.branchId,
          productId: pair.prodId,
          sku: pair.sku,
          barcode: pair.barcode,
          title: pair.itemName,
          metal: "GOLD",
          huid: "QAHU01",
          grossWeight: 10.0,
          stoneWeight: 0,
          netWeight: 10.0,
          fineGoldEq: 9.167,
          purityKey: "22K",
          makingType: "PERCENTAGE",
          makingValue: 12,
          acquisitionCost: 135000,
          status: "IN_SHOWCASE",
          trayLocation: "QA Showcase Tray #1",
        },
      });

      await prisma.customer.upsert({
        where: { id: pair.custId },
        update: { name: pair.custName, outstandingDue: 5000 },
        create: {
          id: pair.custId,
          businessId: pair.bizId,
          name: pair.custName,
          phone: pair.custPhone,
          city: "Jaipur",
          outstandingDue: 5000,
        },
      });

      await prisma.supplier.upsert({
        where: { id: pair.supId },
        update: { name: pair.supName, outstandingDue: 25000 },
        create: {
          id: pair.supId,
          businessId: pair.bizId,
          name: pair.supName,
          contactPerson: "QA Contact",
          phone: pair.custPhone,
          city: "Mumbai",
          outstandingDue: 25000,
        },
      });

      await prisma.karigar.upsert({
        where: { id: pair.karId },
        update: { name: pair.karName, pureGoldBalanceGrams: 15.0 },
        create: {
          id: pair.karId,
          businessId: pair.bizId,
          name: pair.karName,
          phone: pair.custPhone,
          workshopCity: "Jaipur",
          specialty: "Handmade 22K",
          pureGoldBalanceGrams: 15.0,
          labourBalanceDue: 3000,
        },
      });

      await prisma.girviLoan.upsert({
        where: { id: pair.girviId },
        update: { status: "ACTIVE", principalAmount: 50000 },
        create: {
          id: pair.girviId,
          businessId: pair.bizId,
          loanNumber: `GRV-${pair.bizId.toUpperCase()}`,
          packetNumber: `PKT-${pair.bizId.toUpperCase()}`,
          safeLocation: "Vault Safe A",
          customerName: pair.custName,
          customerPhone: pair.custPhone,
          principalAmount: 50000,
          monthlyInterestRate: 1.5,
          startDate: now,
          dueDate: in30Days,
          status: "ACTIVE",
        },
      });

      await prisma.mediaAsset.upsert({
        where: { id: pair.mediaId },
        update: { fileSize: 102400 },
        create: {
          id: pair.mediaId,
          businessId: pair.bizId,
          productId: pair.prodId,
          stockItemId: pair.stockId,
          mediaType: "PIECE_PHOTO",
          storageKey: `business/${pair.bizId}/stock/${pair.stockId}.jpg`,
          fileName: `${pair.stockId}.jpg`,
          mimeType: "image/jpeg",
          fileSize: 102400,
        },
      });
    }

    console.log("==> [QA Setup] Seeded 5 tenants (A, B, C, Suspended, Expired), 12 staff users, 3 admin roles, and operational assets.");
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runQaSetup().catch((err) => {
    console.error("[QA Setup Error]", err);
    process.exit(1);
  });
}
