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

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const tenantId = session.businessId;
    const perms = getSessionPermissions(session);
    const branchId = await requireBranchScope(request, session);

    const canAccounts = Boolean(perms.VIEW_OWNER_REPORTS);
    const canGirvi = Boolean(perms.MANAGE_GIRVI || perms.VIEW_OWNER_REPORTS);
    const canKarigar = Boolean(perms.MANAGE_KARIGAR);
    const canPurchases = Boolean(perms.VIEW_PURCHASE_COSTS);
    const canWholesale = Boolean(perms.VIEW_PURCHASE_COSTS || perms.MANAGE_INVENTORY);
    const canRepairs = Boolean(perms.MANAGE_REPAIRS || perms.FINALIZE_RETAIL_BILL || perms.MANAGE_INVENTORY);
    const canStaff = Boolean(perms.MANAGE_EMPLOYEES);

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
            include: { pledgedOrnaments: true },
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

    return NextResponse.json({
      success: true,
      tenantId,
      tenants: business ? [mapDbBusinessToTenant(business)] : [],
      rates: rateRecord,
      stockItems: stockRaw.map((row) => redactStockItemForPermissions(mapDbStockItem(row), perms)),
      invoices: invoicesRaw.map((inv) => mapDbInvoice(inv, business)),
      customers: customersRaw.map(mapDbCustomer),
      accounts: accountsRaw.map(mapDbAccount),
      expenses: expensesRaw.map(mapDbExpense),
      dailyClosings: closingsRaw.map(mapDbClosing),
      girviLoans: girviRaw.map(mapDbGirviLoan),
      karigars: karigarsRaw.map(mapDbKarigar),
      karigarTxns: karigarTxnsRaw.map(mapDbKarigarTxn),
      jobCards: jobCardsRaw.map(mapDbJobCard),
      suppliers: suppliersRaw.map(mapDbSupplier),
      purchases: purchasesRaw.map(mapDbPurchase),
      supplierPayments: supplierPaymentsRaw.map(mapDbSupplierPayment),
      memos: memosRaw.map(mapDbMemo),
      b2bPartners: b2bPartnersRaw.map(mapDbB2BPartner),
      repairs: repairsRaw.map(mapDbRepair),
      bookings: bookingsRaw.map(mapDbBooking),
      staff: staffRaw.map(mapDbStaffMember),
      staffPayments: staffPaymentsRaw.map(mapDbStaffPayment),
      staffSalaryPeriods: staffSalaryPeriodsRaw.map(mapDbStaffSalaryPeriod),
      settings: redactSettingsForPermissions(mapDbSettings(settingsRaw, tenantId, business), perms),
    });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Failed to bootstrap workspace from Neon PostgreSQL.", details: String(error) },
      { status: 500 }
    );
  }
}
