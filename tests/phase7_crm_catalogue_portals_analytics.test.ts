import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  adjustLoyaltyPointsInTx,
  classifyCustomerSegment,
  findDuplicateCustomersInTx,
  getCustomerTimelineInTx,
  getUpcomingOccasionsInTx,
  mergeDuplicateCustomersInTx,
} from "../src/lib/crm/customerCrmService";
import {
  createShareableCatalogueInTx,
  resolvePublicCatalogueInTx,
  revokeShareableCatalogueInTx,
  submitCatalogueEnquiryInTx,
} from "../src/lib/catalogue/shareService";
import {
  getPublicRepairStatusInTx,
  issueKarigarPortalTokenInTx,
  issueRepairTrackingTokenInTx,
  resolveKarigarPortalSessionInTx,
  submitKarigarPortalProgressInTx,
} from "../src/lib/portals/externalPortalService";
import {
  computeDemandAnalyticsInTx,
  exportDemandAnalyticsCsv,
} from "../src/lib/reports/demandAnalyticsService";

describe("Phase 7A: Customer CRM & Loyalty", () => {
  it("builds customer 360 timeline, respects occasion marketing consent, prevents over-redemption, and safely merges duplicate profiles", async () => {
    let seq = 1;
    const customers: any[] = [
      {
        id: "c-1",
        businessId: "biz-1",
        name: "Sunita Sharma",
        phone: "+91 9876543210",
        totalPurchased: 280000,
        outstandingDue: 5000,
        loyaltyPoints: 500,
        birthDate: new Date("1990-12-28T00:00:00Z"),
        marketingConsent: true,
        isMerged: false,
      },
      {
        id: "c-2",
        businessId: "biz-1",
        name: "Sunita S",
        phone: "9876543210",
        totalPurchased: 20000,
        outstandingDue: 1000,
        loyaltyPoints: 100,
        anniversaryDate: new Date("2018-12-29T00:00:00Z"),
        marketingConsent: false,
        isMerged: false,
      },
    ];
    const invoices = [
      { id: "inv-1", businessId: "biz-1", customerId: "c-1", invoiceNumber: "INV-1", invoiceDate: new Date("2026-12-20T10:00:00Z"), grandTotal: 280000, balanceDue: 5000, status: "FINALIZED" },
      { id: "inv-2", businessId: "biz-1", customerId: "c-2", invoiceNumber: "INV-2", invoiceDate: new Date("2026-12-21T10:00:00Z"), grandTotal: 20000, balanceDue: 1000, status: "FINALIZED" },
    ];
    const loyaltyTxns: any[] = [];
    const followUps: any[] = [];

    const tx: any = {
      customer: {
        findFirst: async ({ where }: any) =>
          customers.find((c) => c.id === where.id && c.businessId === where.businessId && (where.isMerged === undefined || c.isMerged === where.isMerged)) || null,
        findMany: async ({ where }: any) =>
          customers.filter((c) => c.businessId === where.businessId && !c.isMerged),
        update: async ({ where, data }: any) => {
          const idx = customers.findIndex((c) => c.id === where.id);
          customers[idx] = { ...customers[idx], ...data };
          return customers[idx];
        },
      },
      invoice: {
        findMany: async ({ where }: any) => invoices.filter((i) => i.customerId === where.customerId),
        updateMany: async ({ where, data }: any) => {
          invoices.forEach((i) => {
            if (i.customerId === where.customerId) i.customerId = data.customerId;
          });
        },
      },
      loyaltyPointTransaction: {
        findMany: async ({ where }: any) => loyaltyTxns.filter((l) => l.customerId === where.customerId),
        create: async ({ data }: any) => {
          const r = { id: `lp-${seq++}`, createdAt: new Date(), ...data };
          loyaltyTxns.push(r);
          return r;
        },
        updateMany: async ({ where, data }: any) => {
          loyaltyTxns.forEach((l) => {
            if (l.customerId === where.customerId) l.customerId = data.customerId;
          });
        },
      },
      customerFollowUp: {
        findMany: async () => followUps,
        updateMany: async () => {},
      },
      repairJob: { findMany: async () => [], updateMany: async () => {} },
      customBookingOrder: { findMany: async () => [], updateMany: async () => {} },
      girviLoan: { findMany: async () => [], updateMany: async () => {} },
      auditLog: { create: async () => ({}) },
    };

    assert.equal(classifyCustomerSegment({ totalPurchased: 280000, invoiceCount: 1 }), "VIP_BRIDAL");

    const occasions = await getUpcomingOccasionsInTx(tx, "biz-1", {
      daysAhead: 15,
      now: new Date("2026-12-23T00:00:00Z"),
    });
    assert.equal(occasions.length, 2);
    assert.equal(occasions.find((o) => o.customerId === "c-1")?.eligibleForCampaign, true);
    assert.equal(occasions.find((o) => o.customerId === "c-2")?.eligibleForCampaign, false);

    // Reject redeeming more points than owned
    await assert.rejects(
      () =>
        adjustLoyaltyPointsInTx(tx, {
          businessId: "biz-1",
          customerId: "c-1",
          deltaPoints: 999,
          txnType: "REDEEM",
        }),
      /Insufficient loyalty points/i
    );

    const dups = await findDuplicateCustomersInTx(tx, "biz-1");
    assert.equal(dups.length, 1);

    // Block SALESPERSON from merging
    await assert.rejects(
      () =>
        mergeDuplicateCustomersInTx(tx, {
          businessId: "biz-1",
          primaryCustomerId: "c-1",
          duplicateCustomerId: "c-2",
          actorRole: "SALESPERSON",
        }),
      /Forbidden/i
    );

    const merged = await mergeDuplicateCustomersInTx(tx, {
      businessId: "biz-1",
      primaryCustomerId: "c-1",
      duplicateCustomerId: "c-2",
      actorRole: "OWNER",
    });
    assert.equal(Number(merged.totalPurchased), 300000);
    assert.equal(merged.loyaltyPoints, 600);

    const timeline = await getCustomerTimelineInTx(tx, "biz-1", "c-1");
    assert.equal(timeline.timeline.length, 2);
  });
});

describe("Phase 7B & 7C: Shareable Catalogue, Repair Tracker & Karigar Portal", () => {
  it("redacts acquisition cost/margin from shared catalogues and enforces revocation/expiry", async () => {
    const stockItems = [
      {
        id: "stk-1",
        businessId: "biz-1",
        sku: "NECK-22K-01",
        title: "Bridal Haar",
        metal: "GOLD",
        purityKey: "22K",
        grossWeight: 52,
        netWeight: 50,
        makingType: "PERCENTAGE",
        makingValue: 12,
        acquisitionCost: 310000,
        status: "IN_SHOWCASE",
        product: { category: "Necklaces" },
      },
    ];
    const catalogues: any[] = [];
    const enquiries: any[] = [];

    const tx: any = {
      stockItem: {
        findMany: async ({ where }: any) =>
          stockItems.filter(
            (s) => s.businessId === where.businessId && (!where.id?.in || where.id.in.includes(s.id))
          ),
      },
      metalRate: {
        findMany: async () => [{ metal: "GOLD", purityKey: "24K", sellingRate: 80000 }],
      },
      shareableCatalogue: {
        create: async ({ data }: any) => {
          const row = { id: "cat-1", viewCount: 0, ...data };
          catalogues.push(row);
          return row;
        },
        findFirst: async ({ where }: any) =>
          catalogues.find(
            (c) =>
              (!where.tokenHash || c.tokenHash === where.tokenHash) &&
              (!where.id || c.id === where.id) &&
              (!where.businessId || c.businessId === where.businessId)
          ) || null,
        update: async ({ where, data }: any) => {
          const idx = catalogues.findIndex((c) => c.id === where.id);
          if (data.viewCount?.increment) catalogues[idx].viewCount += data.viewCount.increment;
          else catalogues[idx] = { ...catalogues[idx], ...data };
          return catalogues[idx];
        },
      },
      catalogueEnquiry: {
        create: async ({ data }: any) => {
          const row = { id: "enq-1", ...data };
          enquiries.push(row);
          return row;
        },
      },
    };

    // Foreign stock rejected
    await assert.rejects(
      () =>
        createShareableCatalogueInTx(tx, {
          businessId: "biz-1",
          title: "Evil Share",
          itemIds: ["foreign-stock-99"],
        }),
      /Cross-tenant/i
    );

    const { catalogue, shareToken } = await createShareableCatalogueInTx(tx, {
      businessId: "biz-1",
      title: "Festive Haar",
      itemIds: ["stk-1"],
      showPrices: true,
      expiresInDays: 7,
    });

    const resolved = await resolvePublicCatalogueInTx(tx, shareToken);
    assert.equal(resolved.items.length, 1);
    assert.equal("acquisitionCost" in resolved.items[0], false);
    assert.ok(resolved.items[0].estimatedPriceInr! > 0);

    await submitCatalogueEnquiryInTx(tx, {
      rawToken: shareToken,
      stockItemId: "stk-1",
      customerName: "Priya",
      customerPhone: "9988776655",
      message: "Need tomorrow",
    });
    assert.equal(enquiries.length, 1);

    // Revocation immediately blocks access
    await revokeShareableCatalogueInTx(tx, { businessId: "biz-1", catalogueId: catalogue.id });
    await assert.rejects(() => resolvePublicCatalogueInTx(tx, shareToken), /revoked/i);
  });

  it("isolates repair tracking and Karigar portal strictly to authorized artisan job cards", async () => {
    const repairs = [
      {
        id: "rep-1",
        businessId: "biz-1",
        repairNumber: "REP-001",
        ornamentName: "Kangan Polish",
        customerName: "Anita Verma",
        customerPhone: "9876501234",
        intakeGrossWeight: 22.5,
        estimatedCost: 1200,
        advancePaid: 500,
        status: "with_karigar",
        trackingTokenHash: null as string | null,
        business: { name: "Sandhya Jewellers", city: "Jaipur", phone: "1410000000" },
      },
    ];
    const karigars = [
      { id: "kar-1", businessId: "biz-1", name: "Master Imran", workshopCity: "Jaipur", specialty: "Kundan", pureGoldBalanceGrams: 18, pureSilverBalance: 0 },
    ];
    const jobCards = [
      { id: "jc-1", businessId: "biz-1", karigarId: "kar-1", jobNumber: "JC-1", title: "Haar", metal: "GOLD", targetPurity: "22K", issuedFineWeightGrams: 18, expectedNetWeightGrams: 20, status: "created" },
      { id: "jc-other", businessId: "biz-1", karigarId: "kar-2", jobNumber: "JC-2", title: "Other Artisan Job" },
    ];
    const tokens: any[] = [];
    const updates: any[] = [];

    const tx: any = {
      repairJob: {
        findFirst: async ({ where }: any) =>
          repairs.find(
            (r) =>
              (!where.id || r.id === where.id) &&
              (!where.businessId || r.businessId === where.businessId) &&
              (!where.trackingTokenHash || r.trackingTokenHash === where.trackingTokenHash)
          ) || null,
        update: async ({ where, data }: any) => {
          const idx = repairs.findIndex((r) => r.id === where.id);
          repairs[idx] = { ...repairs[idx], ...data };
          return repairs[idx];
        },
      },
      karigar: {
        findFirst: async ({ where }: any) =>
          karigars.find((k) => k.id === where.id && k.businessId === where.businessId) || null,
      },
      karigarPortalToken: {
        create: async ({ data }: any) => {
          const r = { id: "kt-1", isRevoked: false, ...data };
          tokens.push(r);
          return r;
        },
        findFirst: async ({ where }: any) =>
          tokens.find((t) => t.tokenHash === where.tokenHash) || null,
      },
      jobCard: {
        findMany: async ({ where }: any) =>
          jobCards.filter((j) => j.businessId === where.businessId && j.karigarId === where.karigarId),
        findFirst: async ({ where }: any) =>
          jobCards.find(
            (j) =>
              j.id === where.id &&
              j.businessId === where.businessId &&
              j.karigarId === where.karigarId
          ) || null,
        update: async ({ where, data }: any) => {
          const idx = jobCards.findIndex((j) => j.id === where.id);
          jobCards[idx] = { ...jobCards[idx], ...data };
          return jobCards[idx];
        },
      },
      karigarJobProgressUpdate: {
        findMany: async () => updates,
        create: async ({ data }: any) => {
          const r = { id: "kpu-1", ...data };
          updates.push(r);
          return r;
        },
      },
    };

    const { trackingToken } = await issueRepairTrackingTokenInTx(tx, {
      businessId: "biz-1",
      repairJobId: "rep-1",
    });
    const pubRepair = await getPublicRepairStatusInTx(tx, trackingToken);
    assert.equal(pubRepair.customerFirstName, "Anita");
    assert.ok(pubRepair.maskedPhone.endsWith("1234"));
    assert.ok(!pubRepair.maskedPhone.includes("98765"));

    const { portalToken } = await issueKarigarPortalTokenInTx(tx, {
      businessId: "biz-1",
      karigarId: "kar-1",
    });
    const session = await resolveKarigarPortalSessionInTx(tx, portalToken);
    assert.equal(session.jobCards.length, 1);

    // Reject updating another karigar's job card
    await assert.rejects(
      () =>
        submitKarigarPortalProgressInTx(tx, {
          rawToken: portalToken,
          jobCardId: "jc-other",
          stage: "casting",
        }),
      /Forbidden/i
    );

    await submitKarigarPortalProgressInTx(tx, {
      rawToken: portalToken,
      jobCardId: "jc-1",
      stage: "casting",
      note: "Gold melted & cast",
    });
    assert.equal(updates.length, 1);
  });
});

describe("Phase 7D: Demand & Purchasing Analytics", () => {
  it("computes category velocity, ageing, slow-moving items, explainable reorder recommendations, working capital & CSV export", async () => {
    const now = new Date("2026-12-23T00:00:00Z");
    const tx: any = {
      invoice: {
        findMany: async () => [
          {
            branchId: "br-1",
            invoiceDate: new Date("2026-12-10T00:00:00Z"),
            grandTotal: 150000,
            items: [
              { description: "Ring 1", netWeight: 10, itemSubtotal: 75000, stockItem: { product: { category: "Rings" } } },
              { description: "Ring 2", netWeight: 10, itemSubtotal: 75000, stockItem: { product: { category: "Rings" } } },
            ],
          },
          {
            branchId: "br-1",
            invoiceDate: new Date("2026-11-15T00:00:00Z"),
            grandTotal: 150000,
            items: [
              { description: "Ring 3", netWeight: 10, itemSubtotal: 75000, stockItem: { product: { category: "Rings" } } },
              { description: "Ring 4", netWeight: 10, itemSubtotal: 75000, stockItem: { product: { category: "Rings" } } },
            ],
          },
        ],
      },
      stockItem: {
        findMany: async () => [
          {
            id: "stk-old",
            branchId: "br-1",
            barcode: "OLD-1",
            title: "Heavy Necklace",
            metal: "GOLD",
            purityKey: "22K",
            netWeight: 50,
            fineGoldEq: 45.8,
            acquisitionCost: 300000,
            trayLocation: "Vault #1",
            addedAt: new Date("2026-01-01T00:00:00Z"),
            product: { category: "Necklaces" },
          },
        ],
      },
      metalRate: {
        findMany: async () => [{ metal: "GOLD", purityKey: "24K", sellingRate: 80000 }],
      },
      branch: {
        findMany: async () => [{ id: "br-1", name: "Main Flagship" }],
      },
    };

    const report = await computeDemandAnalyticsInTx(tx, "biz-1", { now });
    assert.equal(report.salesVelocityByCategory[0].category, "Rings");
    assert.equal(report.salesVelocityByCategory[0].soldLast90dUnits, 4);
    assert.equal(report.slowMovingItems.length, 1);
    assert.ok(report.replenishmentSuggestions.some((r) => r.category === "Rings" && r.suggestedReorderUnits > 0));
    assert.ok(report.workingCapitalExposure[0].estimatedMarketValueInr > 0);
    assert.equal(report.branchComparison[0].revenue90dInr, 300000);

    const csv = exportDemandAnalyticsCsv(report);
    assert.ok(csv.includes("Rings"));
  });
});
