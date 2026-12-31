import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  mapDbAccount,
  mapDbBooking,
  mapDbInvoice,
  mapDbRatesToRecord,
  mapDbRepair,
} from "@/lib/prismaMappers";
import {
  requireMerchantSession,
  getSessionPermissions,
  requireBranchScope,
  authErrorResponse,
} from "@/lib/authSessionHelper";

const num = (val: unknown, fallback = 0): number => {
  if (val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const businessId = session.businessId;
    const perms = getSessionPermissions(session);
    const branchId = await requireBranchScope(request, session);

    const normalizedRole = (session.role || "SALESPERSON").toUpperCase();
    const canOwnerReports = Boolean(perms.VIEW_OWNER_REPORTS);
    const hideOwnerFinancials =
      normalizedRole === "SALESPERSON" || normalizedRole === "CASHIER" || !canOwnerReports;
    const includeOwnerFinancials = !hideOwnerFinancials;
    const canPurchases = Boolean(perms.VIEW_PURCHASE_COSTS);
    const canKarigar = Boolean(perms.MANAGE_KARIGAR);
    const canGirvi = Boolean(perms.MANAGE_GIRVI || perms.VIEW_OWNER_REPORTS);
    const canWholesale = Boolean(perms.VIEW_PURCHASE_COSTS || perms.MANAGE_INVENTORY);
    const canRepairs = Boolean(
      perms.MANAGE_REPAIRS || perms.FINALIZE_RETAIL_BILL || perms.MANAGE_INVENTORY
    );

    const invoiceWhere: Record<string, any> = {
      businessId,
      ...(branchId ? { branchId } : {}),
    };

    const inStoreStockWhere: Record<string, any> = {
      businessId,
      ...(branchId ? { branchId } : {}),
      status: { in: ["IN_SHOWCASE", "IN_VAULT"] },
    };

    let queryCount = 8; // business, metalRate, invoice.aggregate, invoiceItem.aggregate, invoice.findMany(6), stockItem.groupBy(metal), stockItem.groupBy(productId), product.findMany
    if (canOwnerReports) queryCount += 3; // account.findMany, customer.aggregate, customer.count
    else queryCount += 1; // customer.count
    if (canOwnerReports && canPurchases) queryCount += 1; // supplier.aggregate
    if (canOwnerReports && canKarigar) queryCount += 2; // karigar.aggregate x2
    if (canOwnerReports && canGirvi) queryCount += 1; // girviLoan.aggregate
    if (canOwnerReports && canWholesale) queryCount += 2; // consignmentMemoItem.aggregate, consignmentMemo.count
    if (canRepairs) queryCount += 6; // booking counts/list + repair counts/list

    const [
      business,
      metalRatesRaw,
      invoiceAgg,
      goldDispatchedAgg,
      recentInvoicesRaw,
      stockByMetalRaw,
      stockByProductRaw,
      productsRaw,
      accountsRaw,
      customerCount,
      customerReceivableAgg,
      supplierAgg,
      karigarGoldAgg,
      karigarLabourAgg,
      girviAgg,
      memoItemAgg,
      activeMemoCount,
      readyBookingsCount,
      pendingBookingsCount,
      bookingsPreviewRaw,
      readyRepairsCount,
      pendingRepairsCount,
      repairsPreviewRaw,
    ] = await Promise.all([
      prisma.business.findUnique({ where: { id: businessId } }),
      prisma.metalRate.findMany({
        where: { businessId },
        orderBy: { effectiveAt: "desc" },
        take: 20,
      }),
      prisma.invoice.aggregate({
        where: invoiceWhere,
        _count: { _all: true },
        _sum: {
          grandTotal: true,
          totalPaid: true,
          balanceDue: true,
        },
      }),
      prisma.invoiceItem.aggregate({
        where: {
          invoice: invoiceWhere,
          metal: "GOLD",
        },
        _sum: {
          grossWeight: true,
          netWeight: true,
        },
      }),
      prisma.invoice.findMany({
        where: invoiceWhere,
        include: { items: true, payments: true, customer: true },
        orderBy: [{ invoiceDate: "desc" }, { id: "desc" }],
        take: 6,
      }),
      prisma.stockItem.groupBy({
        by: ["metal"],
        where: inStoreStockWhere,
        _count: { _all: true },
        _sum: {
          grossWeight: true,
          netWeight: true,
          fineGoldEq: true,
          acquisitionCost: true,
        },
      }),
      prisma.stockItem.groupBy({
        by: ["productId"],
        where: inStoreStockWhere,
        _count: { _all: true },
      }),
      prisma.product.findMany({
        where: { businessId },
        select: { id: true, category: true },
      }),
      canOwnerReports
        ? prisma.account.findMany({
            where: { businessId },
            orderBy: { code: "asc" },
          })
        : Promise.resolve([]),
      prisma.customer.count({ where: { businessId } }),
      canOwnerReports
        ? prisma.customer.aggregate({
            where: { businessId, outstandingDue: { gt: 0 } },
            _sum: { outstandingDue: true },
          })
        : Promise.resolve(null),
      canOwnerReports && canPurchases
        ? prisma.supplier.aggregate({
            where: { businessId },
            _count: { _all: true },
            _sum: { outstandingDue: true },
          })
        : Promise.resolve(null),
      canOwnerReports && canKarigar
        ? prisma.karigar.aggregate({
            where: { businessId, pureGoldBalanceGrams: { gt: 0 } },
            _sum: { pureGoldBalanceGrams: true },
          })
        : Promise.resolve(null),
      canOwnerReports && canKarigar
        ? prisma.karigar.aggregate({
            where: { businessId },
            _count: { _all: true },
            _sum: { labourBalanceDue: true },
          })
        : Promise.resolve(null),
      canOwnerReports && canGirvi
        ? prisma.girviLoan.aggregate({
            where: { businessId, status: "ACTIVE" },
            _count: { _all: true },
            _sum: { principalAmount: true, principalRepaid: true },
          })
        : Promise.resolve(null),
      canOwnerReports && canWholesale
        ? prisma.consignmentMemoItem.aggregate({
            where: {
              status: "on_memo",
              memo: {
                businessId,
                status: { in: ["active_issued", "partially_settled"] },
              },
            },
            _sum: { totalValue: true },
          })
        : Promise.resolve(null),
      canOwnerReports && canWholesale
        ? prisma.consignmentMemo.count({
            where: {
              businessId,
              status: { in: ["active_issued", "partially_settled"] },
            },
          })
        : Promise.resolve(0),
      canRepairs
        ? prisma.customBookingOrder.count({
            where: { businessId, status: "ready" },
          })
        : Promise.resolve(0),
      canRepairs
        ? prisma.customBookingOrder.count({
            where: { businessId, status: { in: ["booked", "in_crafting", "placed"] } },
          })
        : Promise.resolve(0),
      canRepairs
        ? prisma.customBookingOrder.findMany({
            where: {
              businessId,
              status: { in: ["ready", "booked", "in_crafting", "placed"] },
            },
            orderBy: { createdAt: "desc" },
            take: 6,
          })
        : Promise.resolve([]),
      canRepairs
        ? prisma.repairJob.count({
            where: { businessId, status: "ready_for_delivery" },
          })
        : Promise.resolve(0),
      canRepairs
        ? prisma.repairJob.count({
            where: { businessId, status: { in: ["received", "in_repair"] } },
          })
        : Promise.resolve(0),
      canRepairs
        ? prisma.repairJob.findMany({
            where: {
              businessId,
              status: { in: ["ready_for_delivery", "received", "in_repair"] },
            },
            orderBy: { intakeDate: "desc" },
            take: 6,
          })
        : Promise.resolve([]),
    ]);

    const rateRecord = mapDbRatesToRecord(metalRatesRaw, businessId);
    const gold24kRate = rateRecord?.gold24k ?? 150000;
    const silverRate = rateRecord?.silver999PerKg ?? 95000;

    let activeStockCount = 0;
    let goldPieceCount = 0;
    let silverPieceCount = 0;
    let totalGoldGrossGrams = 0;
    let totalGoldFineGrams = 0;
    let totalSilverGrossGrams = 0;
    let totalAcquisitionCost = 0;

    for (const row of stockByMetalRaw) {
      const count = row._count?._all ?? 0;
      activeStockCount += count;
      totalAcquisitionCost += num(row._sum?.acquisitionCost);
      const metal = String(row.metal || "").toUpperCase();
      if (metal === "GOLD") {
        goldPieceCount += count;
        totalGoldGrossGrams += num(row._sum?.grossWeight);
        const fine = num(row._sum?.fineGoldEq);
        totalGoldFineGrams += fine > 0 ? fine : num(row._sum?.netWeight) * 0.916;
      } else if (metal === "SILVER") {
        silverPieceCount += count;
        totalSilverGrossGrams += num(row._sum?.grossWeight);
      }
    }

    const goldRetailVal = totalGoldFineGrams * (gold24kRate / 10);
    const silverRetailVal = (totalSilverGrossGrams / 1000) * silverRate;
    const totalEstimatedStockValuation = Math.round(goldRetailVal + silverRetailVal);
    const unrealizedGrossMargin = Math.max(0, totalEstimatedStockValuation - totalAcquisitionCost);

    // Aggregate low-stock categories across ALL in-store items without row-cap truncation
    const productCategoryById = new Map<string, string>();
    for (const prod of productsRaw) {
      productCategoryById.set(prod.id, prod.category || "Rings");
    }
    const categoryCounts: Record<string, number> = {};
    for (const grp of stockByProductRaw) {
      const cat = productCategoryById.get(grp.productId) || "Rings";
      categoryCounts[cat] = (categoryCounts[cat] || 0) + (grp._count?._all ?? 0);
    }
    const lowStockCategories = canOwnerReports
      ? Object.entries(categoryCounts)
          .filter(([, count]) => count < 3)
          .map(([category, count]) => ({ category, count }))
      : [];

    const mappedAccounts = accountsRaw.map(mapDbAccount);
    const drawerCash = mappedAccounts.find((a) => a.code === "1010")?.balance ?? 0;
    const bankCurrent = mappedAccounts.find((a) => a.code === "1020")?.balance ?? 0;
    const upiSettled = mappedAccounts.find((a) => a.code === "1030")?.balance ?? 0;
    const liquidCashBank = drawerCash + bankCurrent + upiSettled;

    const invoiceCount = invoiceAgg._count?._all ?? 0;
    const totalSalesVolume = num(invoiceAgg._sum?.grandTotal);
    const totalPaid = num(invoiceAgg._sum?.totalPaid);
    const totalBalanceDue = num(invoiceAgg._sum?.balanceDue);
    const goldDispatchedGrams = num(goldDispatchedAgg._sum?.grossWeight);

    const girviPrincipalSum = num(girviAgg?._sum?.principalAmount);
    const girviRepaidSum = num(girviAgg?._sum?.principalRepaid);
    const girviCapitalDeployed = Math.max(0, girviPrincipalSum - girviRepaidSum);

    const responseBody: Record<string, any> = {
      success: true,
      businessId,
      branchId,
      rates: rateRecord,
      aggregates: {
        sales: {
          invoiceCount,
          ...(includeOwnerFinancials
            ? {
                totalSalesVolume,
                totalPaid,
                totalBalanceDue,
              }
            : {}),
          goldDispatchedGrams,
        },
        inventory: {
          activeStockCount,
          goldPieceCount,
          silverPieceCount,
          totalGoldGrossGrams: Number(totalGoldGrossGrams.toFixed(3)),
          totalGoldFineGrams: Number(totalGoldFineGrams.toFixed(3)),
          totalSilverGrossGrams: Number(totalSilverGrossGrams.toFixed(3)),
          ...(includeOwnerFinancials
            ? {
                totalAcquisitionCost,
                silverRetailValuation: Math.round(silverRetailVal),
                totalEstimatedStockValuation,
                unrealizedGrossMargin,
                lowStockCategories,
              }
            : {}),
        },
        workingCapital: {
          ...(includeOwnerFinancials
            ? {
                drawerCash,
                bankCurrent,
                upiSettled,
                liquidCashBank,
              }
            : {}),
          customerCount,
          ...(includeOwnerFinancials
            ? {
                customerReceivables: num(customerReceivableAgg?._sum?.outstandingDue),
                supplierCount: canPurchases ? (supplierAgg?._count?._all ?? 0) : null,
                supplierPayables: canPurchases ? num(supplierAgg?._sum?.outstandingDue) : null,
                karigarPureGoldGrams: canKarigar
                  ? Number(num(karigarGoldAgg?._sum?.pureGoldBalanceGrams).toFixed(3))
                  : null,
                karigarLabourDue: canKarigar
                  ? num(karigarLabourAgg?._sum?.labourBalanceDue)
                  : null,
                activeGirviCount: canGirvi ? (girviAgg?._count?._all ?? 0) : null,
                girviCapitalDeployed: canGirvi ? girviCapitalDeployed : null,
                activeMemoCount: canWholesale ? activeMemoCount : null,
                memoGoodsValuation: canWholesale ? num(memoItemAgg?._sum?.totalValue) : null,
              }
            : {}),
        },
        operations: {
          readyBookingsCount,
          pendingBookingsCount,
          readyRepairsCount,
          pendingRepairsCount,
        },
      },
      recentInvoices: recentInvoicesRaw.map((inv) => mapDbInvoice(inv, business)),
      ...(includeOwnerFinancials ? { accounts: mappedAccounts } : {}),
      bookings: bookingsPreviewRaw.map(mapDbBooking),
      repairs: repairsPreviewRaw.map(mapDbRepair),
      meta: {
        mode: "dashboard-aggregates",
        queryCount,
        payloadBytes: 0,
      },
    };

    responseBody.meta.payloadBytes = Buffer.byteLength(JSON.stringify(responseBody), "utf8");
    responseBody.meta.payloadBytes = Buffer.byteLength(JSON.stringify(responseBody), "utf8");

    return NextResponse.json(responseBody);
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to compute server dashboard aggregates.", details: String(error) },
      { status: 500 }
    );
  }
}
