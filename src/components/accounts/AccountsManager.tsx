"use client";

import React, { useState } from "react";
import {
  Account,
  ShopExpense,
  RecordExpenseInput,
  DailyCashClosing,
  ClosingPreviewData,
  CashClosingShiftLabel,
  RecordCashClosingInput,
  CashDenominationBreakdown,
  ExpenseCategory,
} from "../../modules/accounts/types";
import {
  calculateDenominationTotal,
  recordExpense as storeRecordExpense,
  recordDailyCashClosing as storeRecordClosing,
  getSavedJournalEntries,
} from "../../modules/accounts/store";
import { toIstDateString } from "../../lib/datePolicy";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { SupplierPaymentRecord } from "../../modules/suppliers/types";
import { GirviLoan } from "../../modules/girvi/types";
import { KarigarTransaction } from "../../modules/karigar/types";
import { StaffPaymentRecord } from "../../modules/staff/types";
import { formatINR } from "../../lib/formatters";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassInput } from "../glass/GlassInput";
import { GlassDialog } from "../glass/GlassDialog";
import { BankReconciliationPanel } from "./BankReconciliationPanel";
import {
  BookOpen,
  Plus,
  Search,
  Receipt,
  Scale,
  Coins,
  CheckCircle2,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Landmark,
  Calendar,
  Lock,
  Wallet,
  Coffee,
  Package,
  Zap,
  Users,
  Printer,
  RotateCcw,
  RefreshCw,
  AlertCircle,
} from "lucide-react";

export interface AccountsManagerProps {
  accounts: Account[];
  expenses: ShopExpense[];
  dailyClosings: DailyCashClosing[];
  invoices?: FinalizedInvoice[];
  supplierPayments?: SupplierPaymentRecord[];
  girviLoans?: GirviLoan[];
  karigarTxns?: KarigarTransaction[];
  staffPayments?: StaffPaymentRecord[];
  onRecordExpense?: (input: RecordExpenseInput) => void;
  onRecordClosing?: (input: RecordCashClosingInput) => Promise<void> | void;
  onPreviewClosing?: (shiftLabel: string) => Promise<ClosingPreviewData>;
  onReverseClosing?: (closingId: string, reason: string) => Promise<void>;
  onFetchBranchReconciliation?: () => Promise<{
    branchScopeKey: string;
    openWindow: {
      istDate: string;
      openingCash: number;
      cashSales: number;
      cashAdvances: number;
      supplierCashPaid: number;
      karigarCashPaid: number;
      cashExpenses: number;
      expectedCash: number;
    };
    lockedClosingCount: number;
    latestLockedPhysicalCash: number | null;
    cumulativeDiscrepancy: number;
  }>;
  shopName: string;
  tenantId?: string;
  currentUser?: string;
}

export const AccountsManager: React.FC<AccountsManagerProps> = ({
  accounts: initialAccounts,
  expenses: initialExpenses,
  dailyClosings: initialClosings,
  invoices = [],
  supplierPayments = [],
  girviLoans = [],
  karigarTxns = [],
  staffPayments = [],
  onRecordExpense,
  onRecordClosing,
  onPreviewClosing,
  onReverseClosing,
  onFetchBranchReconciliation,
  shopName,
  tenantId,
  currentUser = "Harshit Raj (Owner)",
}) => {
  const [branchRecon, setBranchRecon] = useState<{
    branchScopeKey: string;
    openWindow: {
      istDate: string;
      openingCash: number;
      cashSales: number;
      cashAdvances: number;
      supplierCashPaid: number;
      karigarCashPaid: number;
      cashExpenses: number;
      expectedCash: number;
    };
    lockedClosingCount: number;
    latestLockedPhysicalCash: number | null;
    cumulativeDiscrepancy: number;
  } | null>(null);
  const [isLoadingRecon, setIsLoadingRecon] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "closing" | "daybook" | "expenses" | "chart" | "bank_reconcile"
  >("closing");
  const [searchQuery, setSearchQuery] = useState("");
  const [dayBookDate, setDayBookDate] = useState<string>("");

  const [accounts, setAccounts] = useState<Account[]>(initialAccounts);
  const [expenses, setExpenses] = useState<ShopExpense[]>(initialExpenses);
  const [dailyClosings, setDailyClosings] = useState<DailyCashClosing[]>(initialClosings);

  // Synchronize with incoming props
  React.useEffect(() => {
    setAccounts(initialAccounts);
  }, [initialAccounts]);
  React.useEffect(() => {
    setExpenses(initialExpenses);
  }, [initialExpenses]);
  React.useEffect(() => {
    setDailyClosings(initialClosings);
  }, [initialClosings]);

  // Modals
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isClosingModalOpen, setIsClosingModalOpen] = useState(false);

  // New Expense Form State
  const [expCategory, setExpCategory] = useState<ExpenseCategory>(
    "Customer Refreshments (चाय-पानी)"
  );
  const [expAmount, setExpAmount] = useState("");
  const [expMode, setExpMode] = useState<"Cash" | "Bank Current A/C" | "UPI Business">("Cash");
  const [expPaidTo, setExpPaidTo] = useState("");
  const [expVoucher, setExpVoucher] = useState("");
  const [expNotes, setExpNotes] = useState("");

  // Live Today Aggregates derived in canonical IST (+05:30)
  const todayStr = toIstDateString();
  const latestLockedClosing = dailyClosings.find(
    (c) => c.status !== "REVERSED" && !c.reversesClosingId && !dailyClosings.some((rev) => rev.reversesClosingId === c.id)
  );
  const lastClosing = latestLockedClosing || dailyClosings[0];

  const todayCashSales = invoices
    .filter((inv) => toIstDateString(inv.invoiceDate) === todayStr)
    .reduce(
      (sum, inv) =>
        sum +
        (inv.payments || [])
          .filter((p) => p.method === "Cash")
          .reduce((ps, p) => ps + (Number(p.amount) || 0), 0),
      0
    );

  const todayDigitalSales = invoices
    .filter((inv) => toIstDateString(inv.invoiceDate) === todayStr)
    .reduce(
      (sum, inv) =>
        sum +
        (inv.payments || [])
          .filter((p) => p.method !== "Cash" && p.method !== "Customer Credit")
          .reduce((ps, p) => ps + (Number(p.amount) || 0), 0),
      0
    );

  const todaySupplierCash = supplierPayments
    .filter((p) => toIstDateString(p.date) === todayStr && p.method === "Cash")
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const todayKarigarCash = karigarTxns
    .filter((t) => toIstDateString(t.date) === todayStr && t.type === "labour_payment")
    .reduce((sum, t) => sum + Math.abs(Number(t.paymentAmount ?? t.labourAmount ?? 0)), 0);

  const todayExpensesTotal = expenses
    .filter((e) => toIstDateString(e.date) === todayStr)
    .reduce((sum, e) => sum + e.amount, 0);

  const todayCashExpenses = expenses
    .filter((e) => toIstDateString(e.date) === todayStr && e.paymentMode === "Cash")
    .reduce((sum, e) => sum + e.amount, 0);

  // Daily Cash Closing Form & Server Preview State
  const [shiftLabel, setShiftLabel] = useState<CashClosingShiftLabel>("FULL_DAY");
  const [previewData, setPreviewData] = useState<ClosingPreviewData | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [closingError, setClosingError] = useState<string | null>(null);
  const [isClosingSubmitting, setIsClosingSubmitting] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<DailyCashClosing | null>(null);
  const [reverseReason, setReverseReason] = useState("Cash drawer recount correction");
  const [isReversing, setIsReversing] = useState(false);

  const [closingDate, setClosingDate] = useState(todayStr);
  const [openingCash, setOpeningCash] = useState(() =>
    String(lastClosing?.physicalCash ?? 50000)
  );
  const [cashSales, setCashSales] = useState(() => String(todayCashSales));
  const [cashAdvances, setCashAdvances] = useState("0");
  const [supplierCash, setSupplierCash] = useState(() => String(todaySupplierCash));
  const [karigarCash, setKarigarCash] = useState(() => String(todayKarigarCash));
  const [cashExpensesVal, setCashExpensesVal] = useState(() => String(todayCashExpenses));
  const [varianceReason, setVarianceReason] = useState("");
  const [closingNotes, setClosingNotes] = useState("");

  const loadClosingPreview = React.useCallback(
    async (shift: CashClosingShiftLabel) => {
      if (!onPreviewClosing) return;
      setIsLoadingPreview(true);
      setClosingError(null);
      try {
        const preview = await onPreviewClosing(shift);
        setPreviewData(preview);
        setClosingDate(preview.istDate);
        setOpeningCash(String(preview.openingCash));
        setCashSales(String(preview.cashSales));
        setCashAdvances(String(preview.cashAdvances));
        setSupplierCash(String(preview.supplierCashPaid));
        setKarigarCash(String(preview.karigarCashPaid));
        setCashExpensesVal(String(preview.cashExpenses));
      } catch (err) {
        setClosingError(err instanceof Error ? err.message : "Failed to load server cash preview");
      } finally {
        setIsLoadingPreview(false);
      }
    },
    [onPreviewClosing]
  );

  React.useEffect(() => {
    if (onPreviewClosing && activeTab === "closing") {
      void loadClosingPreview(shiftLabel);
    }
  }, [onPreviewClosing, activeTab, shiftLabel, loadClosingPreview]);

  const syncGallaFromTodayBills = () => {
    if (onPreviewClosing) {
      void loadClosingPreview(shiftLabel);
      return;
    }
    setOpeningCash(String(lastClosing?.physicalCash ?? 50000));
    setCashSales(String(todayCashSales));
    setSupplierCash(String(todaySupplierCash));
    setKarigarCash(String(todayKarigarCash));
    setCashExpensesVal(String(todayCashExpenses));
  };

  // Physical Denomination Counters
  const [denominations, setDenominations] = useState<CashDenominationBreakdown>({
    count500: 0,
    count200: 0,
    count100: 0,
    count50: 0,
    count20: 0,
    count10: 0,
    coinsTotal: 0,
  });

  const updateCount = (key: keyof CashDenominationBreakdown, val: number) => {
    setDenominations((prev) => ({
      ...prev,
      [key]: Math.max(0, val),
    }));
  };

  // Arithmetic for Closing (server preview authoritative when available)
  const numOpening = previewData ? previewData.openingCash : parseFloat(openingCash) || 0;
  const numSales = previewData ? previewData.cashSales : parseFloat(cashSales) || 0;
  const numAdvances = previewData ? previewData.cashAdvances : parseFloat(cashAdvances) || 0;
  const numSupplier = previewData ? previewData.supplierCashPaid : parseFloat(supplierCash) || 0;
  const numKarigar = previewData ? previewData.karigarCashPaid : parseFloat(karigarCash) || 0;
  const numExp = previewData ? previewData.cashExpenses : parseFloat(cashExpensesVal) || 0;

  const expectedCash = previewData
    ? previewData.expectedCash
    : numOpening + numSales + numAdvances - numSupplier - numKarigar - numExp;
  const physicalCash = calculateDenominationTotal(denominations);
  const discrepancy = Number((physicalCash - expectedCash).toFixed(2));

  // Key Aggregates
  const cashInDrawerAccount = accounts.find((a) => a.code === "1010");
  const cashInDrawer = cashInDrawerAccount ? cashInDrawerAccount.balance : physicalCash;

  const bankAccount = accounts.find((a) => a.code === "1020");
  const upiAccount = accounts.find((a) => a.code === "1030");
  const totalDigitalBank = (bankAccount?.balance || 0) + (upiAccount?.balance || 0);

  // Action Handlers
  const handleExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(expAmount);
    if (!amountNum || isNaN(amountNum) || !expPaidTo.trim()) return;

    const input: RecordExpenseInput = {
      category: expCategory,
      amount: amountNum,
      paymentMode: expMode,
      paidTo: expPaidTo.trim(),
      voucherNumber: expVoucher.trim() || undefined,
      notes: expNotes.trim() || undefined,
      recordedBy: currentUser,
    };

    if (onRecordExpense) {
      onRecordExpense(input);
    } else {
      const created = storeRecordExpense(input, tenantId);
      setExpenses((prev) => [created, ...prev]);
    }

    setIsExpenseModalOpen(false);
    setExpAmount("");
    setExpPaidTo("");
    setExpNotes("");
  };

  const handleClosingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setClosingError(null);

    if (Math.abs(discrepancy) > 0.01 && !varianceReason.trim()) {
      setClosingError("Please enter a variance explanation before locking a closing with shortage/excess.");
      return;
    }

    const input: RecordCashClosingInput = {
      date: previewData?.istDate || closingDate,
      shiftLabel,
      targetEndAt: previewData?.effectiveEndAt,
      openingCash: numOpening,
      cashSales: numSales,
      cashAdvances: numAdvances,
      supplierCashPaid: numSupplier,
      karigarCashPaid: numKarigar,
      cashExpenses: numExp,
      physicalCash,
      denominations,
      varianceReason: varianceReason.trim() || undefined,
      notes: closingNotes.trim() || undefined,
      closedBy: currentUser,
    };

    if (onRecordClosing) {
      setIsClosingSubmitting(true);
      try {
        await onRecordClosing(input);
        setIsClosingModalOpen(false);
        setVarianceReason("");
        if (onPreviewClosing) void loadClosingPreview(shiftLabel);
      } catch (err) {
        setClosingError(err instanceof Error ? err.message : "Failed to lock cash closing");
      } finally {
        setIsClosingSubmitting(false);
      }
      return;
    }

    const recorded = storeRecordClosing(input, tenantId);
    setDailyClosings((prev) => {
      const filtered = prev.filter((c) => c.date !== recorded.date);
      return [recorded, ...filtered];
    });
    setAccounts((prev) =>
      prev.map((acc) => (acc.code === "1010" ? { ...acc, balance: physicalCash } : acc))
    );
    setIsClosingModalOpen(false);
  };

  const handleReverseClosingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !onReverseClosing) return;
    setClosingError(null);
    setIsReversing(true);
    try {
      await onReverseClosing(reverseTarget.id, reverseReason.trim() || "Recount requested");
      setReverseTarget(null);
      if (onPreviewClosing) void loadClosingPreview(shiftLabel);
    } catch (err) {
      setClosingError(err instanceof Error ? err.message : "Failed to reverse cash closing");
    } finally {
      setIsReversing(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]">
              <BookOpen size={18} />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Accounts &amp; Galla Cash Closing (रोकड़ मिलान)
            </h1>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Daily cash drawer reconciliation (रोकड़ मिलान), shop expenses &amp; ledger balance for {shopName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="secondary"
            size="sm"
            icon={<Plus size={14} />}
            onClick={() => setIsExpenseModalOpen(true)}
          >
            + Log Expense (दुकान खर्च)
          </GlassButton>
          <GlassButton
            variant="primary"
            size="sm"
            icon={<Lock size={14} />}
            onClick={() => setIsClosingModalOpen(true)}
          >
            Perform Cash Closing (रोकड़ मिलान)
          </GlassButton>
        </div>
      </div>

      {/* Aggregate Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider flex items-center justify-between">
            <span>Counter Cash Drawer (गल्ला रोकड़)</span>
            <Wallet size={13} className="text-[#DFC488]" />
          </span>
          <div className="text-2xl font-semibold text-[#DFC488] num-tabular">
            {formatINR(cashInDrawer)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Physical cash in counter vault (A/C 1010)
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider flex items-center justify-between">
            <span>Bank & UPI Balance (बैंक खाते)</span>
            <Landmark size={13} className="text-[var(--text-secondary)]" />
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular">
            {formatINR(totalDigitalBank)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            HDFC Current + ICICI Merchant UPI
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider flex items-center justify-between">
            <span>Today&apos;s Expenses (आज का खर्च)</span>
            <Receipt size={13} className="text-[var(--accent-coral)]" />
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-coral)] num-tabular">
            {formatINR(todayExpensesTotal)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Hospitality, hallmarking & packaging
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider flex items-center justify-between">
            <span>Last Cash Closing (पिछला मिलान)</span>
            <CheckCircle2 size={13} className="text-[var(--accent-emerald)]" />
          </span>
          <div className="text-sm font-semibold text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
            <GlassBadge
              variant={
                lastClosing?.status === "REVERSED"
                  ? "neutral"
                  : lastClosing && Math.abs(lastClosing.discrepancy) < 0.01
                  ? "emerald"
                  : lastClosing && lastClosing.discrepancy < 0
                  ? "coral"
                  : "gold"
              }
              size="sm"
            >
              {lastClosing?.status === "REVERSED"
                ? "Reversed (रद्द)"
                : lastClosing && Math.abs(lastClosing.discrepancy) < 0.01
                ? "रोकड़ पूर्ण मिलान (Tallied)"
                : lastClosing && lastClosing.discrepancy < 0
                ? `कमी / Short (-₹${Math.abs(lastClosing.discrepancy)})`
                : lastClosing
                ? `फाजिल / Excess (+₹${lastClosing.discrepancy})`
                : "No closing"}
            </GlassBadge>
          </div>
          <span className="text-[10px] text-[var(--text-tertiary)] block">
            {lastClosing
              ? `${lastClosing.date} (${lastClosing.shiftLabel || "FULL_DAY"} #${lastClosing.closingSequence ?? 1}) by ${lastClosing.closedBy}`
              : "Pending first daily closing"}
          </span>
        </div>
      </div>

      {/* Plain-Language Owner Galla Strip (No Accounting Jargon) */}
      <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-[var(--text-tertiary)] block">
              Today Cash Collected (नकद बिक्री)
            </span>
            <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400">
              +{formatINR(todayCashSales)}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-[var(--text-tertiary)] block">
              Today UPI / Bank Received
            </span>
            <span className="text-sm font-bold font-mono text-[var(--text-primary)]">
              +{formatINR(todayDigitalSales)}
            </span>
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-wider text-[var(--text-tertiary)] block">
              Expected Cash in Galla (गल्ला शेष)
            </span>
            <span className="text-sm font-bold font-mono text-[var(--accent-brand)]">
              {formatINR(expectedCash)}
            </span>
          </div>
        </div>

        <GlassButton
          variant="secondary"
          size="sm"
          onClick={syncGallaFromTodayBills}
          icon={<Zap size={13} />}
        >
          Auto-Fill from Today&apos;s Bills
        </GlassButton>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)]">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs">
          <button
            onClick={() => setActiveTab("closing")}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
              activeTab === "closing"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Galla Cash Tally (गल्ला मिलान)
          </button>
          <button
            onClick={() => setActiveTab("daybook")}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
              activeTab === "daybook"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Today&apos;s Transactions (रोजनामचा)
          </button>
          <button
            onClick={() => setActiveTab("expenses")}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
              activeTab === "expenses"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Shop Expenses (दुकान खर्च · {expenses.length})
          </button>
          <button
            onClick={() => setActiveTab("chart")}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
              activeTab === "chart"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            CA / Ledger Codes ({accounts.length})
          </button>
          <button
            onClick={() => setActiveTab("bank_reconcile")}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
              activeTab === "bank_reconcile"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Bank / UPI Recon
          </button>
        </div>

        <div className="relative flex-1 max-w-xs">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none"
          />
          <input
            type="text"
            placeholder="Search accounts, expenses, vouchers..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-black/30 border border-white/[0.08] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]/60"
          />
        </div>
      </div>

      {activeTab === "bank_reconcile" && <BankReconciliationPanel />}

      {/* Tab 1: Daily Cash Closing / रोकड़ मिलान */}
      {activeTab === "closing" && (
        <div className="space-y-6">
          {/* Quick Cash Reconciliation Interactive Console */}
          <GlassPanel className="p-5 space-y-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-3 border-b border-white/[0.05]">
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Coins size={18} className="text-[#DFC488]" />
                  IST Shift Cash Drawer Tally & Reconciliation (दैनिक रोकड़ मिलान)
                </h3>
                <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                  {previewData
                    ? `Server Window (${previewData.shiftLabel} · IST ${previewData.istDate}): ${new Date(previewData.effectiveStartAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} to ${new Date(previewData.effectiveEndAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}`
                    : "Reconcile continuous shift opening cash + inflows - outflows against physical counter note count."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-black/30 p-0.5 border border-white/[0.08] text-[11px]">
                  {(["MORNING", "EVENING", "FULL_DAY"] as const).map((shift) => (
                    <button
                      key={shift}
                      type="button"
                      onClick={() => setShiftLabel(shift)}
                      className={`px-2 py-1 rounded transition-colors ${
                        shiftLabel === shift
                          ? "bg-[#C5A059]/25 text-[#DFC488] font-semibold"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {shift === "FULL_DAY" ? "Full Day" : shift === "MORNING" ? "Morning" : "Evening"}
                    </button>
                  ))}
                </div>
                {onPreviewClosing && (
                  <GlassButton
                    variant="secondary"
                    size="sm"
                    icon={<RefreshCw size={13} className={isLoadingPreview ? "animate-spin" : ""} />}
                    onClick={() => void loadClosingPreview(shiftLabel)}
                    disabled={isLoadingPreview}
                  >
                    Refresh IST Ledger
                  </GlassButton>
                )}
                <GlassButton
                  variant="primary"
                  size="sm"
                  icon={<Lock size={14} />}
                  onClick={() => {
                    setClosingError(null);
                    setIsClosingModalOpen(true);
                    if (onPreviewClosing) void loadClosingPreview(shiftLabel);
                  }}
                >
                  Open Full Tally Form
                </GlassButton>
              </div>
            </div>

            {closingError && (
              <div className="p-3 rounded-xl bg-[var(--accent-coral)]/15 border border-[var(--accent-coral)]/40 text-xs text-[var(--accent-coral)] flex items-center gap-2">
                <AlertCircle size={15} />
                <span>{closingError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left Column: Cash Flow Statement */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  System Cash Flow Calculation (रोकड़ बही प्रवाह)
                </h4>
                <div className="p-4 rounded-xl bg-black/30 border border-white/[0.05] space-y-2 text-xs">
                  <div className="flex justify-between items-center py-1">
                    <span className="text-[var(--text-secondary)]">Opening Cash (सुबह का गल्ला):</span>
                    <span className="font-mono font-medium text-[var(--text-primary)]">
                      {formatINR(numOpening)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-1 text-[var(--accent-emerald)]">
                    <span>(+) Counter Cash Billing (नकद आभूषण बिक्री):</span>
                    <span className="font-mono font-medium">+{formatINR(numSales)}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 text-[var(--accent-emerald)]">
                    <span>(+) Customer Cash Advances (अग्रिम बयाना):</span>
                    <span className="font-mono font-medium">+{formatINR(numAdvances)}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 text-[var(--accent-coral)]">
                    <span>(-) Wholesale Supplier Cash (थोक सराफा भुगतान):</span>
                    <span className="font-mono font-medium">-{formatINR(numSupplier)}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 text-[var(--accent-coral)]">
                    <span>(-) Karigar Cash Labour (कारीगर मजदूरी भुगतान):</span>
                    <span className="font-mono font-medium">-{formatINR(numKarigar)}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 text-[var(--accent-coral)]">
                    <span>(-) Shop Petty Expenses (दुकान खर्च):</span>
                    <span className="font-mono font-medium">-{formatINR(numExp)}</span>
                  </div>

                  <div className="pt-2 border-t border-white/[0.08] flex justify-between items-center text-sm font-semibold">
                    <span className="text-[var(--text-primary)]">
                      Expected System Cash (बही शेष):
                    </span>
                    <span className="font-mono text-[#DFC488]">{formatINR(expectedCash)}</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Physical Denominations Counter */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Physical Drawer Count (नोटों की गिनती)
                  </h4>
                  <span className="text-xs font-mono font-bold text-[#DFC488]">
                    Counted: {formatINR(physicalCash)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-black/30 border border-white/[0.05] text-xs">
                  <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.04]">
                    <span className="text-[10px] text-[var(--text-tertiary)] block">₹500 Notes</span>
                    <div className="flex items-center gap-1 mt-1">
                      <input
                        type="number"
                        min="0"
                        value={denominations.count500}
                        onChange={(e) => updateCount("count500", parseInt(e.target.value) || 0)}
                        className="w-16 px-1.5 py-0.5 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs text-[var(--text-primary)]"
                      />
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        = ₹{((denominations.count500 || 0) * 500).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.04]">
                    <span className="text-[10px] text-[var(--text-tertiary)] block">₹200 Notes</span>
                    <div className="flex items-center gap-1 mt-1">
                      <input
                        type="number"
                        min="0"
                        value={denominations.count200}
                        onChange={(e) => updateCount("count200", parseInt(e.target.value) || 0)}
                        className="w-16 px-1.5 py-0.5 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs text-[var(--text-primary)]"
                      />
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        = ₹{((denominations.count200 || 0) * 200).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.04]">
                    <span className="text-[10px] text-[var(--text-tertiary)] block">₹100 Notes</span>
                    <div className="flex items-center gap-1 mt-1">
                      <input
                        type="number"
                        min="0"
                        value={denominations.count100}
                        onChange={(e) => updateCount("count100", parseInt(e.target.value) || 0)}
                        className="w-16 px-1.5 py-0.5 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs text-[var(--text-primary)]"
                      />
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        = ₹{((denominations.count100 || 0) * 100).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.04]">
                    <span className="text-[10px] text-[var(--text-tertiary)] block">₹50 Notes</span>
                    <div className="flex items-center gap-1 mt-1">
                      <input
                        type="number"
                        min="0"
                        value={denominations.count50}
                        onChange={(e) => updateCount("count50", parseInt(e.target.value) || 0)}
                        className="w-16 px-1.5 py-0.5 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs text-[var(--text-primary)]"
                      />
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        = ₹{((denominations.count50 || 0) * 50).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.04]">
                    <span className="text-[10px] text-[var(--text-tertiary)] block">₹20 & ₹10 Notes</span>
                    <div className="flex items-center gap-1 mt-1">
                      <input
                        type="number"
                        min="0"
                        value={denominations.count20}
                        onChange={(e) => updateCount("count20", parseInt(e.target.value) || 0)}
                        className="w-14 px-1.5 py-0.5 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs text-[var(--text-primary)]"
                      />
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        = ₹{((denominations.count20 || 0) * 20).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.04]">
                    <span className="text-[10px] text-[var(--text-tertiary)] block">Loose Coins (सिक्के)</span>
                    <div className="flex items-center gap-1 mt-1">
                      <input
                        type="number"
                        min="0"
                        value={denominations.coinsTotal}
                        onChange={(e) => updateCount("coinsTotal", parseInt(e.target.value) || 0)}
                        className="w-20 px-1.5 py-0.5 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs text-[var(--text-primary)]"
                      />
                      <span className="text-[10px] text-[var(--text-tertiary)]">₹</span>
                    </div>
                  </div>
                </div>

                {/* Status Tally Badge & Discrepancy Alert */}
                <div
                  className={`p-3 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                    discrepancy === 0
                      ? "bg-[var(--accent-emerald)]/10 border-[var(--accent-emerald)]/30 text-[var(--accent-emerald)]"
                      : discrepancy < 0
                      ? "bg-[var(--accent-coral)]/10 border-[var(--accent-coral)]/30 text-[var(--accent-coral)]"
                      : "bg-[#C5A059]/10 border-[#C5A059]/30 text-[#DFC488]"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {discrepancy === 0 ? (
                      <CheckCircle2 size={16} />
                    ) : (
                      <AlertTriangle size={16} />
                    )}
                    <span>
                      {discrepancy === 0
                        ? "रोकड़ पूर्ण मिलान (Perfect Tally - Difference ₹0)"
                        : discrepancy < 0
                        ? `रोकड़ में कमी (Shortage: -₹${Math.abs(discrepancy).toLocaleString("en-IN")})`
                        : `रोकड़ में फाजिल (Surplus: +₹${discrepancy.toLocaleString("en-IN")})`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {onFetchBranchReconciliation && (
                      <GlassButton
                        variant="secondary"
                        size="sm"
                        className="text-[11px] py-1 px-2"
                        disabled={isLoadingRecon}
                        onClick={async () => {
                          setIsLoadingRecon(true);
                          try {
                            const r = await onFetchBranchReconciliation();
                            setBranchRecon(r);
                          } finally {
                            setIsLoadingRecon(false);
                          }
                        }}
                      >
                        {isLoadingRecon ? "Checking GL..." : "Verify GL Reconciliation"}
                      </GlassButton>
                    )}
                    <GlassButton
                      variant="primary"
                      size="sm"
                      className="text-[11px] py-1 px-2"
                      onClick={() => setIsClosingModalOpen(true)}
                    >
                      Lock & Close Day
                    </GlassButton>
                  </div>
                </div>
                {branchRecon && (
                  <div className="p-3 rounded-xl bg-black/30 border border-white/[0.07] text-[11px] grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <span className="text-[var(--text-tertiary)] block">Branch Scope</span>
                      <span className="font-mono font-semibold text-[var(--text-primary)]">{branchRecon.branchScopeKey}</span>
                    </div>
                    <div>
                      <span className="text-[var(--text-tertiary)] block">Open Drawer Expected</span>
                      <span className="font-mono font-semibold text-[#DFC488]">{formatINR(branchRecon.openWindow.expectedCash)}</span>
                    </div>
                    <div>
                      <span className="text-[var(--text-tertiary)] block">Last Locked Count ({branchRecon.lockedClosingCount})</span>
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        {branchRecon.latestLockedPhysicalCash != null ? formatINR(branchRecon.latestLockedPhysicalCash) : "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-tertiary)] block">Cumulative Variance</span>
                      <span className="font-mono font-semibold text-emerald-400">{formatINR(branchRecon.cumulativeDiscrepancy)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </GlassPanel>

          {/* Historical Cash Closings Log */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Daily Cash Closing Audit Log (दैनिक रोकड़ मिलान इतिहास)
            </h3>
            <GlassPanel className="p-0 overflow-hidden">
              {/* Desktop Table View */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[11px] bg-white/[0.01]">
                      <th className="py-3 px-4 font-semibold">IST Date & Shift</th>
                      <th className="py-3 px-4 font-semibold text-right">Opening Cash</th>
                      <th className="py-3 px-4 font-semibold text-right">Cash Sales</th>
                      <th className="py-3 px-4 font-semibold text-right">Outflows</th>
                      <th className="py-3 px-4 font-semibold text-right">Physical Count</th>
                      <th className="py-3 px-4 font-semibold">Tally & Lock</th>
                      <th className="py-3 px-4 font-semibold">Verified By & Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {dailyClosings.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-xs text-[var(--text-tertiary)]">
                          No daily closings recorded yet.
                        </td>
                      </tr>
                    ) : (
                      dailyClosings.map((c) => {
                        const outflows = c.supplierCashPaid + c.karigarCashPaid + c.cashExpenses;
                        const isReversed = c.status === "REVERSED" || Boolean(c.reversesClosingId) || dailyClosings.some((rev) => rev.reversesClosingId === c.id);
                        const isLatestLocked = latestLockedClosing?.id === c.id && !isReversed;
                        const isTallied = Math.abs(c.discrepancy) < 0.01;
                        return (
                          <tr key={c.id} className="hover:bg-white/[0.02] transition-colors">
                            <td className="py-3 px-4 font-mono font-medium text-[var(--text-primary)]">
                              <div>{c.date}</div>
                              <div className="text-[10px] text-[var(--text-tertiary)]">
                                {c.shiftLabel || "FULL_DAY"} · #{c.closingSequence ?? 1}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono">
                              {formatINR(c.openingCash)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-[var(--accent-emerald)] font-semibold">
                              +{formatINR(c.cashSales)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-[var(--accent-coral)]">
                              -{formatINR(outflows)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-[#DFC488]">
                              {formatINR(c.physicalCash)}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex flex-wrap gap-1">
                                <GlassBadge
                                  variant={isReversed ? "neutral" : isTallied ? "emerald" : c.discrepancy < 0 ? "coral" : "gold"}
                                  size="sm"
                                >
                                  {isReversed
                                    ? "REVERSED"
                                    : isTallied
                                    ? "रोकड़ मिलान सही"
                                    : c.discrepancy < 0
                                    ? `कमी: -₹${Math.abs(c.discrepancy)}`
                                    : `अधिक: +₹${c.discrepancy}`}
                                </GlassBadge>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-[var(--text-secondary)]">
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <div>{c.closedBy}</div>
                                  {(c.varianceReason || c.notes) && (
                                    <div className="text-[10px] text-[var(--text-tertiary)] italic">
                                      {c.varianceReason || c.notes}
                                    </div>
                                  )}
                                </div>
                                {onReverseClosing && isLatestLocked && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReverseTarget(c);
                                      setReverseReason("Drawer recount needed");
                                      setClosingError(null);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--accent-coral)]/10 text-[var(--accent-coral)] hover:bg-[var(--accent-coral)]/20 text-[11px]"
                                  >
                                    <RotateCcw size={11} /> Reopen
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Stack View (< 640px) */}
              <div className="block sm:hidden divide-y divide-white/[0.04] p-3 space-y-3">
                {dailyClosings.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">
                    No daily closings recorded yet.
                  </div>
                ) : (
                  dailyClosings.map((c) => {
                    const outflows = c.supplierCashPaid + c.karigarCashPaid + c.cashExpenses;
                    const isReversed = c.status === "REVERSED" || Boolean(c.reversesClosingId) || dailyClosings.some((rev) => rev.reversesClosingId === c.id);
                    const isLatestLocked = latestLockedClosing?.id === c.id && !isReversed;
                    const isTallied = Math.abs(c.discrepancy) < 0.01;
                    return (
                      <div key={c.id} className="pt-3 first:pt-0 space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="font-mono font-medium text-xs text-[var(--text-primary)]">
                            {c.date} · {c.shiftLabel || "FULL_DAY"} #{c.closingSequence ?? 1}
                          </span>
                          <GlassBadge
                            variant={isReversed ? "neutral" : isTallied ? "emerald" : c.discrepancy < 0 ? "coral" : "gold"}
                            size="sm"
                          >
                            {isReversed
                              ? "REVERSED"
                              : isTallied
                              ? "मिलान सही"
                              : c.discrepancy < 0
                              ? `कमी: -₹${Math.abs(c.discrepancy)}`
                              : `अधिक: +₹${c.discrepancy}`}
                          </GlassBadge>
                        </div>
                        {onReverseClosing && isLatestLocked && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setReverseTarget(c);
                                setReverseReason("Drawer recount needed");
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--accent-coral)]/10 text-[var(--accent-coral)] text-[11px]"
                            >
                              <RotateCcw size={11} /> Reopen Shift
                            </button>
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-[10px] text-[var(--text-tertiary)] block">Opening Cash</span>
                            <span className="font-mono">{formatINR(c.openingCash)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-[var(--text-tertiary)] block">Physical Count</span>
                            <span className="font-mono font-bold text-[#DFC488]">{formatINR(c.physicalCash)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-[var(--text-tertiary)] block">Cash Sales</span>
                            <span className="font-mono text-[var(--accent-emerald)] font-semibold">+{formatINR(c.cashSales)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-[var(--text-tertiary)] block">Total Outflows</span>
                            <span className="font-mono text-[var(--accent-coral)]">-{formatINR(outflows)}</span>
                          </div>
                        </div>
                        <div className="text-[10px] text-[var(--text-tertiary)] flex justify-between pt-1">
                          <span>Verified by: {c.closedBy}</span>
                          {c.notes && <span className="italic">{c.notes}</span>}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </GlassPanel>
          </div>
        </div>
      )}

      {/* Tab 2: Shop Expense Book (दुकान खर्च बही) */}
      {activeTab === "expenses" && (
        <div className="space-y-4">
          <GlassPanel className="p-0 overflow-hidden">
            {/* Desktop Table View */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[11px] bg-white/[0.01]">
                    <th className="py-3 px-4 font-semibold">Date & Voucher</th>
                    <th className="py-3 px-4 font-semibold">Expense Category</th>
                    <th className="py-3 px-4 font-semibold">Paid To (व्यक्ति / फर्म)</th>
                    <th className="py-3 px-4 font-semibold">Payment Mode</th>
                    <th className="py-3 px-4 font-semibold text-right">Amount (₹)</th>
                    <th className="py-3 px-4 font-semibold">Remarks & Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {expenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-[var(--text-tertiary)]">
                        No expenses logged yet. Click &quot;+ Log Expense&quot; above.
                      </td>
                    </tr>
                  ) : (
                    expenses
                      .filter((exp) => {
                        const q = searchQuery.toLowerCase();
                        return (
                          exp.category.toLowerCase().includes(q) ||
                          exp.paidTo.toLowerCase().includes(q) ||
                          (exp.voucherNumber && exp.voucherNumber.toLowerCase().includes(q)) ||
                          (exp.notes && exp.notes.toLowerCase().includes(q))
                        );
                      })
                      .map((exp) => (
                        <tr key={exp.id} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3 px-4 font-mono">
                            <div>{new Date(exp.date).toLocaleDateString("en-IN")}</div>
                            <div className="text-[10px] text-[#DFC488] font-semibold">
                              {exp.voucherNumber}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-medium text-[var(--text-primary)]">
                            {exp.category}
                          </td>
                          <td className="py-3 px-4 text-[var(--text-primary)] font-semibold">
                            {exp.paidTo}
                          </td>
                          <td className="py-3 px-4">
                            <GlassBadge
                              variant={
                                exp.paymentMode === "Cash"
                                  ? "gold"
                                  : exp.paymentMode === "UPI Business"
                                  ? "emerald"
                                  : "neutral"
                              }
                              size="sm"
                            >
                              {exp.paymentMode}
                            </GlassBadge>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-[var(--accent-coral)]">
                            {formatINR(exp.amount)}
                          </td>
                          <td className="py-3 px-4 text-[11px] text-[var(--text-secondary)]">
                            <div>{exp.notes || "—"}</div>
                            <div className="text-[10px] text-[var(--text-tertiary)]">
                              By {exp.recordedBy || "Staff"}
                            </div>
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Stack View (< 640px) */}
            <div className="block sm:hidden divide-y divide-white/[0.04] p-3 space-y-3">
              {expenses.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">
                  No expenses logged yet.
                </div>
              ) : (
                expenses
                  .filter((exp) => {
                    const q = searchQuery.toLowerCase();
                    return (
                      exp.category.toLowerCase().includes(q) ||
                      exp.paidTo.toLowerCase().includes(q) ||
                      (exp.voucherNumber && exp.voucherNumber.toLowerCase().includes(q)) ||
                      (exp.notes && exp.notes.toLowerCase().includes(q))
                    );
                  })
                  .map((exp) => (
                    <div key={exp.id} className="pt-3 first:pt-0 space-y-1.5">
                      <div className="flex justify-between items-center">
                        <span className="font-mono text-xs font-semibold text-[#DFC488]">{exp.voucherNumber || "VOUCHER"}</span>
                        <span className="font-mono font-bold text-xs text-[var(--accent-coral)]">-{formatINR(exp.amount)}</span>
                      </div>
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-medium text-[var(--text-primary)]">{exp.category}</span>
                        <GlassBadge variant={exp.paymentMode === "Cash" ? "gold" : "emerald"} size="sm">{exp.paymentMode}</GlassBadge>
                      </div>
                      <div className="flex justify-between items-center text-[11px] text-[var(--text-secondary)]">
                        <span>Paid to: {exp.paidTo}</span>
                        <span className="text-[10px] text-[var(--text-tertiary)]">{new Date(exp.date).toLocaleDateString("en-IN")}</span>
                      </div>
                      {exp.notes && (
                        <div className="text-[10px] text-[var(--text-tertiary)] italic">{exp.notes}</div>
                      )}
                    </div>
                  ))
              )}
            </div>
          </GlassPanel>
        </div>
      )}

      {/* Tab 3: Chart of Accounts (खाता बही सूची) */}
      {activeTab === "chart" && (
        <div className="space-y-4">
          <GlassPanel className="p-0 overflow-hidden">
            {/* Desktop Table View */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[11px] bg-white/[0.01]">
                    <th className="py-3 px-4 font-semibold">Code</th>
                    <th className="py-3 px-4 font-semibold">Account Head (खाता नाम)</th>
                    <th className="py-3 px-4 font-semibold">Category Type</th>
                    <th className="py-3 px-4 font-semibold text-right">Balance</th>
                    <th className="py-3 px-4 font-semibold">Description / Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {accounts
                    .filter((acc) => {
                      const q = searchQuery.toLowerCase();
                      return (
                        acc.code.includes(q) ||
                        acc.name.toLowerCase().includes(q) ||
                        acc.nameHindi.includes(q) ||
                        acc.type.includes(q)
                      );
                    })
                    .map((acc) => {
                      const typeVariant: "gold" | "emerald" | "coral" | "neutral" =
                        acc.type === "asset"
                          ? "emerald"
                          : acc.type === "liability"
                          ? "coral"
                          : acc.type === "revenue"
                          ? "gold"
                          : "neutral";

                      return (
                        <tr key={acc.id} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-[#DFC488]">
                            {acc.code}
                          </td>
                          <td className="py-3 px-4 font-semibold text-[var(--text-primary)]">
                            <div>{acc.name}</div>
                            <div className="text-[11px] text-[var(--text-tertiary)] font-normal">
                              {acc.nameHindi}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <GlassBadge variant={typeVariant} size="sm">
                              {acc.type.toUpperCase()}
                            </GlassBadge>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-[var(--text-primary)]">
                            {formatINR(acc.balance)}
                          </td>
                          <td className="py-3 px-4 text-[11px] text-[var(--text-secondary)] max-w-sm">
                            {acc.notes || "—"}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Stack View (< 640px) */}
            <div className="block sm:hidden divide-y divide-white/[0.04] p-3 space-y-3">
              {accounts
                .filter((acc) => {
                  const q = searchQuery.toLowerCase();
                  return (
                    acc.code.includes(q) ||
                    acc.name.toLowerCase().includes(q) ||
                    acc.nameHindi.includes(q) ||
                    acc.type.includes(q)
                  );
                })
                .map((acc) => {
                  const typeVariant: "gold" | "emerald" | "coral" | "neutral" =
                    acc.type === "asset"
                      ? "emerald"
                      : acc.type === "liability"
                      ? "coral"
                      : acc.type === "revenue"
                      ? "gold"
                      : "neutral";

                  return (
                    <div key={acc.id} className="pt-3 first:pt-0 space-y-1.5">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs text-[#DFC488]">{acc.code}</span>
                          <GlassBadge variant={typeVariant} size="sm">{acc.type.toUpperCase()}</GlassBadge>
                        </div>
                        <span className="font-mono font-bold text-xs text-[var(--text-primary)]">{formatINR(acc.balance)}</span>
                      </div>
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        {acc.name} <span className="text-[11px] text-[var(--text-tertiary)] font-normal">({acc.nameHindi})</span>
                      </div>
                      {acc.notes && (
                        <div className="text-[10px] text-[var(--text-secondary)]">{acc.notes}</div>
                      )}
                    </div>
                  );
                })}
            </div>
          </GlassPanel>
        </div>
      )}

      {/* Tab 4: Unified Day Book / रोजनामचा */}
      {activeTab === "daybook" &&
        (() => {
          type DayBookRow = {
            id: string;
            date: string;
            module: string;
            ref: string;
            particulars: string;
            mode: string;
            credit: number;
            debit: number;
          };

          const allRows: DayBookRow[] = [];

          for (const inv of invoices) {
            const d = (inv.invoiceDate || inv.createdAt || "").slice(0, 10);
            const paid = inv.totalPaid || 0;
            const modes = inv.payments?.map((p) => p.method).join(", ") || "Cash";
            if (paid > 0) {
              allRows.push({
                id: `inv-${inv.id}`,
                date: d,
                module: "Counter Sale",
                ref: inv.invoiceNumber,
                particulars: `${inv.customer.name} (${inv.items.length} item${inv.items.length === 1 ? "" : "s"})`,
                mode: modes,
                credit: paid,
                debit: 0,
              });
            }
          }

          for (const exp of expenses) {
            allRows.push({
              id: `exp-${exp.id}`,
              date: (exp.date || "").slice(0, 10),
              module: "Shop Expense",
              ref: exp.voucherNumber || "VCH",
              particulars: `${exp.paidTo} · ${exp.category}`,
              mode: exp.paymentMode,
              credit: 0,
              debit: exp.amount,
            });
          }

          for (const sp of supplierPayments) {
            allRows.push({
              id: `sup-${sp.id}`,
              date: (sp.date || "").slice(0, 10),
              module: "Supplier Pay",
              ref: sp.referenceNo || "SUP",
              particulars: sp.supplierName,
              mode: sp.method,
              credit: 0,
              debit: sp.amount,
            });
          }

          for (const g of girviLoans) {
            allRows.push({
              id: `grv-in-${g.id}`,
              date: (g.startDate || "").slice(0, 10),
              module: "Girvi Disbursed",
              ref: g.loanNumber,
              particulars: `Pawn Loan to ${g.customerName}`,
              mode: "Cash",
              credit: 0,
              debit: g.principalAmount,
            });
            if (g.status === "released") {
              allRows.push({
                id: `grv-rel-${g.id}`,
                date: (g.dueDate || g.startDate || "").slice(0, 10),
                module: "Girvi Release",
                ref: g.loanNumber,
                particulars: `Principal + Interest repaid by ${g.customerName}`,
                mode: "Cash/Bank",
                credit: g.principalAmount + (g.totalInterestPaid || 0),
                debit: 0,
              });
            }
          }

          for (const kt of karigarTxns) {
            if (kt.type === "labour_payment" && (kt.paymentAmount || 0) > 0) {
              allRows.push({
                id: `kar-${kt.id}`,
                date: (kt.date || "").slice(0, 10),
                module: "Karigar Labour",
                ref: "KRG",
                particulars: `Making Paid to ${kt.karigarName}`,
                mode: "Cash/Bank",
                credit: 0,
                debit: kt.paymentAmount || 0,
              });
            }
          }

          for (const st of staffPayments) {
            allRows.push({
              id: `stf-${st.id}`,
              date: (st.date || "").slice(0, 10),
              module: st.type === "advance" ? "Staff Advance" : "Staff Payroll",
              ref: "PAY",
              particulars: `${st.staffName}${st.notes ? " · " + st.notes : ""}`,
              mode: st.paymentMethod,
              credit: 0,
              debit: st.amount,
            });
          }

          for (const j of getSavedJournalEntries(tenantId)) {
            if (j.referenceType === "MANUAL" || j.referenceId.startsWith("CRN-")) {
              const isRefund = j.referenceId.startsWith("CRN-");
              allRows.push({
                id: `jnl-${j.id}`,
                date: (j.timestamp || "").slice(0, 10),
                module: isRefund ? "Sales Return" : "Customer CR/DR",
                ref: j.referenceId,
                particulars: j.narration,
                mode: "Ledger",
                credit: isRefund || j.referenceId.startsWith("UDHAR-") ? 0 : j.totalCredit,
                debit: isRefund || j.referenceId.startsWith("UDHAR-") ? j.totalDebit : 0,
              });
            }
          }

          const q = searchQuery.toLowerCase();
          const filteredRows = allRows
            .filter((r) => (!dayBookDate || r.date === dayBookDate))
            .filter(
              (r) =>
                !q ||
                r.particulars.toLowerCase().includes(q) ||
                r.module.toLowerCase().includes(q) ||
                r.ref.toLowerCase().includes(q)
            )
            .sort((a, b) => (b.date > a.date ? 1 : -1));

          const totalCredit = filteredRows.reduce((s, r) => s + r.credit, 0);
          const totalDebit = filteredRows.reduce((s, r) => s + r.debit, 0);
          const netCashDelta = totalCredit - totalDebit;

          return (
            <div className="space-y-4">
              <GlassPanel className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.06]">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                      <BookOpen size={17} className="text-[#DFC488]" />
                      Unified Roznamcha / Day Book ({shopName})
                    </h3>
                    <p className="text-xs text-[var(--text-tertiary)]">
                      Chronological CR/DR register across Counter Sales, Customer Udhar, Girvi, Expenses, Karigar, Suppliers &amp; Payroll.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      value={dayBookDate}
                      onChange={(e) => setDayBookDate(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg bg-black/40 border border-white/[0.08] text-[var(--text-primary)]"
                    />
                    {dayBookDate && (
                      <GlassButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setDayBookDate("")}
                      >
                        Show All Dates
                      </GlassButton>
                    )}
                    <GlassButton
                      variant="secondary"
                      size="sm"
                      icon={<Printer size={13} />}
                      onClick={() => window.print()}
                    >
                      Print Roznamcha
                    </GlassButton>
                  </div>
                </div>

                {/* Roznamcha Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between">
                    <span className="text-emerald-300 flex items-center gap-1.5">
                      <ArrowDownLeft size={14} /> Total Receipts (CR / जमा)
                    </span>
                    <span className="font-mono font-bold text-emerald-300">
                      +{formatINR(totalCredit)}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-between">
                    <span className="text-rose-300 flex items-center gap-1.5">
                      <ArrowUpRight size={14} /> Total Payments (DR / नाम)
                    </span>
                    <span className="font-mono font-bold text-rose-300">
                      -{formatINR(totalDebit)}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-between">
                    <span className="text-[var(--text-secondary)]">Net Period Cashflow</span>
                    <span
                      className={`font-mono font-bold ${
                        netCashDelta >= 0 ? "text-[#DFC488]" : "text-rose-400"
                      }`}
                    >
                      {netCashDelta >= 0 ? "+" : ""}
                      {formatINR(netCashDelta)}
                    </span>
                  </div>
                </div>

                {/* Day Book Table */}
                <div className="overflow-x-auto rounded-lg border border-white/[0.06]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[10px] bg-white/[0.02]">
                        <th className="py-2.5 px-3 font-semibold">Date</th>
                        <th className="py-2.5 px-3 font-semibold">Module / Head</th>
                        <th className="py-2.5 px-3 font-semibold">Ref #</th>
                        <th className="py-2.5 px-3 font-semibold">Particulars</th>
                        <th className="py-2.5 px-3 font-semibold">Mode</th>
                        <th className="py-2.5 px-3 font-semibold text-right">CR (जमा ₹)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">DR (नाम ₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-10 text-center text-xs text-[var(--text-tertiary)]"
                          >
                            No entries found for the selected filter.
                          </td>
                        </tr>
                      ) : (
                        filteredRows.map((row) => (
                          <tr key={row.id} className="hover:bg-white/[0.02]">
                            <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--text-secondary)]">
                              {row.date}
                            </td>
                            <td className="py-2.5 px-3">
                              <GlassBadge
                                variant={row.credit > 0 ? "emerald" : "gold"}
                                size="sm"
                              >
                                {row.module}
                              </GlassBadge>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[#DFC488]">
                              {row.ref}
                            </td>
                            <td className="py-2.5 px-3 text-[var(--text-primary)]">
                              {row.particulars}
                            </td>
                            <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                              {row.mode}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-400">
                              {row.credit > 0 ? formatINR(row.credit) : "—"}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-rose-400">
                              {row.debit > 0 ? formatINR(row.debit) : "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </GlassPanel>
            </div>
          );
        })()}

      {/* Modal 1: Log Shop Expense */}
      {isExpenseModalOpen && (
        <GlassDialog
          isOpen={isExpenseModalOpen}
          onClose={() => setIsExpenseModalOpen(false)}
          title="Log Shop Expense (दुकान खर्च दर्ज करें)"
          description="Record daily petty expenses for refreshments, hallmarking, boxes, or utilities."
          maxWidth="md"
        >
          <form onSubmit={handleExpenseSubmit} className="space-y-4 text-xs">
            <GlassSelect
              label="Expense Category (खर्च श्रेणी) *"
              value={expCategory}
              onChange={(val) => setExpCategory(val as any)}
              options={[
                { value: "Customer Refreshments (चाय-पानी)", label: "Customer Refreshments (चाय-पानी व नाश्ता)" },
                { value: "BIS Hallmarking & Assaying (हॉलमार्क)", label: "BIS Hallmarking & Assaying (हॉलमार्क जांच)" },
                { value: "Boxes & Packaging (डिब्बे व थैली)", label: "Boxes & Packaging (डिब्बे, थैली व पाउच)" },
                { value: "Shop Electricity & Utility (बिजली)", label: "Shop Electricity & Utility (बिजली व मेंटेनेंस)" },
                { value: "Showroom Rent (किराया)", label: "Showroom Rent (दुकान किराया)" },
                { value: "Staff Salary & Advance (वेतन)", label: "Staff Salary & Advance (स्टाफ वेतन व अग्रिम)" },
                { value: "Tools & Consumables (जार-तार/तेजाब)", label: "Tools & Consumables (जार-तार, कंडे, तेजाब)" },
                { value: "Security & Guard (गार्ड)", label: "Security & Guard (सुरक्षा गार्ड)" },
                { value: "Miscellaneous (अन्य खर्च)", label: "Miscellaneous (अन्य विविध खर्च)" },
              ]}
            />

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Amount (₹) *"
                type="number"
                prefixSymbol="₹"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="450"
                required
              />
              <GlassSelect
                label="Paid From (भुगतान माध्यम)"
                value={expMode}
                onChange={(val) => setExpMode(val as any)}
                options={[
                  { value: "Cash", label: "Cash in Drawer (काउंटर गल्ला)", dotColor: "#1B7F46" },
                  { value: "UPI Business", label: "UPI Business (PhonePe/GPay)", dotColor: "#4F8FF7" },
                  { value: "Bank Current A/C", label: "Bank Current A/C (HDFC)", dotColor: "#9B6CF6" },
                ]}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Paid To (दुकानदार / व्यक्ति) *"
                placeholder="e.g. Gulab Ji Chai / Hallmark Centre"
                value={expPaidTo}
                onChange={(e) => setExpPaidTo(e.target.value)}
                required
              />
              <GlassInput
                label="Voucher / Bill # (Optional)"
                placeholder="e.g. V-805"
                value={expVoucher}
                onChange={(e) => setExpVoucher(e.target.value)}
              />
            </div>

            <GlassInput
              label="Remarks / Description"
              placeholder="e.g. Tea & snacks for wedding ring buyers..."
              value={expNotes}
              onChange={(e) => setExpNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsExpenseModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Record Expense
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 2: Perform Daily Cash Closing */}
      {isClosingModalOpen && (
        <GlassDialog
          isOpen={isClosingModalOpen}
          onClose={() => setIsClosingModalOpen(false)}
          title="IST Shift Cash Closing & Drawer Tally (दैनिक रोकड़ मिलान)"
          description="Server-verified continuous cash drawer reconciliation with mandatory variance audit."
          maxWidth="lg"
        >
          <form onSubmit={handleClosingSubmit} className="space-y-4 text-xs">
            {closingError && (
              <div className="p-2.5 rounded-lg bg-[var(--accent-coral)]/15 border border-[var(--accent-coral)]/40 text-[var(--accent-coral)] flex items-center gap-2">
                <AlertCircle size={14} />
                <span>{closingError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassSelect
                label="Closing Shift (IST) *"
                value={shiftLabel}
                onChange={(val) => {
                  const s = val as CashClosingShiftLabel;
                  setShiftLabel(s);
                  if (onPreviewClosing) void loadClosingPreview(s);
                }}
                options={[
                  { value: "MORNING", label: "Morning Shift (प्रातः पाली)" },
                  { value: "EVENING", label: "Evening Shift (संध्या पाली)" },
                  { value: "FULL_DAY", label: "Full Day Close (पूर्ण दिवस)" },
                ]}
              />
              <GlassInput
                label="IST Closing Date"
                type="date"
                value={previewData?.istDate || closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
                disabled={Boolean(previewData)}
                required
              />
            </div>

            {previewData ? (
              <div className="p-3 rounded-xl bg-black/40 border border-white/[0.06] space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-tertiary)]">
                  <span>Server-Verified Cash Ledger ({previewData.branchScopeKey})</span>
                  <span className="font-mono">
                    {new Date(previewData.effectiveStartAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} -{" "}
                    {new Date(previewData.effectiveEndAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px]">
                  <div>Opening: {formatINR(numOpening)}</div>
                  <div className="text-[var(--accent-emerald)]">+Sales: {formatINR(numSales)}</div>
                  <div className="text-[var(--accent-emerald)]">+Other In: {formatINR(numAdvances)}</div>
                  <div className="text-[var(--accent-coral)]">-Supplier: {formatINR(numSupplier)}</div>
                  <div className="text-[var(--accent-coral)]">-Karigar: {formatINR(numKarigar)}</div>
                  <div className="text-[var(--accent-coral)]">-Expenses/Out: {formatINR(numExp)}</div>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <GlassInput
                    label="Opening Cash Balance (सुबह का गल्ला) *"
                    type="number"
                    prefixSymbol="₹"
                    value={openingCash}
                    onChange={(e) => setOpeningCash(e.target.value)}
                    required
                  />
                  <GlassInput
                    label="Counter Cash Billing (+)"
                    type="number"
                    prefixSymbol="₹"
                    value={cashSales}
                    onChange={(e) => setCashSales(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <GlassInput
                    label="Customer Advances (+)"
                    type="number"
                    prefixSymbol="₹"
                    value={cashAdvances}
                    onChange={(e) => setCashAdvances(e.target.value)}
                  />
                  <GlassInput
                    label="Supplier Cash (-)"
                    type="number"
                    prefixSymbol="₹"
                    value={supplierCash}
                    onChange={(e) => setSupplierCash(e.target.value)}
                  />
                  <GlassInput
                    label="Karigar Cash (-)"
                    type="number"
                    prefixSymbol="₹"
                    value={karigarCash}
                    onChange={(e) => setKarigarCash(e.target.value)}
                  />
                  <GlassInput
                    label="Shop Expenses (-)"
                    type="number"
                    prefixSymbol="₹"
                    value={cashExpensesVal}
                    onChange={(e) => setCashExpensesVal(e.target.value)}
                  />
                </div>
              </>
            )}

            <div className="p-3 rounded-xl bg-black/40 border border-white/[0.06] flex items-center justify-between font-semibold">
              <span className="text-[var(--text-secondary)]">Calculated Expected Cash (बही शेष):</span>
              <span className="font-mono text-base text-[#DFC488]">{formatINR(expectedCash)}</span>
            </div>

            {/* Note Denomination Counter in Dialog */}
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] block">
                Physical Cash Denominations (नोट गिनती)
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                <div>
                  <label className="text-[10px] text-[var(--text-tertiary)] block">₹500</label>
                  <input
                    type="number"
                    min="0"
                    value={denominations.count500}
                    onChange={(e) => updateCount("count500", parseInt(e.target.value) || 0)}
                    className="w-full px-2 py-1 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-tertiary)] block">₹200</label>
                  <input
                    type="number"
                    min="0"
                    value={denominations.count200}
                    onChange={(e) => updateCount("count200", parseInt(e.target.value) || 0)}
                    className="w-full px-2 py-1 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-tertiary)] block">₹100</label>
                  <input
                    type="number"
                    min="0"
                    value={denominations.count100}
                    onChange={(e) => updateCount("count100", parseInt(e.target.value) || 0)}
                    className="w-full px-2 py-1 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-tertiary)] block">₹50</label>
                  <input
                    type="number"
                    min="0"
                    value={denominations.count50}
                    onChange={(e) => updateCount("count50", parseInt(e.target.value) || 0)}
                    className="w-full px-2 py-1 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-tertiary)] block">₹20/₹10</label>
                  <input
                    type="number"
                    min="0"
                    value={denominations.count20}
                    onChange={(e) => updateCount("count20", parseInt(e.target.value) || 0)}
                    className="w-full px-2 py-1 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--text-tertiary)] block">Coins (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={denominations.coinsTotal}
                    onChange={(e) => updateCount("coinsTotal", parseInt(e.target.value) || 0)}
                    className="w-full px-2 py-1 rounded bg-black/50 border border-white/[0.1] font-mono text-center text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Reconciliation Live Status Box */}
            <div
              className={`p-3 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                discrepancy === 0
                  ? "bg-[var(--accent-emerald)]/10 border-[var(--accent-emerald)]/30 text-[var(--accent-emerald)]"
                  : discrepancy < 0
                  ? "bg-[var(--accent-coral)]/10 border-[var(--accent-coral)]/30 text-[var(--accent-coral)]"
                  : "bg-[#C5A059]/10 border-[#C5A059]/30 text-[#DFC488]"
              }`}
            >
              <span>Physical Count: {formatINR(physicalCash)}</span>
              <span>
                {discrepancy === 0
                  ? "Tally: ₹0 (रोकड़ सही)"
                  : discrepancy < 0
                  ? `Shortage: -₹${Math.abs(discrepancy).toLocaleString("en-IN")}`
                  : `Surplus: +₹${discrepancy.toLocaleString("en-IN")}`}
              </span>
            </div>

            {Math.abs(discrepancy) > 0.01 && (
              <GlassInput
                label="Discrepancy / Variance Reason (Required) *"
                placeholder="Explain exact shortage or excess cause..."
                value={varianceReason}
                onChange={(e) => setVarianceReason(e.target.value)}
                required
              />
            )}

            <GlassInput
              label="Closing Remarks"
              placeholder="e.g. Shift handover notes..."
              value={closingNotes}
              onChange={(e) => setClosingNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsClosingModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={isClosingSubmitting || isLoadingPreview}>
                {isClosingSubmitting ? "Locking..." : "Lock & Settle Shift Cashbook"}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 3: Reverse Latest Locked Closing */}
      {reverseTarget && (
        <GlassDialog
          isOpen={Boolean(reverseTarget)}
          onClose={() => setReverseTarget(null)}
          title={`Reopen & Reverse Closing (${reverseTarget.date} · ${reverseTarget.shiftLabel || "FULL_DAY"})`}
          description="Reverses the latest locked closing with an offsetting audit record so you can recount and re-close."
          maxWidth="sm"
        >
          <form onSubmit={handleReverseClosingSubmit} className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06] font-mono text-[11px] space-y-1">
              <div>Sequence: #{reverseTarget.closingSequence ?? 1}</div>
              <div>Counted Cash: {formatINR(reverseTarget.physicalCash)}</div>
            </div>
            <GlassInput
              label="Reversal Reason *"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setReverseTarget(null)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={isReversing}>
                {isReversing ? "Reversing..." : "Reverse & Reopen Shift"}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}
    </div>
  );
};
