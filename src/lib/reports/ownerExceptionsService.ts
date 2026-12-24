import Decimal from "decimal.js";
import { toIstDateString } from "@/lib/datePolicy";

export interface OwnerExceptionItem {
  id: string;
  category:
    | "SALES_COLLECTION"
    | "CASH_VARIANCE"
    | "BANK_UNMATCHED"
    | "OFFLINE_SYNC"
    | "STOCK_AUDIT"
    | "KARIGAR_OVERDUE"
    | "GIRVI_OVERDUE"
    | "SUPPLIER_PAYABLE"
    | "REPAIR_BOOKING_DUE"
    | "FAILED_JOB"
    | "PENDING_APPROVAL";
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "INFO";
  title: string;
  detail: string;
  metricLabel?: string;
  href: string;
}

export interface OwnerExceptionsSummary {
  generatedAt: string;
  counts: {
    critical: number;
    high: number;
    medium: number;
    total: number;
  };
  kpis: {
    todaySalesInr: number;
    outstandingReceivablesInr: number;
    unmatchedBankCount: number;
    cashVarianceCount: number;
    offlinePendingOrFailedCount: number;
    openAuditDiscrepancyCount: number;
    overdueGirviCount: number;
    overdueRepairsAndBookingsCount: number;
    pendingApprovalCount: number;
    supplierPayableInr: number;
  };
  exceptions: OwnerExceptionItem[];
}

function num(v: any): number {
  const d = new Decimal(v === null || v === undefined ? 0 : String(v));
  return d.isFinite() ? d.toNumber() : 0;
}

export async function computeOwnerExceptionsInTx(
  tx: any,
  businessId: string,
  branchId?: string | null
): Promise<OwnerExceptionsSummary> {
  const now = new Date();
  const todayIst = toIstDateString(now);
  const branchWhere = branchId ? { branchId } : {};
  const exceptions: OwnerExceptionItem[] = [];

  // 1. Receivables & today's sales
  const [recentInvoices, unpaidInvoices] = await Promise.all([
    tx.invoice?.findMany
      ? tx.invoice.findMany({
          where: { businessId, ...branchWhere, status: "FINALIZED" },
          orderBy: { invoiceDate: "desc" },
          take: 100,
          select: { id: true, invoiceNumber: true, grandTotal: true, balanceDue: true, invoiceDate: true, discountTotal: true },
        })
      : [],
    tx.invoice?.findMany
      ? tx.invoice.findMany({
          where: { businessId, ...branchWhere, status: "FINALIZED", balanceDue: { gt: 0 } },
          select: { id: true, invoiceNumber: true, customerName: true, balanceDue: true },
          take: 25,
        })
      : [],
  ]);

  const todaySalesInr = recentInvoices
    .filter((i: any) => toIstDateString(new Date(i.invoiceDate)) === todayIst)
    .reduce((acc: number, i: any) => acc + num(i.grandTotal), 0);

  const outstandingReceivablesInr = unpaidInvoices.reduce(
    (acc: number, i: any) => acc + num(i.balanceDue),
    0
  );

  if (unpaidInvoices.length > 0) {
    exceptions.push({
      id: "ex-unpaid-invoices",
      category: "SALES_COLLECTION",
      severity: outstandingReceivablesInr >= 100000 ? "HIGH" : "MEDIUM",
      title: `${unpaidInvoices.length} Customer Invoices Have Pending Balance`,
      detail: `Total receivable ₹${outstandingReceivablesInr.toLocaleString("en-IN")} across active finalized bills.`,
      metricLabel: `₹${Math.round(outstandingReceivablesInr).toLocaleString("en-IN")}`,
      href: "/invoices",
    });
  }

  // 2. Cash Drawer Variances
  const cashVariances = tx.dailyCashClosing?.findMany
    ? await tx.dailyCashClosing.findMany({
        where: {
          businessId,
          ...branchWhere,
          status: { not: "REVERSED" },
          OR: [{ discrepancy: { gt: 1 } }, { discrepancy: { lt: -1 } }],
        },
        orderBy: { closedAt: "desc" },
        take: 10,
      })
    : [];

  for (const cv of cashVariances) {
    const disc = num(cv.discrepancy);
    exceptions.push({
      id: `ex-cash-${cv.id}`,
      category: "CASH_VARIANCE",
      severity: Math.abs(disc) >= 1000 ? "CRITICAL" : "HIGH",
      title: `Cash Drawer Variance (${disc < 0 ? "Short" : "Excess"} ₹${Math.abs(disc).toLocaleString("en-IN")})`,
      detail: `Closing date ${toIstDateString(new Date(cv.closingDate))} · Shift ${cv.shiftLabel || "FULL_DAY"}`,
      metricLabel: `${disc < 0 ? "-" : "+"}₹${Math.abs(disc).toLocaleString("en-IN")}`,
      href: "/accounts",
    });
  }

  // 3. Unmatched / Ambiguous / Disputed Bank & UPI Statement Lines
  const unmatchedBank = tx.bankStatementLine?.findMany
    ? await tx.bankStatementLine.findMany({
        where: {
          businessId,
          ...branchWhere,
          status: { in: ["UNMATCHED", "AMBIGUOUS", "DISPUTED", "PARTIAL"] },
        },
        orderBy: { txnDate: "desc" },
        take: 25,
      })
    : [];

  if (unmatchedBank.length > 0) {
    const totalUnmatched = unmatchedBank.reduce(
      (acc: number, l: any) => acc + Math.max(0, num(l.amount) - num(l.matchedAmount)),
      0
    );
    const hasDisputed = unmatchedBank.some((l: any) => l.status === "DISPUTED" || l.status === "AMBIGUOUS");
    exceptions.push({
      id: "ex-bank-recon",
      category: "BANK_UNMATCHED",
      severity: hasDisputed ? "CRITICAL" : "HIGH",
      title: `${unmatchedBank.length} Unmatched / Disputed Bank & UPI Lines`,
      detail: `₹${Math.round(totalUnmatched).toLocaleString("en-IN")} awaiting statement reconciliation.`,
      metricLabel: `${unmatchedBank.length} lines`,
      href: "/accounts",
    });
  }

  // 4. Offline Outbox Failed/Conflicted Mutations
  const syncFailures = tx.offlineOutboxMutation?.findMany
    ? await tx.offlineOutboxMutation.findMany({
        where: {
          businessId,
          status: { in: ["QUEUED", "FAILED", "CONFLICT"] },
        },
        take: 25,
      })
    : [];

  const conflictSyncCount = syncFailures.filter((s: any) => s.status === "FAILED" || s.status === "CONFLICT").length;
  if (syncFailures.length > 0) {
    exceptions.push({
      id: "ex-offline-sync",
      category: "OFFLINE_SYNC",
      severity: conflictSyncCount > 0 ? "CRITICAL" : "MEDIUM",
      title: `${syncFailures.length} Pending or Conflicted Offline Counter Mutations`,
      detail: `${conflictSyncCount} require conflict resolution; ${syncFailures.length - conflictSyncCount} queued.`,
      metricLabel: `${syncFailures.length} queued`,
      href: "/pos",
    });
  }

  // 5. Open / Pending / Discrepancy Physical Stock Audits
  const openAudits = tx.stockAuditSession?.findMany
    ? await tx.stockAuditSession.findMany({
        where: {
          businessId,
          ...branchWhere,
          OR: [{ status: { in: ["IN_PROGRESS", "PENDING_REVIEW"] } }, { missingCount: { gt: 0 } }],
        },
        orderBy: { startedAt: "desc" },
        take: 10,
      })
    : [];

  for (const aud of openAudits) {
    exceptions.push({
      id: `ex-audit-${aud.id}`,
      category: "STOCK_AUDIT",
      severity: aud.status === "PENDING_REVIEW" || aud.missingCount > 0 ? "HIGH" : "MEDIUM",
      title: `Stock Audit ${aud.auditNumber} (${aud.status})`,
      detail: `Tray ${aud.trayLocation} · Missing: ${aud.missingCount} · Unexpected: ${aud.unexpectedCount} · Variance: ${num(aud.netVarianceGrams).toFixed(3)}g`,
      metricLabel: `${aud.missingCount} missing`,
      href: "/inventory",
    });
  }

  // 6. Karigar Overdue Job Cards / High Fine Balances
  const karigars = tx.karigar?.findMany
    ? await tx.karigar.findMany({
        where: { businessId, OR: [{ pureGoldBalanceGrams: { gt: 50 } }, { pureSilverBalance: { gt: 500 } }] },
        take: 10,
      })
    : [];
  const overdueJobCards = tx.jobCard?.findMany
    ? await tx.jobCard.findMany({
        where: { businessId, status: { notIn: ["completed", "cancelled"] }, dueDate: { lt: now } },
        include: { karigar: { select: { name: true } } },
        take: 10,
      })
    : [];

  if (overdueJobCards.length > 0 || karigars.length > 0) {
    exceptions.push({
      id: "ex-karigar-exposure",
      category: "KARIGAR_OVERDUE",
      severity: overdueJobCards.length > 0 ? "HIGH" : "MEDIUM",
      title: `${overdueJobCards.length} Overdue Karigar Job Cards · ${karigars.length} High Metal Balances`,
      detail: `Review artisan custody metal & overdue manufacturing deadlines.`,
      metricLabel: `${overdueJobCards.length} overdue`,
      href: "/karigar",
    });
  }

  // 7. Overdue Girvi Loans
  const overdueGirvis = tx.girviLoan?.findMany
    ? await tx.girviLoan.findMany({
        where: { businessId, status: "ACTIVE", dueDate: { lt: now } },
        select: { id: true, loanNumber: true, customerName: true, principalAmount: true },
        take: 25,
      })
    : [];
  if (overdueGirvis.length > 0) {
    const overduePrin = overdueGirvis.reduce((acc: number, g: any) => acc + num(g.principalAmount), 0);
    exceptions.push({
      id: "ex-girvi-overdue",
      category: "GIRVI_OVERDUE",
      severity: "HIGH",
      title: `${overdueGirvis.length} Overdue Active Girvi Loans`,
      detail: `Principal ₹${Math.round(overduePrin).toLocaleString("en-IN")} past maturity date.`,
      metricLabel: `${overdueGirvis.length} loans`,
      href: "/girvi",
    });
  }

  // 8. Supplier Payables Due
  const suppliers = tx.supplier?.findMany
    ? await tx.supplier.findMany({
        where: { businessId, outstandingDue: { gt: 0 } },
        select: { id: true, name: true, outstandingDue: true },
        take: 25,
      })
    : [];
  const supplierPayableInr = suppliers.reduce((acc: number, s: any) => acc + num(s.outstandingDue), 0);
  if (suppliers.length > 0) {
    exceptions.push({
      id: "ex-supplier-due",
      category: "SUPPLIER_PAYABLE",
      severity: supplierPayableInr >= 200000 ? "HIGH" : "MEDIUM",
      title: `Supplier Payables Due Across ${suppliers.length} Bullion/Wholesale Parties`,
      detail: `Outstanding supplier balance: ₹${Math.round(supplierPayableInr).toLocaleString("en-IN")}.`,
      metricLabel: `₹${Math.round(supplierPayableInr).toLocaleString("en-IN")}`,
      href: "/purchases",
    });
  }

  // 9. Due / Overdue Repairs & Custom Bookings
  const [overdueRepairs, overdueBookings] = await Promise.all([
    tx.repairJob?.count
      ? tx.repairJob.count({
          where: { businessId, status: { notIn: ["delivered", "cancelled"] }, deliveryPromiseDate: { lt: now } },
        })
      : 0,
    tx.customBookingOrder?.count
      ? tx.customBookingOrder.count({
          where: { businessId, status: { notIn: ["delivered", "cancelled"] }, targetDeliveryDate: { lt: now } },
        })
      : 0,
  ]);
  const overdueRepairsAndBookingsCount = Number(overdueRepairs || 0) + Number(overdueBookings || 0);
  if (overdueRepairsAndBookingsCount > 0) {
    exceptions.push({
      id: "ex-repairs-bookings-due",
      category: "REPAIR_BOOKING_DUE",
      severity: "HIGH",
      title: `${overdueRepairsAndBookingsCount} Customer Repairs/Bookings Past Promised Date`,
      detail: `${overdueRepairs} repairs & ${overdueBookings} custom bookings require customer follow-up.`,
      metricLabel: `${overdueRepairsAndBookingsCount} due`,
      href: "/repairs",
    });
  }

  // 10. Failed Notification / Outbox Jobs
  const failedJobs = tx.platformOutboxEvent?.count
    ? await tx.platformOutboxEvent.count({
        where: { businessId, status: "FAILED" },
      })
    : 0;
  if (failedJobs > 0) {
    exceptions.push({
      id: "ex-failed-jobs",
      category: "FAILED_JOB",
      severity: "MEDIUM",
      title: `${failedJobs} Failed Background Outbox Jobs`,
      detail: `Inspect platform notification or entitlement delivery failures.`,
      metricLabel: `${failedJobs} failed`,
      href: "/settings",
    });
  }

  // 11. Pending Approval Requests
  const pendingApprovals = tx.approvalRequest?.findMany
    ? await tx.approvalRequest.findMany({
        where: { businessId, ...branchWhere, status: "PENDING" },
        orderBy: { createdAt: "desc" },
        take: 15,
      })
    : [];
  if (pendingApprovals.length > 0) {
    exceptions.push({
      id: "ex-pending-approvals",
      category: "PENDING_APPROVAL",
      severity: "HIGH",
      title: `${pendingApprovals.length} Exceptions Awaiting Owner/Manager Approval`,
      detail: `Pending requests across discounts, refunds, rate overrides, or adjustments.`,
      metricLabel: `${pendingApprovals.length} pending`,
      href: "/approvals",
    });
  }

  const severityOrder: Record<OwnerExceptionItem["severity"], number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    INFO: 3,
  };
  exceptions.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  const counts = {
    critical: exceptions.filter((e) => e.severity === "CRITICAL").length,
    high: exceptions.filter((e) => e.severity === "HIGH").length,
    medium: exceptions.filter((e) => e.severity === "MEDIUM").length,
    total: exceptions.length,
  };

  return {
    generatedAt: now.toISOString(),
    counts,
    kpis: {
      todaySalesInr: Math.round(todaySalesInr),
      outstandingReceivablesInr: Math.round(outstandingReceivablesInr),
      unmatchedBankCount: unmatchedBank.length,
      cashVarianceCount: cashVariances.length,
      offlinePendingOrFailedCount: syncFailures.length,
      openAuditDiscrepancyCount: openAudits.length,
      overdueGirviCount: overdueGirvis.length,
      overdueRepairsAndBookingsCount,
      pendingApprovalCount: pendingApprovals.length,
      supplierPayableInr: Math.round(supplierPayableInr),
    },
    exceptions,
  };
}
