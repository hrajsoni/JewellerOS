import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  mapDbBusinessToTenant,
  mapDbRatesToRecord,
  mapDbStockItem,
  mapDbInvoice,
  mapDbCustomer,
  mapDbAccount,
  mapDbExpense,
  mapDbClosing,
  mapDbGirviLoan,
  mapDbKarigar,
  mapDbKarigarTxn,
  mapDbJobCard,
  mapDbSupplier,
  mapDbPurchase,
  mapDbSupplierPayment,
  mapDbMemo,
  mapDbB2BPartner,
  mapDbRepair,
  mapDbBooking,
  mapDbStaffMember,
  mapDbStaffPayment,
  mapDbStaffSalaryPeriod,
  mapDbSettings,
  redactSettingsForPermissions,
  redactStockItemForPermissions,
} from "@/lib/prismaMappers";
import {
  requireMerchantSession,
  getSessionPermissions,
  requireBranchScope,
  authErrorResponse,
} from "@/lib/authSessionHelper";

type BootstrapMode = "essential" | "full" | "module";

const SUPPORTED_MODULES = new Set([
  "invoices",
  "stock",
  "inventory",
  "customers",
  "accounts",
  "girvi",
  "karigar",
  "purchases",
  "suppliers",
  "wholesale",
  "repairs",
  "bookings",
  "staff",
]);

function finalizeJsonWithMeta(
  payload: Record<string, any>,
  meta: { mode: string; module?: string; queryCount: number }
) {
  const responseBody: Record<string, any> = {
    ...payload,
    meta: {
      ...meta,
      payloadBytes: 0,
    },
  };
  responseBody.meta.payloadBytes = Buffer.byteLength(JSON.stringify(responseBody), "utf8");
  responseBody.meta.payloadBytes = Buffer.byteLength(JSON.stringify(responseBody), "utf8");
  return NextResponse.json(responseBody);
}

function parsePagination(url: URL) {
  const rawLimit = Number(url.searchParams.get("limit") || 50);
  const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 50;
  const cursor = url.searchParams.get("cursor")?.trim() || null;
  const q = url.searchParams.get("q")?.trim() || "";
  const status = url.searchParams.get("status")?.trim() || "";
  const metal = url.searchParams.get("metal")?.trim() || "";
  return { limit, cursor, q, status, metal };
}

function buildInvoiceFilterWhere(
  tenantId: string,
  branchId: string | null,
  q: string,
  status: string
) {
  const where: Record<string, any> = {
    businessId: tenantId,
    ...(branchId ? { branchId } : {}),
  };

  if (q) {
    where.OR = [
      { invoiceNumber: { contains: q, mode: "insensitive" } },
      { customerName: { contains: q, mode: "insensitive" } },
      { customerPhone: { contains: q, mode: "insensitive" } },
    ];
  }

  if (status) {
    const normalized = status.toLowerCase();
    if (normalized === "paid") {
      where.balanceDue = { lte: 0 };
    } else if (normalized === "partial") {
      where.balanceDue = { gt: 0 };
      where.totalPaid = { gt: 0 };
    } else if (normalized === "pending") {
      where.balanceDue = { gt: 0 };
      where.totalPaid = { lte: 0 };
    } else if (["FINALIZED", "CANCELLED", "REFUNDED", "DRAFT"].includes(status.toUpperCase())) {
      where.status = status.toUpperCase();
    }
  }

  return where;
}

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const tenantId = session.businessId;
    const perms = getSessionPermissions(session);
    const branchId = await requireBranchScope(request, session);
    const url = new URL(request.url);

    const rawMode = (url.searchParams.get("mode") || "essential").trim().toLowerCase();
    const mode: BootstrapMode =
      rawMode === "full" ? "full" : rawMode === "module" ? "module" : "essential";

    const normalizedRole = (session.role || "SALESPERSON").toUpperCase();
    const isOwnerOrAdmin = normalizedRole === "OWNER" || normalizedRole === "ADMIN";

    const canAccounts = isOwnerOrAdmin && Boolean(perms.VIEW_OWNER_REPORTS);
    const canGirvi = Boolean(perms.MANAGE_GIRVI || perms.VIEW_OWNER_REPORTS);
    const canKarigar = Boolean(perms.MANAGE_KARIGAR);
    const canPurchases = isOwnerOrAdmin && Boolean(perms.VIEW_PURCHASE_COSTS);
    const canWholesale = Boolean(perms.VIEW_PURCHASE_COSTS || perms.MANAGE_INVENTORY);
    const canRepairs = Boolean(
      perms.MANAGE_REPAIRS || perms.FINALIZE_RETAIL_BILL || perms.MANAGE_INVENTORY
    );
    const canStaff = isOwnerOrAdmin && Boolean(perms.MANAGE_EMPLOYEES);

    // ------------------------------------------------------------------
    // MODE 1: ESSENTIAL BOOTSTRAP (lightweight startup: session/settings/rates/tenants)
    // Skips all heavy 100/500-row module tables.
    // ------------------------------------------------------------------
    if (mode === "essential") {
      const [business, metalRatesRaw, settingsRaw, invoiceCount, activeStockCount, customerCount] =
        await Promise.all([
          prisma.business.findUnique({ where: { id: tenantId } }),
          prisma.metalRate.findMany({
            where: { businessId: tenantId },
            orderBy: { effectiveAt: "desc" },
            take: 20,
          }),
          prisma.showroomMasterSettings.findUnique({
            where: { businessId: tenantId },
          }),
          prisma.invoice.count({
            where: { businessId: tenantId, ...(branchId ? { branchId } : {}) },
          }),
          prisma.stockItem.count({
            where: {
              businessId: tenantId,
              ...(branchId ? { branchId } : {}),
              status: { in: ["IN_SHOWCASE", "IN_VAULT"] },
            },
          }),
          prisma.customer.count({
            where: { businessId: tenantId },
          }),
        ]);

      const rateRecord = mapDbRatesToRecord(metalRatesRaw, tenantId);

      return finalizeJsonWithMeta(
        {
          success: true,
          mode: "essential",
          tenantId,
          branchId,
          session: {
            id: session.id ?? null,
            role: session.role || "SALESPERSON",
            branchId: session.branchId ?? null,
            branchName: session.branchName ?? null,
          },
          tenants: business ? [mapDbBusinessToTenant(business)] : [],
          rates: rateRecord,
          settings: redactSettingsForPermissions(
            mapDbSettings(settingsRaw, tenantId, business),
            perms
          ),
          essentialMetrics: {
            invoiceCount,
            activeStockCount,
            customerCount,
          },
        },
        { mode: "essential", queryCount: 6 }
      );
    }

    // ------------------------------------------------------------------
    // MODE 2: ON-DEMAND MODULE LOADER (with cursor pagination & server filtering)
    // ------------------------------------------------------------------
    if (mode === "module") {
      const moduleKey = (url.searchParams.get("module") || "").trim().toLowerCase();
      if (!moduleKey || !SUPPORTED_MODULES.has(moduleKey)) {
        return NextResponse.json(
          { error: `Unsupported module '${moduleKey}'.` },
          { status: 400 }
        );
      }

      const { limit, cursor, q, status, metal } = parsePagination(url);

      if (moduleKey === "invoices") {
        const where = buildInvoiceFilterWhere(tenantId, branchId, q, status);
        const [business, rows, totalCount] = await Promise.all([
          prisma.business.findUnique({ where: { id: tenantId } }),
          prisma.invoice.findMany({
            where,
            include: { items: true, payments: true, customer: true },
            orderBy: [{ invoiceDate: "desc" }, { id: "desc" }],
            take: limit + 1,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          }),
          prisma.invoice.count({ where }),
        ]);

        const hasMore = rows.length > limit;
        const pageRows = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].id : null;

        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "invoices",
            tenantId,
            branchId,
            invoices: pageRows.map((inv) => mapDbInvoice(inv, business)),
            pageInfo: { limit, cursor, nextCursor, hasMore, totalCount },
          },
          { mode: "module", module: "invoices", queryCount: 3 }
        );
      }

      if (moduleKey === "stock" || moduleKey === "inventory") {
        const where: Record<string, any> = {
          businessId: tenantId,
          ...(branchId ? { branchId } : {}),
        };
        if (status) {
          where.status = status.toUpperCase();
        }
        if (metal) {
          where.metal = metal.toUpperCase();
        }
        if (q) {
          where.OR = [
            { title: { contains: q, mode: "insensitive" } },
            { sku: { contains: q, mode: "insensitive" } },
            { barcode: { contains: q, mode: "insensitive" } },
          ];
        }

        const [rows, totalCount] = await Promise.all([
          prisma.stockItem.findMany({
            where,
            include: { product: true, variant: true, supplier: true },
            orderBy: [{ dateAcquired: "desc" }, { id: "desc" }],
            take: limit + 1,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          }),
          prisma.stockItem.count({ where }),
        ]);

        const hasMore = rows.length > limit;
        const pageRows = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].id : null;

        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "stock",
            tenantId,
            branchId,
            stockItems: pageRows.map((row) => redactStockItemForPermissions(mapDbStockItem(row), perms)),
            pageInfo: { limit, cursor, nextCursor, hasMore, totalCount },
          },
          { mode: "module", module: "stock", queryCount: 2 }
        );
      }

      if (moduleKey === "customers") {
        const where: Record<string, any> = { businessId: tenantId };
        if (q) {
          where.OR = [
            { name: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
            { city: { contains: q, mode: "insensitive" } },
          ];
        }

        const [rows, totalCount] = await Promise.all([
          prisma.customer.findMany({
            where,
            include: { _count: { select: { invoices: true } } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: limit + 1,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          }),
          prisma.customer.count({ where }),
        ]);

        const hasMore = rows.length > limit;
        const pageRows = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].id : null;

        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "customers",
            tenantId,
            branchId,
            customers: pageRows.map(mapDbCustomer),
            pageInfo: { limit, cursor, nextCursor, hasMore, totalCount },
          },
          { mode: "module", module: "customers", queryCount: 2 }
        );
      }

      if (moduleKey === "accounts") {
        if (!canAccounts) {
          return finalizeJsonWithMeta(
            {
              success: true,
              mode: "module",
              module: "accounts",
              tenantId,
              branchId,
              authorized: false,
            },
            { mode: "module", module: "accounts", queryCount: 0 }
          );
        }
        const [accountsRaw, expensesRaw, closingsRaw] = await Promise.all([
          prisma.account.findMany({ where: { businessId: tenantId }, orderBy: { code: "asc" } }),
          prisma.shopExpense.findMany({
            where: { businessId: tenantId, ...(branchId ? { branchId } : {}) },
            orderBy: [{ date: "desc" }, { id: "desc" }],
            take: limit,
          }),
          prisma.dailyCashClosing.findMany({
            where: { businessId: tenantId, ...(branchId ? { branchId } : {}) },
            orderBy: [{ closingSequence: "desc" }, { closedAt: "desc" }],
            take: 80,
          }),
        ]);
        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "accounts",
            tenantId,
            branchId,
            accounts: accountsRaw.map(mapDbAccount),
            expenses: expensesRaw.map(mapDbExpense),
            dailyClosings: closingsRaw.map(mapDbClosing),
          },
          { mode: "module", module: "accounts", queryCount: 3 }
        );
      }

      if (moduleKey === "girvi") {
        if (!canGirvi) {
          return finalizeJsonWithMeta(
            {
              success: true,
              mode: "module",
              module: "girvi",
              tenantId,
              branchId,
              authorized: false,
              girviLoans: [],
            },
            { mode: "module", module: "girvi", queryCount: 0 }
          );
        }
        const where: Record<string, any> = { businessId: tenantId };
        if (status) where.status = status.toUpperCase();
        const [rows, totalCount] = await Promise.all([
          prisma.girviLoan.findMany({
            where,
            include: {
              pledgedOrnaments: true,
              payments: { orderBy: { paidAt: "desc" }, take: 25 },
            } as any,
            orderBy: [{ startDate: "desc" }, { id: "desc" }],
            take: limit + 1,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          }),
          prisma.girviLoan.count({ where }),
        ]);
        const hasMore = rows.length > limit;
        const pageRows = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].id : null;

        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "girvi",
            tenantId,
            branchId,
            girviLoans: pageRows.map(mapDbGirviLoan),
            pageInfo: { limit, cursor, nextCursor, hasMore, totalCount },
          },
          { mode: "module", module: "girvi", queryCount: 2 }
        );
      }

      if (moduleKey === "karigar") {
        if (!canKarigar) {
          return finalizeJsonWithMeta(
            {
              success: true,
              mode: "module",
              module: "karigar",
              tenantId,
              branchId,
              authorized: false,
              karigars: [],
              karigarTxns: [],
              jobCards: [],
            },
            { mode: "module", module: "karigar", queryCount: 0 }
          );
        }
        const [karigarsRaw, karigarTxnsRaw, jobCardsRaw] = await Promise.all([
          prisma.karigar.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
          prisma.karigarTransaction.findMany({
            where: { karigar: { businessId: tenantId } },
            include: { karigar: { select: { name: true } } },
            orderBy: { date: "desc" },
            take: limit,
          }),
          prisma.jobCard.findMany({
            where: { businessId: tenantId },
            orderBy: { createdAt: "desc" },
            take: limit,
          }),
        ]);
        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "karigar",
            tenantId,
            branchId,
            karigars: karigarsRaw.map(mapDbKarigar),
            karigarTxns: karigarTxnsRaw.map(mapDbKarigarTxn),
            jobCards: jobCardsRaw.map(mapDbJobCard),
          },
          { mode: "module", module: "karigar", queryCount: 3 }
        );
      }

      if (moduleKey === "purchases" || moduleKey === "suppliers") {
        if (!canPurchases) {
          return finalizeJsonWithMeta(
            {
              success: true,
              mode: "module",
              module: "purchases",
              tenantId,
              branchId,
              authorized: false,
            },
            { mode: "module", module: "purchases", queryCount: 0 }
          );
        }
        const [suppliersRaw, purchasesRaw, supplierPaymentsRaw] = await Promise.all([
          prisma.supplier.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
          prisma.purchaseInvoice.findMany({
            where: { businessId: tenantId },
            include: { items: true },
            orderBy: { invoiceDate: "desc" },
            take: limit,
          }),
          prisma.supplierPayment.findMany({
            where: { businessId: tenantId },
            include: { supplier: { select: { name: true } } },
            orderBy: { date: "desc" },
            take: limit,
          }),
        ]);
        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "purchases",
            tenantId,
            branchId,
            suppliers: suppliersRaw.map(mapDbSupplier),
            purchases: purchasesRaw.map(mapDbPurchase),
            supplierPayments: supplierPaymentsRaw.map(mapDbSupplierPayment),
          },
          { mode: "module", module: "purchases", queryCount: 3 }
        );
      }

      if (moduleKey === "wholesale") {
        if (!canWholesale) {
          return finalizeJsonWithMeta(
            {
              success: true,
              mode: "module",
              module: "wholesale",
              tenantId,
              branchId,
              authorized: false,
              memos: [],
              b2bPartners: [],
            },
            { mode: "module", module: "wholesale", queryCount: 0 }
          );
        }
        const [memosRaw, b2bPartnersRaw] = await Promise.all([
          prisma.consignmentMemo.findMany({
            where: { businessId: tenantId },
            include: { items: true },
            orderBy: { issueDate: "desc" },
            take: limit,
          }),
          prisma.b2BPartner.findMany({
            where: { businessId: tenantId },
            include: { _count: { select: { memos: true } } },
            orderBy: { businessName: "asc" },
          }),
        ]);
        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "wholesale",
            tenantId,
            branchId,
            memos: memosRaw.map(mapDbMemo),
            b2bPartners: b2bPartnersRaw.map(mapDbB2BPartner),
          },
          { mode: "module", module: "wholesale", queryCount: 2 }
        );
      }

      if (moduleKey === "repairs" || moduleKey === "bookings") {
        if (!canRepairs) {
          return finalizeJsonWithMeta(
            {
              success: true,
              mode: "module",
              module: "repairs",
              tenantId,
              branchId,
              authorized: false,
              repairs: [],
              bookings: [],
            },
            { mode: "module", module: "repairs", queryCount: 0 }
          );
        }
        const [repairsRaw, bookingsRaw] = await Promise.all([
          prisma.repairJob.findMany({
            where: { businessId: tenantId },
            orderBy: { intakeDate: "desc" },
            take: limit,
          }),
          prisma.customBookingOrder.findMany({
            where: { businessId: tenantId },
            orderBy: { createdAt: "desc" },
            take: limit,
          }),
        ]);
        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "repairs",
            tenantId,
            branchId,
            repairs: repairsRaw.map(mapDbRepair),
            bookings: bookingsRaw.map(mapDbBooking),
          },
          { mode: "module", module: "repairs", queryCount: 2 }
        );
      }

      // moduleKey === "staff"
      if (!canStaff) {
        return finalizeJsonWithMeta(
          {
            success: true,
            mode: "module",
            module: "staff",
            tenantId,
            branchId,
            authorized: false,
          },
          { mode: "module", module: "staff", queryCount: 0 }
        );
      }
      const [staffRaw, staffPaymentsRaw, staffSalaryPeriodsRaw] = await Promise.all([
        prisma.staffMember.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
        prisma.staffPayment.findMany({
          where: { businessId: tenantId },
          include: { staff: { select: { name: true } } },
          orderBy: { date: "desc" },
          take: limit,
        }),
        prisma.staffSalaryPeriod.findMany({
          where: { businessId: tenantId },
          orderBy: { monthYear: "desc" },
          take: 150,
        }),
      ]);
      return finalizeJsonWithMeta(
        {
          success: true,
          mode: "module",
          module: "staff",
          tenantId,
          branchId,
          staff: staffRaw.map(mapDbStaffMember),
          staffPayments: staffPaymentsRaw.map(mapDbStaffPayment),
          staffSalaryPeriods: staffSalaryPeriodsRaw.map(mapDbStaffSalaryPeriod),
        },
        { mode: "module", module: "staff", queryCount: 3 }
      );
    }

    // ------------------------------------------------------------------
    // MODE 3: FULL BOOTSTRAP (backward-compatible full dump)
    // ------------------------------------------------------------------
    let queryCount = 6; // business, metalRate, stockItem, invoice, customer, settings
    if (canAccounts) queryCount += 3;
    if (canGirvi) queryCount += 1;
    if (canKarigar) queryCount += 3;
    if (canPurchases) queryCount += 3;
    if (canWholesale) queryCount += 2;
    if (canRepairs) queryCount += 2;
    if (canStaff) queryCount += 3;

    const [
      business,
      metalRatesRaw,
      stockRaw,
      invoicesRaw,
      customersRaw,
      accountsRaw,
      expensesRaw,
      closingsRaw,
      girviRaw,
      karigarsRaw,
      karigarTxnsRaw,
      jobCardsRaw,
      suppliersRaw,
      purchasesRaw,
      supplierPaymentsRaw,
      memosRaw,
      b2bPartnersRaw,
      repairsRaw,
      bookingsRaw,
      staffRaw,
      staffPaymentsRaw,
      staffSalaryPeriodsRaw,
      settingsRaw,
    ] = await Promise.all([
      prisma.business.findUnique({ where: { id: tenantId } }),
      prisma.metalRate.findMany({
        where: { businessId: tenantId },
        orderBy: { effectiveAt: "desc" },
        take: 20,
      }),
      prisma.stockItem.findMany({
        where: { businessId: tenantId, ...(branchId ? { branchId } : {}) },
        include: { product: true, variant: true, supplier: true },
        orderBy: { dateAcquired: "desc" },
        take: 500,
      }),
      prisma.invoice.findMany({
        where: { businessId: tenantId, ...(branchId ? { branchId } : {}) },
        include: { items: true, payments: true, customer: true },
        orderBy: { invoiceDate: "desc" },
        take: 200,
      }),
      prisma.customer.findMany({
        where: { businessId: tenantId },
        include: { _count: { select: { invoices: true } } },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      canAccounts
        ? prisma.account.findMany({
            where: { businessId: tenantId },
            orderBy: { code: "asc" },
          })
        : Promise.resolve([]),
      canAccounts
        ? prisma.shopExpense.findMany({
            where: { businessId: tenantId },
            orderBy: { date: "desc" },
            take: 200,
          })
        : Promise.resolve([]),
      canAccounts
        ? prisma.dailyCashClosing.findMany({
            where: { businessId: tenantId },
            orderBy: [{ closingSequence: "desc" }, { closedAt: "desc" }],
            take: 80,
          })
        : Promise.resolve([]),
      canGirvi
        ? prisma.girviLoan.findMany({
            where: { businessId: tenantId },
            include: {
              pledgedOrnaments: true,
              payments: { orderBy: { paidAt: "desc" }, take: 25 },
            } as any,
            orderBy: { startDate: "desc" },
            take: 200,
          })
        : Promise.resolve([]),
      canKarigar
        ? prisma.karigar.findMany({
            where: { businessId: tenantId },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
      canKarigar
        ? prisma.karigarTransaction.findMany({
            where: { karigar: { businessId: tenantId } },
            include: { karigar: { select: { name: true } } },
            orderBy: { date: "desc" },
            take: 200,
          })
        : Promise.resolve([]),
      canKarigar
        ? prisma.jobCard.findMany({
            where: { businessId: tenantId },
            orderBy: { createdAt: "desc" },
            take: 200,
          })
        : Promise.resolve([]),
      canPurchases
        ? prisma.supplier.findMany({
            where: { businessId: tenantId },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
      canPurchases
        ? prisma.purchaseInvoice.findMany({
            where: { businessId: tenantId },
            include: { items: true },
            orderBy: { invoiceDate: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      canPurchases
        ? prisma.supplierPayment.findMany({
            where: { businessId: tenantId },
            include: { supplier: { select: { name: true } } },
            orderBy: { date: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      canWholesale
        ? prisma.consignmentMemo.findMany({
            where: { businessId: tenantId },
            include: { items: true },
            orderBy: { issueDate: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      canWholesale
        ? prisma.b2BPartner.findMany({
            where: { businessId: tenantId },
            include: { _count: { select: { memos: true } } },
            orderBy: { businessName: "asc" },
          })
        : Promise.resolve([]),
      canRepairs
        ? prisma.repairJob.findMany({
            where: { businessId: tenantId },
            orderBy: { intakeDate: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      canRepairs
        ? prisma.customBookingOrder.findMany({
            where: { businessId: tenantId },
            orderBy: { createdAt: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      canStaff
        ? prisma.staffMember.findMany({
            where: { businessId: tenantId },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
      canStaff
        ? prisma.staffPayment.findMany({
            where: { businessId: tenantId },
            include: { staff: { select: { name: true } } },
            orderBy: { date: "desc" },
            take: 200,
          })
        : Promise.resolve([]),
      canStaff
        ? prisma.staffSalaryPeriod.findMany({
            where: { businessId: tenantId },
            orderBy: { monthYear: "desc" },
            take: 300,
          })
        : Promise.resolve([]),
      prisma.showroomMasterSettings.findUnique({
        where: { businessId: tenantId },
      }),
    ]);

    const rateRecord = mapDbRatesToRecord(metalRatesRaw, tenantId);

    return finalizeJsonWithMeta(
      {
        success: true,
        mode: "full",
        tenantId,
        branchId,
        tenants: business ? [mapDbBusinessToTenant(business)] : [],
        rates: rateRecord,
        stockItems: stockRaw.map((row) => redactStockItemForPermissions(mapDbStockItem(row), perms)),
        invoices: invoicesRaw.map((inv) => mapDbInvoice(inv, business)),
        customers: customersRaw.map(mapDbCustomer),
        ...(isOwnerOrAdmin
          ? {
              accounts: accountsRaw.map(mapDbAccount),
              expenses: expensesRaw.map(mapDbExpense),
              dailyClosings: closingsRaw.map(mapDbClosing),
              suppliers: suppliersRaw.map(mapDbSupplier),
              purchases: purchasesRaw.map(mapDbPurchase),
              supplierPayments: supplierPaymentsRaw.map(mapDbSupplierPayment),
              staff: staffRaw.map(mapDbStaffMember),
              staffPayments: staffPaymentsRaw.map(mapDbStaffPayment),
              staffSalaryPeriods: staffSalaryPeriodsRaw.map(mapDbStaffSalaryPeriod),
            }
          : {}),
        girviLoans: girviRaw.map(mapDbGirviLoan),
        karigars: karigarsRaw.map(mapDbKarigar),
        karigarTxns: karigarTxnsRaw.map(mapDbKarigarTxn),
        jobCards: jobCardsRaw.map(mapDbJobCard),
        memos: memosRaw.map(mapDbMemo),
        b2bPartners: b2bPartnersRaw.map(mapDbB2BPartner),
        repairs: repairsRaw.map(mapDbRepair),
        bookings: bookingsRaw.map(mapDbBooking),
        settings: redactSettingsForPermissions(mapDbSettings(settingsRaw, tenantId, business), perms),
      },
      { mode: "full", queryCount }
    );
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Failed to bootstrap workspace from Neon PostgreSQL.", details: String(error) },
      { status: 500 }
    );
  }
}
