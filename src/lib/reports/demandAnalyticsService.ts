import Decimal from "decimal.js";
import { GOLD_PURITY_FACTORS, SILVER_PURITY_FACTORS } from "@/modules/pricing/engine";
import type { GoldPurityKey, SilverPurityKey } from "@/modules/pricing/types";

export interface DemandAnalyticsReport {
  generatedAt: string;
  salesVelocityByCategory: Array<{
    category: string;
    soldLast30dUnits: number;
    soldLast90dUnits: number;
    soldLast30dGrams: number;
    revenueLast90dInr: number;
    monthlyVelocityUnits: number;
  }>;
  stockAgeingBuckets: Array<{
    bucket: "0-30 days" | "31-90 days" | "91-180 days" | "180+ days (Slow)";
    pieceCount: number;
    netWeightGrams: number;
    acquisitionCostInr: number;
  }>;
  slowMovingItems: Array<{
    id: string;
    barcode: string;
    title: string;
    category: string;
    purityKey: string;
    netWeight: number;
    ageDays: number;
    trayLocation: string;
  }>;
  seasonalTrends: Array<{
    month: string;
    invoiceCount: number;
    revenueInr: number;
    gramsSold: number;
  }>;
  replenishmentSuggestions: Array<{
    category: string;
    currentStockCount: number;
    monthlyVelocityUnits: number;
    monthsOfCover: number;
    suggestedReorderUnits: number;
    explanation: string;
  }>;
  workingCapitalExposure: Array<{
    metal: string;
    purityKey: string;
    stockNetGrams: number;
    fineGoldEqGrams: number;
    estimatedMarketValueInr: number;
  }>;
  branchComparison: Array<{
    branchId: string;
    branchName: string;
    revenue90dInr: number;
    invoiceCount90d: number;
    activeStockCount: number;
    activeStockNetGrams: number;
  }>;
}

function num(v: any): number {
  const d = new Decimal(v === null || v === undefined ? 0 : String(v));
  return d.isFinite() ? d.toNumber() : 0;
}

export async function computeDemandAnalyticsInTx(
  tx: any,
  businessId: string,
  options?: { now?: Date; branchId?: string | null }
): Promise<DemandAnalyticsReport> {
  const now = options?.now || new Date();
  const d30Ago = new Date(now.getTime() - 30 * 86400000);
  const d90Ago = new Date(now.getTime() - 90 * 86400000);
  const d365Ago = new Date(now.getTime() - 365 * 86400000);

  const branchWhere = options?.branchId ? { branchId: options.branchId } : {};

  const [invoices, activeStock, rates, branches] = await Promise.all([
    tx.invoice?.findMany
      ? tx.invoice.findMany({
          where: {
            businessId,
            ...branchWhere,
            status: "FINALIZED",
            invoiceDate: { gte: d365Ago },
          },
          include: {
            items: {
              select: {
                description: true,
                netWeight: true,
                itemSubtotal: true,
                stockItem: { select: { product: { select: { category: true } } } },
              },
            },
          },
        })
      : [],
    tx.stockItem?.findMany
      ? tx.stockItem.findMany({
          where: {
            businessId,
            ...branchWhere,
            status: { in: ["IN_SHOWCASE", "IN_VAULT", "RESERVED"] },
          },
          select: {
            id: true,
            branchId: true,
            barcode: true,
            title: true,
            metal: true,
            purityKey: true,
            netWeight: true,
            fineGoldEq: true,
            acquisitionCost: true,
            trayLocation: true,
            addedAt: true,
            createdAt: true,
            product: { select: { category: true } },
          },
        })
      : [],
    tx.metalRate?.findMany
      ? tx.metalRate.findMany({
          where: { businessId },
          orderBy: { effectiveAt: "desc" },
          take: 10,
        })
      : [],
    tx.branch?.findMany
      ? tx.branch.findMany({
          where: { businessId },
          select: { id: true, name: true },
        })
      : [],
  ]);

  const g24Row = rates.find((r: any) => r.metal === "GOLD" && r.purityKey === "24K");
  const s999Row = rates.find((r: any) => r.metal === "SILVER" && r.purityKey === "999");
  const gold24PerG = g24Row ? num(g24Row.sellingRate) / 10 : 7500;
  const silver999PerG = s999Row ? num(s999Row.sellingRate) / 1000 : 95;

  // 1. Category Velocity + Seasonal monthly trend
  const catStats = new Map<
    string,
    { u30: number; u90: number; g30: number; rev90: number }
  >();
  const monthStats = new Map<string, { count: number; rev: number; grams: number }>();

  for (const inv of invoices) {
    const dt = new Date(inv.invoiceDate);
    const monthKey = dt.toISOString().slice(0, 7);
    const ms = monthStats.get(monthKey) || { count: 0, rev: 0, grams: 0 };
    ms.count += 1;
    ms.rev += num(inv.grandTotal);

    const invItems = inv.items || [];
    for (const it of invItems) {
      const w = num(it.netWeight);
      ms.grams += w;
      if (dt >= d90Ago) {
        const cat =
          it.stockItem?.product?.category ||
          (String(it.description || "").toLowerCase().includes("ring")
            ? "Rings"
            : String(it.description || "").toLowerCase().includes("chain")
            ? "Chains"
            : String(it.description || "").toLowerCase().includes("bangle")
            ? "Bangles & Kadas"
            : "Other");
        const entry = catStats.get(cat) || { u30: 0, u90: 0, g30: 0, rev90: 0 };
        entry.u90 += 1;
        entry.rev90 += num(it.itemSubtotal);
        if (dt >= d30Ago) {
          entry.u30 += 1;
          entry.g30 += w;
        }
        catStats.set(cat, entry);
      }
    }
    monthStats.set(monthKey, ms);
  }

  const salesVelocityByCategory = Array.from(catStats.entries())
    .map(([category, v]) => ({
      category,
      soldLast30dUnits: v.u30,
      soldLast90dUnits: v.u90,
      soldLast30dGrams: new Decimal(v.g30).toDecimalPlaces(3).toNumber(),
      revenueLast90dInr: Math.round(v.rev90),
      monthlyVelocityUnits: new Decimal(v.u90).dividedBy(3).toDecimalPlaces(2).toNumber(),
    }))
    .sort((a, b) => b.soldLast90dUnits - a.soldLast90dUnits);

  // 2. Stock Ageing + Slow Moving + Working Capital Exposure
  const bucketMap: Record<
    "0-30 days" | "31-90 days" | "91-180 days" | "180+ days (Slow)",
    { count: number; grams: number; cost: number }
  > = {
    "0-30 days": { count: 0, grams: 0, cost: 0 },
    "31-90 days": { count: 0, grams: 0, cost: 0 },
    "91-180 days": { count: 0, grams: 0, cost: 0 },
    "180+ days (Slow)": { count: 0, grams: 0, cost: 0 },
  };

  const slowMovingItems: DemandAnalyticsReport["slowMovingItems"] = [];
  const capMap = new Map<string, { metal: string; purityKey: string; net: number; fine: number }>();
  const stockCountByCat = new Map<string, number>();

  for (const s of activeStock) {
    const addedDate = new Date(s.addedAt || s.createdAt || now);
    const ageDays = Math.max(0, Math.floor((now.getTime() - addedDate.getTime()) / 86400000));
    const net = num(s.netWeight);
    const fine = num(s.fineGoldEq || s.netWeight);
    const cost = num(s.acquisitionCost);
    const cat = s.product?.category || "Other";
    stockCountByCat.set(cat, (stockCountByCat.get(cat) || 0) + 1);

    const bucketKey: keyof typeof bucketMap =
      ageDays <= 30
        ? "0-30 days"
        : ageDays <= 90
        ? "31-90 days"
        : ageDays <= 180
        ? "91-180 days"
        : "180+ days (Slow)";
    bucketMap[bucketKey].count += 1;
    bucketMap[bucketKey].grams += net;
    bucketMap[bucketKey].cost += cost;

    if (ageDays > 180) {
      slowMovingItems.push({
        id: s.id,
        barcode: s.barcode,
        title: s.title,
        category: cat,
        purityKey: s.purityKey,
        netWeight: net,
        ageDays,
        trayLocation: s.trayLocation || "Showcase",
      });
    }

    const capKey = `${s.metal}::${s.purityKey}`;
    const cEntry = capMap.get(capKey) || { metal: s.metal, purityKey: s.purityKey, net: 0, fine: 0 };
    cEntry.net += net;
    cEntry.fine += fine;
    capMap.set(capKey, cEntry);
  }

  const stockAgeingBuckets = (Object.keys(bucketMap) as Array<keyof typeof bucketMap>).map((bucket) => ({
    bucket,
    pieceCount: bucketMap[bucket].count,
    netWeightGrams: new Decimal(bucketMap[bucket].grams).toDecimalPlaces(3).toNumber(),
    acquisitionCostInr: Math.round(bucketMap[bucket].cost),
  }));

  // 3. Explainable Replenishment Suggestions (Target 1.5 months of cover)
  const replenishmentSuggestions = salesVelocityByCategory
    .map((vel) => {
      const current = stockCountByCat.get(vel.category) || 0;
      const monthly = Math.max(0.1, vel.monthlyVelocityUnits);
      const monthsOfCover = new Decimal(current).dividedBy(monthly).toDecimalPlaces(2).toNumber();
      const targetUnits = Math.ceil(vel.monthlyVelocityUnits * 1.5);
      const suggestedReorderUnits = Math.max(0, targetUnits - current);
      return {
        category: vel.category,
        currentStockCount: current,
        monthlyVelocityUnits: vel.monthlyVelocityUnits,
        monthsOfCover,
        suggestedReorderUnits,
        explanation:
          suggestedReorderUnits > 0
            ? `Sold ${vel.soldLast90dUnits} pcs in 90d (${vel.monthlyVelocityUnits}/mo). Only ${current} in stock (${monthsOfCover} mo cover); reorder ${suggestedReorderUnits} pcs for 45-day safety stock.`
            : `Sufficient cover (${monthsOfCover} months) vs 90-day velocity.`,
      };
    })
    .filter((r) => r.suggestedReorderUnits > 0);

  // 4. Working Capital Exposure
  const workingCapitalExposure = Array.from(capMap.values()).map((c) => {
    const isSilver = c.metal === "SILVER";
    const factor = isSilver
      ? (SILVER_PURITY_FACTORS[c.purityKey as SilverPurityKey] || new Decimal(0.925)).toNumber()
      : (GOLD_PURITY_FACTORS[c.purityKey as GoldPurityKey] || new Decimal(0.916)).toNumber();
    const rate = isSilver ? silver999PerG * factor : gold24PerG * factor;
    return {
      metal: c.metal,
      purityKey: c.purityKey,
      stockNetGrams: new Decimal(c.net).toDecimalPlaces(3).toNumber(),
      fineGoldEqGrams: new Decimal(c.fine).toDecimalPlaces(3).toNumber(),
      estimatedMarketValueInr: Math.round(c.net * rate),
    };
  });

  // 5. Branch Comparison
  const branchComparison = branches.map((br: any) => {
    const brInv90 = invoices.filter(
      (i: any) => i.branchId === br.id && new Date(i.invoiceDate) >= d90Ago
    );
    const brStock = activeStock.filter((s: any) => s.branchId === br.id);
    return {
      branchId: br.id,
      branchName: br.name,
      revenue90dInr: Math.round(brInv90.reduce((s: number, i: any) => s + num(i.grandTotal), 0)),
      invoiceCount90d: brInv90.length,
      activeStockCount: brStock.length,
      activeStockNetGrams: new Decimal(
        brStock.reduce((s: number, st: any) => s + num(st.netWeight), 0)
      )
        .toDecimalPlaces(3)
        .toNumber(),
    };
  });

  const seasonalTrends = Array.from(monthStats.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, m]) => ({
      month,
      invoiceCount: m.count,
      revenueInr: Math.round(m.rev),
      gramsSold: new Decimal(m.grams).toDecimalPlaces(3).toNumber(),
    }));

  return {
    generatedAt: now.toISOString(),
    salesVelocityByCategory,
    stockAgeingBuckets,
    slowMovingItems: slowMovingItems.sort((a, b) => b.ageDays - a.ageDays).slice(0, 50),
    seasonalTrends,
    replenishmentSuggestions,
    workingCapitalExposure,
    branchComparison,
  };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportDemandAnalyticsCsv(report: DemandAnalyticsReport): string {
  const lines = [
    "Section,Category/Bucket,Metric 1,Metric 2,Detail",
    ...report.salesVelocityByCategory.map((v) =>
      ["VELOCITY", v.category, `${v.soldLast90dUnits} sold (90d)`, `₹${v.revenueLast90dInr}`, `${v.monthlyVelocityUnits}/mo`]
        .map(escapeCsvCell)
        .join(",")
    ),
    ...report.stockAgeingBuckets.map((b) =>
      ["AGEING", b.bucket, `${b.pieceCount} pcs`, `${b.netWeightGrams}g`, `Cost ₹${b.acquisitionCostInr}`]
        .map(escapeCsvCell)
        .join(",")
    ),
    ...report.replenishmentSuggestions.map((r) =>
      ["REORDER", r.category, `Suggest +${r.suggestedReorderUnits} pcs`, `Stock ${r.currentStockCount}`, r.explanation]
        .map(escapeCsvCell)
        .join(",")
    ),
  ];
  return lines.join("\n");
}
