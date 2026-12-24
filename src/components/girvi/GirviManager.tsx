"use client";

import React, { useCallback, useEffect, useState } from "react";
import Decimal from "decimal.js";
import {
  GirviInterestPolicy,
  GirviLoan,
  GirviPaymentRecord,
  NewGirviInput,
  generateGirviWhatsAppTicket,
} from "../../modules/girvi/types";
import { computeGirviAccrual, normalizeInterestPolicy } from "../../modules/girvi/interestPolicy";
import { formatINR, formatGrams } from "../../lib/formatters";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassInput } from "../glass/GlassInput";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassDialog } from "../glass/GlassDialog";
import {
  Coins,
  Plus,
  Search,
  Calendar,
  Phone,
  MapPin,
  Printer,
  CheckCircle2,
  Zap,
  Lock,
  ArrowUpDown,
  X,
  MessageCircle,
  Trash2,
  History,
  ShieldCheck,
} from "lucide-react";

export interface GirviReleaseOpts {
  action?: "release" | "partial_payment";
  principalPaid?: number;
  interestPaid?: number;
  paymentMode?: "Cash" | "UPI" | "Bank";
  notes?: string;
  waiveInterest?: boolean;
  waiverReason?: string;
}

export interface GirviManagerProps {
  loans: GirviLoan[];
  onAddLoan: (input: NewGirviInput) => Promise<void> | void;
  onReleaseLoan: (loanId: string, opts?: GirviReleaseOpts) => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
  businessId?: string;
  shopName: string;
  defaultMonthlyRate?: number;
}

interface DraftOrnamentRow {
  name: string;
  metal: "gold" | "silver";
  purity: string;
  grossWeight: string;
  netWeight: string;
}

type ReceiptViewMode = "pledge" | "repayment" | "release";

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const GirviManager: React.FC<GirviManagerProps> = ({
  loans,
  onAddLoan,
  onReleaseLoan,
  onRefresh,
  businessId,
  shopName,
  defaultMonthlyRate = 1.5,
}) => {
  const [apiLoans, setApiLoans] = useState<GirviLoan[] | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "released">("all");
  const [sortBy, setSortBy] = useState<
    "date_desc" | "date_asc" | "principal_desc" | "principal_asc" | "interest_desc" | "total_desc"
  >("date_desc");
  const [dateFilter, setDateFilter] = useState<"all" | "30days" | "90days" | "180days">("all");

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isExpressMode, setIsExpressMode] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Receipt & Full Payment History Dialog State
  const [selectedReceiptLoan, setSelectedReceiptLoan] = useState<GirviLoan | null>(null);
  const [receiptMode, setReceiptMode] = useState<ReceiptViewMode>("pledge");
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>("");
  const [isLoadingReceipt, setIsLoadingReceipt] = useState(false);

  // Settlement / Release Dialog State
  const [settleTargetLoan, setSettleTargetLoan] = useState<GirviLoan | null>(null);
  const [settleAction, setSettleAction] = useState<"release" | "partial_payment">("release");
  const [settlePrincipal, setSettlePrincipal] = useState("0");
  const [settleInterest, setSettleInterest] = useState("0");
  const [settleMode, setSettleMode] = useState<"Cash" | "UPI" | "Bank">("Cash");
  const [settleNotes, setSettleNotes] = useState("");
  const [waiveInterest, setWaiveInterest] = useState(false);
  const [waiverReason, setWaiverReason] = useState("");
  const [settleError, setSettleError] = useState<string | null>(null);
  const [isSubmittingSettle, setIsSubmittingSettle] = useState(false);

  // Form State (New Loan)
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("+91 ");
  const [custAadhaar, setCustAadhaar] = useState("");
  const [custAddress, setCustAddress] = useState("");
  const [custCity, setCustCity] = useState("Jaipur");
  const [ornamentDrafts, setOrnamentDrafts] = useState<DraftOrnamentRow[]>([
    { name: "22K Gold Bangle", metal: "gold", purity: "22K", grossWeight: "15.0", netWeight: "15.0" },
  ]);
  const [principal, setPrincipal] = useState("100000");
  const [interestRate, setInterestRate] = useState(() => String(defaultMonthlyRate || 1.5));
  const [interestPolicy, setInterestPolicy] = useState<GirviInterestPolicy>("SIMPLE_MONTHLY");
  const [durationMonths, setDurationMonths] = useState("6");
  const [disbursementMode, setDisbursementMode] = useState<"Cash" | "UPI" | "Bank">("Cash");
  const [packetNumber, setPacketNumber] = useState(() => `PKT-${Math.floor(100 + Math.random() * 900)}`);
  const [safeLocation, setSafeLocation] = useState("Tijori #1, Dabba #A");
  const [notes, setNotes] = useState("");

  const fetchLoansFromApi = useCallback(async () => {
    try {
      const res = await fetch("/api/girvi", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.loans)) {
        setApiLoans(data.loans);
      }
    } catch {
      // Offline / demo fallback relies on props.loans
    }
  }, []);

  useEffect(() => {
    void fetchLoansFromApi();
  }, [fetchLoansFromApi, businessId]);

  const effectiveLoans = apiLoans ?? loans;

  const getLoanAccrual = (loan: GirviLoan) =>
    computeGirviAccrual({
      principalAmount: loan.principalAmount,
      principalRepaid: loan.principalRepaid,
      monthlyInterestRate: loan.monthlyInterestRate,
      totalInterestPaid: loan.totalInterestPaid,
      startDate: loan.startDate,
      interestPolicy: loan.interestPolicy,
      interestType: loan.interestType,
    });

  const openReceiptDialog = async (loan: GirviLoan, initialMode: ReceiptViewMode = "pledge") => {
    setSelectedReceiptLoan(loan);
    setReceiptMode(
      initialMode === "release" && loan.status !== "released"
        ? "pledge"
        : initialMode
    );
    setSelectedPaymentId(loan.payments?.[0]?.id || "");
    setIsLoadingReceipt(true);
    try {
      const res = await fetch(`/api/girvi?loanId=${encodeURIComponent(loan.id)}`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.loan) {
          setSelectedReceiptLoan(data.loan);
          if (data.loan.payments?.length > 0) {
            setSelectedPaymentId(data.loan.payments[0].id);
          }
        }
      }
    } catch {
      // Keep local loan snapshot
    } finally {
      setIsLoadingReceipt(false);
    }
  };

  const openSettleDialog = (loan: GirviLoan) => {
    const accrual = getLoanAccrual(loan);
    setSettleTargetLoan(loan);
    setSettleAction("release");
    setSettlePrincipal(String(accrual.remainingPrincipal));
    setSettleInterest(String(accrual.unpaidInterest));
    setSettleMode("Cash");
    setSettleNotes("");
    setWaiveInterest(false);
    setWaiverReason("");
    setSettleError(null);
  };

  const filtered = effectiveLoans
    .filter((l) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        l.loanNumber.toLowerCase().includes(q) ||
        l.customerName.toLowerCase().includes(q) ||
        l.customerPhone.includes(q) ||
        (l.customerCity && l.customerCity.toLowerCase().includes(q)) ||
        (l.packetNumber && l.packetNumber.toLowerCase().includes(q)) ||
        (l.safeLocation && l.safeLocation.toLowerCase().includes(q)) ||
        (l.customerAadhaar && l.customerAadhaar.toLowerCase().includes(q)) ||
        l.ornaments.some((o) => o.name.toLowerCase().includes(q));

      const matchesStatus = statusFilter === "all" || l.status === statusFilter;

      let matchesDate = true;
      if (dateFilter !== "all") {
        const loanDate = new Date(l.startDate).getTime();
        const now = Date.now();
        const daysDiff = (now - loanDate) / (1000 * 60 * 60 * 24);
        if (dateFilter === "30days") matchesDate = daysDiff <= 30;
        else if (dateFilter === "90days") matchesDate = daysDiff <= 90;
        else if (dateFilter === "180days") matchesDate = daysDiff <= 180;
      }

      return matchesSearch && matchesStatus && matchesDate;
    })
    .sort((a, b) => {
      const aAccrual = getLoanAccrual(a);
      const bAccrual = getLoanAccrual(b);
      const aTotal = aAccrual.netPayableToRelease;
      const bTotal = bAccrual.netPayableToRelease;

      if (sortBy === "date_desc") {
        return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
      }
      if (sortBy === "date_asc") {
        return new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
      }
      if (sortBy === "principal_desc") {
        return b.principalAmount - a.principalAmount;
      }
      if (sortBy === "principal_asc") {
        return a.principalAmount - b.principalAmount;
      }
      if (sortBy === "interest_desc") {
        return bAccrual.totalAccruedInterest - aAccrual.totalAccruedInterest;
      }
      if (sortBy === "total_desc") {
        return bTotal - aTotal;
      }
      return 0;
    });

  // Aggregates
  const totalActivePrincipal = effectiveLoans
    .filter((l) => l.status === "active")
    .reduce((sum, l) => sum + Math.max(0, l.principalAmount - l.principalRepaid), 0);

  const totalReleasedPrincipal = effectiveLoans
    .filter((l) => l.status === "released")
    .reduce((sum, l) => sum + l.principalAmount, 0);

  const totalPledgedGold = effectiveLoans
    .filter((l) => l.status === "active")
    .flatMap((l) => l.ornaments.filter((o) => o.metal === "gold"))
    .reduce((sum, o) => sum + o.netWeight, 0);

  const totalAccruedReceivable = effectiveLoans
    .filter((l) => l.status === "active")
    .reduce((sum, l) => sum + getLoanAccrual(l).unpaidInterest, 0);

  const totalLoanPriceBook = totalActivePrincipal + totalAccruedReceivable;

  const updateOrnamentDraft = (index: number, patch: Partial<DraftOrnamentRow>) => {
    setOrnamentDrafts((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  };

  const addOrnamentDraft = () => {
    setOrnamentDrafts((prev) => [
      ...prev,
      { name: "", metal: "gold", purity: "22K", grossWeight: "10.0", netWeight: "10.0" },
    ]);
  };

  const removeOrnamentDraft = (index: number) => {
    setOrnamentDrafts((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!custName.trim() || !custPhone.trim() || !principal) {
      setCreateError("Borrower name, phone, and principal amount are required.");
      return;
    }

    const parsedOrnaments = ornamentDrafts.map((o) => ({
      name: o.name.trim(),
      metal: o.metal,
      purity: o.purity.trim(),
      grossWeight: parseFloat(o.grossWeight) || 0,
      netWeight: parseFloat(o.netWeight) || 0,
    }));

    for (let i = 0; i < parsedOrnaments.length; i++) {
      const o = parsedOrnaments[i];
      if (!o.name || o.grossWeight <= 0 || o.netWeight <= 0) {
        setCreateError(`Ornament #${i + 1} requires a valid name and positive weights.`);
        return;
      }
      if (o.netWeight > o.grossWeight) {
        setCreateError(`Ornament #${i + 1}: Net weight (${o.netWeight}g) cannot exceed gross weight (${o.grossWeight}g).`);
        return;
      }
    }

    const first = parsedOrnaments[0];
    const payload: NewGirviInput = {
      customerName: custName.trim(),
      customerPhone: custPhone.trim(),
      customerAadhaar: custAadhaar.trim() || undefined,
      customerAddress: custAddress.trim() || "Local Sarafa Bazaar",
      customerCity: custCity.trim() || "Jaipur",
      ornamentName: first.name,
      metal: first.metal,
      purity: first.purity,
      grossWeight: first.grossWeight,
      netWeight: first.netWeight,
      pledgedOrnaments: parsedOrnaments,
      principalAmount: parseFloat(principal) || 0,
      monthlyInterestRate: parseFloat(interestRate) || 1.5,
      interestPolicy,
      interestType: interestPolicy === "COMPOUND_MONTHLY" ? "compound" : "simple",
      durationMonths: parseInt(durationMonths, 10) || 6,
      paymentMode: disbursementMode,
      packetNumber: packetNumber.trim(),
      safeLocation: safeLocation.trim(),
      notes: notes.trim() || undefined,
      idempotencyKey: makeIdempotencyKey("grv-create"),
    };

    setIsSubmittingCreate(true);
    try {
      const res = await fetch("/api/girvi", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(businessId ? { businessId } : {}),
          ...payload,
        }),
      });

      if (res.status === 401) {
        await onAddLoan(payload);
      } else {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Failed to create Girvi loan.");
        }
        await fetchLoansFromApi();
        if (onRefresh) await onRefresh();
      }

      setIsAddModalOpen(false);
      setCustName("");
      setCustPhone("+91 ");
      setCustAadhaar("");
      setCustAddress("");
      setPrincipal("100000");
      setNotes("");
      setOrnamentDrafts([
        { name: "22K Gold Bangle", metal: "gold", purity: "22K", grossWeight: "15.0", netWeight: "15.0" },
      ]);
      setPacketNumber(`PKT-${Math.floor(100 + Math.random() * 900)}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create Girvi loan.");
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const handleSettleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTargetLoan) return;
    setSettleError(null);
    setIsSubmittingSettle(true);

    const reqBody = {
      ...(businessId ? { businessId } : {}),
      loanId: settleTargetLoan.id,
      loanNumber: settleTargetLoan.loanNumber,
      action: settleAction,
      principalPaid: parseFloat(settlePrincipal) || 0,
      interestPaid: parseFloat(settleInterest) || 0,
      paymentMode: settleMode,
      notes: settleNotes.trim() || undefined,
      waiveInterest: settleAction === "release" ? waiveInterest : false,
      waiverReason: settleAction === "release" && waiveInterest ? waiverReason.trim() : undefined,
      idempotencyKey: makeIdempotencyKey("grv-pay"),
    };

    try {
      const res = await fetch("/api/girvi", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      });

      if (res.status === 401) {
        await onReleaseLoan(settleTargetLoan.id, {
          action: settleAction,
          principalPaid: reqBody.principalPaid,
          interestPaid: reqBody.interestPaid,
          paymentMode: settleMode,
          notes: reqBody.notes,
          waiveInterest: reqBody.waiveInterest,
          waiverReason: reqBody.waiverReason,
        });
      } else {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Settlement failed.");
        }
        await fetchLoansFromApi();
        if (onRefresh) await onRefresh();
        if (data?.loan) {
          setSelectedReceiptLoan(data.loan);
          setReceiptMode(data.loan.status === "released" ? "release" : "repayment");
          if (data.loan.payments?.[0]?.id) {
            setSelectedPaymentId(data.loan.payments[0].id);
          }
        }
      }

      setSettleTargetLoan(null);
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : "Settlement failed.");
    } finally {
      setIsSubmittingSettle(false);
    }
  };

  const currentPrincipalDec = new Decimal(parseFloat(principal) || 0);
  const currentRateDec = new Decimal(parseFloat(interestRate) || 1.5);
  const currentMonthlyInterestRupees = currentPrincipalDec
    .times(currentRateDec.div(100))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();
  const estDuration = Math.max(1, parseInt(durationMonths, 10) || 6);
  const estSixMonthAccrual = computeGirviAccrual(
    {
      principalAmount: currentPrincipalDec.toNumber(),
      monthlyInterestRate: currentRateDec.toNumber(),
      startDate: new Date(Date.now() - estDuration * 30 * 86_400_000),
      interestPolicy,
    },
    new Date()
  );

  return (
    <div className="w-full space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]">
              <Coins size={18} />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Girvi &amp; Gold Loan Book (गिरवी / रेहन खाता)
            </h1>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Pawn brokering registry, monthly saikda interest calculation &amp; Form 7 pledge vouchers for {shopName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="primary"
            size="sm"
            icon={<Plus size={15} />}
            onClick={() => {
              setCreateError(null);
              setIsAddModalOpen(true);
            }}
          >
            + New Girvi Loan (नई गिरवी रसीद)
          </GlassButton>
        </div>
      </div>

      {/* Aggregate Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-[#C5A059]/30 space-y-1 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-[#DFC488] uppercase tracking-wider block">
              1. Money Lent (कुल दिया कर्ज)
            </span>
            <span className="px-1.5 py-0.5 rounded text-[9px] bg-[#C5A059]/15 text-[#DFC488] font-mono">
              Unpaid Base
            </span>
          </div>
          <div className="text-xl font-bold text-[#DFC488] num-tabular">
            {formatINR(totalActivePrincipal)}
          </div>
          <span className="text-[10px] text-[var(--text-secondary)] block">
            {effectiveLoans.filter((l) => l.status === "active").length} Active · Lifetime: {formatINR(totalActivePrincipal + totalReleasedPrincipal)}
          </span>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[10px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider block">
            2. Unpaid Interest (बकाया ब्याज)
          </span>
          <div className="text-xl font-bold text-[var(--accent-emerald)] num-tabular">
            +{formatINR(totalAccruedReceivable)}
          </div>
          <span className="text-[10px] text-[var(--text-secondary)] block">
            Accrued on unpaid principal
          </span>
        </div>

        <div className="p-4 rounded-xl bg-[#C5A059]/15 border border-[#C5A059]/40 shadow-lg space-y-1">
          <span className="text-[10px] font-bold text-[#DFC488] uppercase tracking-wider block">
            3. Total Settlement (कुल चुकता मूल्य)
          </span>
          <div className="text-xl font-black text-[#DFC488] num-tabular">
            {formatINR(totalLoanPriceBook)}
          </div>
          <span className="text-[10px] text-[#DFC488]/80 block font-medium">
            Remaining Principal + Unpaid Interest
          </span>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[10px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider block">
            4. Pledged Gold (तिजोरी में सोना)
          </span>
          <div className="text-xl font-bold text-[var(--text-primary)] num-tabular">
            {formatGrams(totalPledgedGold)}
          </div>
          <span className="text-[10px] text-[var(--text-secondary)] block">
            Sealed packet backing
          </span>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[10px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider block">
            5. Settled / Released (निपटारे)
          </span>
          <div className="text-xl font-bold text-[var(--text-secondary)] num-tabular">
            {effectiveLoans.filter((l) => l.status === "released").length} Loans
          </div>
          <span className="text-[10px] text-[var(--text-tertiary)] block">
            Authorized release vouchers
          </span>
        </div>
      </div>

      {/* Filter, Search & Sort Control Bar */}
      <div className="p-3.5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search by borrower name, city, phone, packet # (PKT-101), vault, loan #..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-xs rounded-lg bg-black/30 border border-white/[0.08] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]/60"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-white"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="inline-flex p-1 rounded-lg bg-black/20 border border-white/[0.04] text-xs self-start md:self-auto shrink-0">
            {[
              { label: "All Loans", value: "all", count: effectiveLoans.length },
              { label: "Active", value: "active", count: effectiveLoans.filter((l) => l.status === "active").length },
              { label: "Released", value: "released", count: effectiveLoans.filter((l) => l.status === "released").length },
            ].map((tab) => (
              <button
                key={tab.value}
                onClick={() => setStatusFilter(tab.value as "all" | "active" | "released")}
                className={`px-3 py-1 rounded text-xs transition-colors flex items-center gap-1.5 ${
                  statusFilter === tab.value
                    ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{tab.label}</span>
                <span className="text-[10px] px-1 rounded-full bg-white/[0.06]">{tab.count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.04] text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--text-tertiary)] flex items-center gap-1 mr-1">
              <Calendar size={12} />
              <span>Date:</span>
            </span>
            {[
              { label: "All Time", value: "all" },
              { label: "Last 30 Days", value: "30days" },
              { label: "Last 3 Months", value: "90days" },
              { label: "Last 6 Months", value: "180days" },
            ].map((d) => (
              <button
                key={d.value}
                onClick={() => setDateFilter(d.value as "all" | "30days" | "90days" | "180days")}
                className={`px-2.5 py-1 rounded text-[11px] transition-all ${
                  dateFilter === d.value
                    ? "bg-[#C5A059]/25 text-[#DFC488] font-semibold border border-[#C5A059]/40"
                    : "bg-white/[0.03] text-[var(--text-secondary)] hover:bg-white/[0.06] border border-transparent"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <ArrowUpDown size={12} className="text-[var(--accent-gold-text)] shrink-0" />
              <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">Sort:</span>
              <GlassSelect
                size="sm"
                className="w-48"
                value={sortBy}
                onChange={(val) => setSortBy(val as typeof sortBy)}
                options={[
                  { value: "date_desc", label: "Date: Newest First" },
                  { value: "date_asc", label: "Date: Oldest First" },
                  { value: "principal_desc", label: "Money Lent: High to Low" },
                  { value: "principal_asc", label: "Money Lent: Low to High" },
                  { value: "interest_desc", label: "Interest: High to Low" },
                  { value: "total_desc", label: "Total Price: High to Low" },
                ]}
              />
            </div>

            <span className="text-[11px] text-[var(--text-tertiary)] font-mono">
              Showing {filtered.length} of {effectiveLoans.length}
            </span>
          </div>
        </div>
      </div>

      {/* Girvi Table & Mobile Cards */}
      <GlassPanel className="p-0 overflow-hidden">
        {/* Desktop View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[10px] bg-white/[0.01]">
                <th className="py-3 px-3.5 font-semibold">Pledge &amp; Packet</th>
                <th className="py-3 px-3.5 font-semibold">Borrower</th>
                <th className="py-3 px-3.5 font-semibold">Pledged Packet</th>
                <th className="py-3 px-3.5 font-semibold text-right text-[#DFC488]">Principal / Unpaid</th>
                <th className="py-3 px-3.5 font-semibold text-center">Policy &amp; Rate</th>
                <th className="py-3 px-3.5 font-semibold text-right text-[var(--accent-emerald)]">Accrued / Due</th>
                <th className="py-3 px-3.5 font-semibold text-right text-[#DFC488]">Total Redeem</th>
                <th className="py-3 px-3.5 font-semibold text-center">Status</th>
                <th className="py-3 px-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-xs text-[var(--text-tertiary)]">
                    No gold loan records found matching criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((l) => {
                  const accrual = getLoanAccrual(l);
                  const policy = normalizeInterestPolicy(l.interestPolicy, l.interestType);
                  const totalNetWt = l.ornaments.reduce((s, o) => s + o.netWeight, 0);

                  return (
                    <tr key={l.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 px-3.5 font-mono">
                        <div className="font-semibold text-[var(--text-primary)]">{l.loanNumber}</div>
                        <div className="inline-flex items-center gap-1 text-[10px] text-[#DFC488] mt-0.5">
                          <Lock size={10} />
                          <span>{l.packetNumber || "PKT-100"}</span>
                        </div>
                        <div className="text-[9px] text-[var(--text-tertiary)]">
                          {new Date(l.startDate).toLocaleDateString("en-IN")}
                        </div>
                      </td>

                      <td className="py-3 px-3.5">
                        <div className="font-semibold text-[var(--text-primary)]">{l.customerName}</div>
                        <div className="text-[10px] text-[var(--text-secondary)] font-mono">
                          {l.customerPhone}
                        </div>
                        <div className="text-[9px] text-[var(--text-tertiary)] truncate max-w-[140px]">
                          {l.customerCity ? `${l.customerCity} · ` : ""}
                          {l.customerAddress}
                        </div>
                      </td>

                      <td className="py-3 px-3.5">
                        <div className="text-[var(--text-primary)] font-medium">
                          {l.ornaments[0]?.name || "Gold Ornament"}
                          {l.ornaments.length > 1 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#C5A059]/20 text-[#DFC488] text-[9px] font-mono">
                              +{l.ornaments.length - 1} items
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#DFC488] font-mono">
                          {formatGrams(totalNetWt)} ({l.ornaments.map((o) => o.purity).join(", ")})
                        </div>
                        <div className="text-[9px] text-[var(--text-tertiary)]">
                          Vault: {l.safeLocation || "Tijori #1"}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 text-right font-mono">
                        <div className="font-bold text-sm text-[var(--text-primary)]">
                          {formatINR(l.principalAmount)}
                        </div>
                        {l.principalRepaid > 0 && (
                          <div className="text-[10px] text-[#DFC488]">
                            Unpaid: {formatINR(accrual.remainingPrincipal)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3.5 text-center font-mono">
                        <span className="px-2 py-0.5 rounded bg-white/[0.04] text-[#DFC488] font-medium text-[11px] block">
                          ₹{accrual.monthlyInterestOnRemaining.toFixed(0)}/mo
                        </span>
                        <span className="text-[9px] text-[var(--text-tertiary)]">
                          {l.monthlyInterestRate}% · {policy === "COMPOUND_MONTHLY" ? "Compound" : "Simple"}
                        </span>
                      </td>

                      <td className="py-3 px-3.5 text-right font-mono">
                        <div className="text-[var(--accent-emerald)] font-semibold text-sm">
                          +{formatINR(accrual.unpaidInterest)}
                        </div>
                        <div className="text-[9px] text-[var(--text-tertiary)]">
                          {accrual.monthsElapsed} mos · Paid {formatINR(l.totalInterestPaid)}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 text-right font-mono font-bold text-sm text-[#DFC488]">
                        <div className="p-1 rounded bg-[#C5A059]/10 border border-[#C5A059]/20 inline-block text-right">
                          {formatINR(accrual.netPayableToRelease)}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 text-center">
                        <GlassBadge variant={l.status === "active" ? "emerald" : "neutral"} size="sm">
                          {l.status === "active" ? "Active (चालू)" : "Released (चुक्ता)"}
                        </GlassBadge>
                        {l.releaseAuthorizedById && (
                          <div className="text-[9px] text-[var(--text-tertiary)] mt-0.5 font-mono">
                            Auth: {l.releaseAuthorizedById.slice(0, 8)}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openReceiptDialog(l, l.status === "released" ? "release" : "pledge")}
                            className="p-1.5 rounded bg-white/[0.04] text-[var(--text-secondary)] hover:text-[#DFC488] hover:bg-white/[0.08] transition-colors"
                            title="Printable Receipts & Payment History"
                          >
                            <Printer size={14} />
                          </button>

                          <button
                            onClick={() => openReceiptDialog(l, "repayment")}
                            className="p-1.5 rounded bg-white/[0.04] text-[var(--text-secondary)] hover:text-white hover:bg-white/[0.08] transition-colors"
                            title="View Payment Ledger"
                          >
                            <History size={14} />
                          </button>

                          <button
                            onClick={() => {
                              const text = generateGirviWhatsAppTicket(l, shopName, accrual);
                              const cleanPhone = l.customerPhone.replace(/[^0-9]/g, "");
                              const encoded = encodeURIComponent(text);
                              window.open(`https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`, "_blank");
                            }}
                            className="p-1.5 rounded bg-[#25D366]/10 text-[#25D366] hover:bg-[#25D366]/20 transition-colors"
                            title="Send Form 7 Girvi Ticket on WhatsApp"
                          >
                            <MessageCircle size={14} />
                          </button>

                          {l.status === "active" && (
                            <button
                              onClick={() => openSettleDialog(l)}
                              className="px-2 py-1 rounded text-[10px] font-semibold bg-[var(--accent-emerald)]/15 text-[var(--accent-emerald)] hover:bg-[var(--accent-emerald)]/25 transition-colors"
                              title="Record interest/principal repayment or full release"
                            >
                              Pay / Release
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

        {/* Mobile View */}
        <div className="block md:hidden divide-y divide-white/[0.05]">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-tertiary)]">
              No gold loan records found matching criteria.
            </div>
          ) : (
            filtered.map((l) => {
              const accrual = getLoanAccrual(l);
              const totalNetWt = l.ornaments.reduce((s, o) => s + o.netWeight, 0);

              return (
                <div key={l.id} className="p-4 space-y-3 hover:bg-white/[0.01] transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-xs text-[var(--text-primary)]">
                        {l.loanNumber}
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-[#C5A059]/20 text-[#DFC488] font-mono">
                        <Lock size={9} />
                        {l.packetNumber || "PKT-100"}
                      </span>
                    </div>
                    <GlassBadge variant={l.status === "active" ? "emerald" : "neutral"} size="sm">
                      {l.status === "active" ? "Active" : "Released"}
                    </GlassBadge>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-xs text-[var(--text-primary)]">{l.customerName}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2 mt-0.5">
                        <a
                          href={`tel:${l.customerPhone}`}
                          className="text-[#DFC488] hover:underline flex items-center gap-1 font-mono"
                        >
                          <Phone size={10} />
                          {l.customerPhone}
                        </a>
                        <span className="text-[var(--text-tertiary)]">·</span>
                        <span className="text-[var(--text-tertiary)] flex items-center gap-0.5">
                          <MapPin size={10} />
                          {l.customerCity || "Jaipur"}
                        </span>
                      </div>
                    </div>
                    <div className="text-right text-[10px] text-[var(--text-tertiary)] font-mono">
                      {new Date(l.startDate).toLocaleDateString("en-IN")}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-black/30 border border-white/[0.04] flex items-center justify-between text-[11px]">
                    <div className="space-y-0.5">
                      <div className="font-medium text-[var(--text-primary)]">
                        {l.ornaments[0]?.name || "Gold Ornament"}
                        {l.ornaments.length > 1 ? ` (+${l.ornaments.length - 1})` : ""}
                      </div>
                      <div className="text-[10px] text-[var(--text-tertiary)]">
                        Vault: {l.safeLocation || "Tijori #1"}
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <span className="text-[#DFC488] font-semibold">{formatGrams(totalNetWt)}</span>
                      <span className="text-[10px] text-[var(--text-secondary)] ml-1">
                        ({l.ornaments[0]?.purity})
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.05]">
                      <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] block">
                        Unpaid Base
                      </span>
                      <span className="text-xs font-bold font-mono text-[var(--text-primary)] block mt-0.5">
                        {formatINR(accrual.remainingPrincipal)}
                      </span>
                      <span className="text-[8px] text-[var(--text-tertiary)] block">
                        ₹{accrual.monthlyInterestOnRemaining.toFixed(0)}/mo
                      </span>
                    </div>

                    <div className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.05]">
                      <span className="text-[9px] uppercase tracking-wider text-[var(--text-tertiary)] block">
                        Unpaid Int.
                      </span>
                      <span className="text-xs font-bold font-mono text-[var(--accent-emerald)] block mt-0.5">
                        +{formatINR(accrual.unpaidInterest)}
                      </span>
                      <span className="text-[8px] text-[var(--text-tertiary)] block">
                        {accrual.monthsElapsed} mos
                      </span>
                    </div>

                    <div className="p-2 rounded-lg bg-[#C5A059]/15 border border-[#C5A059]/30">
                      <span className="text-[9px] uppercase tracking-wider text-[#DFC488] font-semibold block">
                        Net Redeem
                      </span>
                      <span className="text-xs font-black font-mono text-[#DFC488] block mt-0.5">
                        {formatINR(accrual.netPayableToRelease)}
                      </span>
                      <span className="text-[8px] text-[#DFC488]/80 block font-medium">Due Today</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <GlassButton
                      variant="secondary"
                      size="sm"
                      onClick={() => openReceiptDialog(l, l.status === "released" ? "release" : "pledge")}
                      icon={<Printer size={13} />}
                      className="text-xs"
                    >
                      Receipts
                    </GlassButton>

                    <GlassButton
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const text = generateGirviWhatsAppTicket(l, shopName, accrual);
                        const cleanPhone = l.customerPhone.replace(/[^0-9]/g, "");
                        const encoded = encodeURIComponent(text);
                        window.open(`https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`, "_blank");
                      }}
                      icon={<MessageCircle size={13} className="text-[#25D366]" />}
                      className="text-xs text-[#25D366] hover:bg-[#25D366]/10"
                    >
                      WhatsApp
                    </GlassButton>

                    {l.status === "active" && (
                      <GlassButton
                        variant="primary"
                        size="sm"
                        onClick={() => openSettleDialog(l)}
                        icon={<CheckCircle2 size={13} />}
                        className="text-xs bg-[var(--accent-emerald)] hover:bg-[var(--accent-emerald)]/90 text-black font-semibold"
                      >
                        Pay / Release
                      </GlassButton>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </GlassPanel>

      {/* New Girvi Loan Modal */}
      {isAddModalOpen && (
        <GlassDialog
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          title="Create New Girvi Loan (नई गिरवी पर्ची)"
          description="Register borrower KYC, multi-ornament vault packet & accrual policy."
          maxWidth="xl"
        >
          <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
            {createError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400">
                {createError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)]">
              <div className="flex items-center gap-2">
                <Zap size={14} className="text-[var(--accent-brand)]" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">Quick Girvi Entry</span>
                <div className="flex items-center gap-1 ml-2">
                  <span className="text-[10px] text-[var(--text-tertiary)]">Byaj %:</span>
                  {["1.5", "2.0", "2.5", "3.0"].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setInterestRate(r)}
                      className={`px-2.5 py-0.5 rounded text-[11px] font-mono border transition-colors ${
                        interestRate === r
                          ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent font-semibold"
                          : "bg-[var(--surface-primary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {r}%
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsExpressMode(!isExpressMode)}
                className="text-[11px] font-semibold underline text-[var(--accent-brand)]"
              >
                {isExpressMode ? "Full Form (Aadhaar/Address)" : "Express Mode (Fast)"}
              </button>
            </div>

            {/* Section 1: Borrower */}
            <div className="p-3 rounded-xl bg-black/30 border border-white/[0.06] space-y-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block">
                1. Borrower Details (कर्जदार विवरण)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <GlassInput
                  label="Borrower Name (नाम) *"
                  placeholder="e.g. Rameshwar Sharma"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  required
                />
                <GlassInput
                  label="Mobile Contact (फ़ोन) *"
                  placeholder="+91 94140 12345"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  required
                />
              </div>

              {!isExpressMode && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <GlassInput
                    label="Aadhaar ID"
                    placeholder="XXXX-XXXX-1234"
                    value={custAadhaar}
                    onChange={(e) => setCustAadhaar(e.target.value)}
                  />
                  <GlassInput
                    label="City / Town"
                    placeholder="Jaipur"
                    value={custCity}
                    onChange={(e) => setCustCity(e.target.value)}
                  />
                  <GlassInput
                    label="Full Address"
                    placeholder="Village / Street"
                    value={custAddress}
                    onChange={(e) => setCustAddress(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* Section 2: Multi-Ornament Packet & Vault Location */}
            <div className="p-3 rounded-xl bg-black/30 border border-white/[0.06] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                  2. Pledged Ornament Packet (जेवर व तिजोरी पैकेट)
                </span>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={<Plus size={12} />}
                  onClick={addOrnamentDraft}
                >
                  Add Ornament
                </GlassButton>
              </div>

              <div className="space-y-2.5">
                {ornamentDrafts.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2 rounded-lg bg-white/[0.02] border border-white/[0.05]"
                  >
                    <div className="sm:col-span-4">
                      <GlassInput
                        label={`Ornament #${idx + 1} *`}
                        placeholder="e.g. 22K Gold Mangalsutra"
                        value={row.name}
                        onChange={(e) => updateOrnamentDraft(idx, { name: e.target.value })}
                        required
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <GlassSelect
                        label="Metal & Purity"
                        value={row.purity}
                        onChange={(val) => {
                          updateOrnamentDraft(idx, {
                            purity: val,
                            metal: val === "925" || val === "999" ? "silver" : "gold",
                          });
                        }}
                        options={[
                          { value: "22K", label: "22K Gold (916)", dotColor: "#D99B26" },
                          { value: "18K", label: "18K Gold (750)", dotColor: "#E07A38" },
                          { value: "24K", label: "24K Bullion", dotColor: "#B67B14" },
                          { value: "925", label: "925 Silver", dotColor: "#94A3B8" },
                          { value: "999", label: "999 Silver", dotColor: "#CBD5E1" },
                        ]}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <GlassInput
                        label="Gross (g)"
                        type="number"
                        step="0.001"
                        value={row.grossWeight}
                        onChange={(e) => {
                          const gw = e.target.value;
                          updateOrnamentDraft(idx, {
                            grossWeight: gw,
                            ...(isExpressMode ? { netWeight: gw } : {}),
                          });
                        }}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <GlassInput
                        label="Net (g) *"
                        type="number"
                        step="0.001"
                        value={row.netWeight}
                        onChange={(e) => updateOrnamentDraft(idx, { netWeight: e.target.value })}
                        required
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      {ornamentDrafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeOrnamentDraft(idx)}
                          className="p-2 rounded text-red-400 hover:bg-red-500/10"
                          title="Remove ornament"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <GlassInput
                  label="Vault Packet Number (पैकेट नं) *"
                  placeholder="PKT-104"
                  value={packetNumber}
                  onChange={(e) => setPacketNumber(e.target.value)}
                  required
                />
                <GlassInput
                  label="Safe Box / Locker Location (तिजोरी का डिब्बा) *"
                  placeholder="Tijori #1, Dabba #A"
                  value={safeLocation}
                  onChange={(e) => setSafeLocation(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Section 3: Loan Price, Interest Policy & Terms */}
            <div className="p-3.5 rounded-xl bg-[#C5A059]/15 border border-[#C5A059]/30 space-y-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#DFC488] block">
                3. Loan Principal, Accrual Policy &amp; Disbursement (मूलधन व ब्याज नीति)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <GlassInput
                  label="Loan Principal (मूलधन ₹) *"
                  type="number"
                  prefixSymbol="₹"
                  placeholder="50000"
                  value={principal}
                  onChange={(e) => setPrincipal(e.target.value)}
                  required
                />
                <GlassInput
                  label="Monthly Rate % *"
                  type="number"
                  step="0.1"
                  suffixSymbol="% / mo"
                  value={interestRate}
                  onChange={(e) => setInterestRate(e.target.value)}
                  required
                />
                <GlassSelect
                  label="Interest Policy *"
                  value={interestPolicy}
                  onChange={(val) => setInterestPolicy(val as GirviInterestPolicy)}
                  options={[
                    { value: "SIMPLE_MONTHLY", label: "Simple Monthly (साधारण)" },
                    { value: "COMPOUND_MONTHLY", label: "Compound Monthly (चक्रवृद्धि)" },
                  ]}
                />
                <GlassSelect
                  label="Disbursement Mode"
                  value={disbursementMode}
                  onChange={(val) => setDisbursementMode(val as "Cash" | "UPI" | "Bank")}
                  options={[
                    { value: "Cash", label: "Cash Drawer (1010)" },
                    { value: "Bank", label: "Bank Transfer (1020)" },
                    { value: "UPI", label: "UPI / QR (1030)" },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <GlassInput
                  label="Duration (Months)"
                  type="number"
                  value={durationMonths}
                  onChange={(e) => setDurationMonths(e.target.value)}
                />
                <GlassInput
                  label="Pledge Notes"
                  placeholder="Optional verification / witness remarks"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div className="p-2.5 rounded-lg bg-black/30 border border-white/[0.05] flex flex-wrap justify-between items-center gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Month 1 Interest: <strong className="text-white">₹{currentMonthlyInterestRupees}</strong> · Est. {estDuration}-Month Settlement ({interestPolicy === "COMPOUND_MONTHLY" ? "Compound" : "Simple"}):
                </span>
                <span className="font-mono font-bold text-[#DFC488]">
                  {formatINR(estSixMonthAccrual.netPayableToRelease)}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsAddModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={isSubmittingCreate}>
                {isSubmittingCreate ? "Saving..." : "Create Girvi Loan & Generate Parchi"}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Printable Pledge / Repayment / Release Receipt & Payment History Dialog */}
      {selectedReceiptLoan && (
        <GlassDialog
          isOpen={!!selectedReceiptLoan}
          onClose={() => setSelectedReceiptLoan(null)}
          title={`Girvi Voucher & Ledger · ${selectedReceiptLoan.loanNumber}`}
          description={`Vault: ${selectedReceiptLoan.safeLocation || "Tijori #1"} · Packet: ${selectedReceiptLoan.packetNumber || "PKT"}`}
          maxWidth="lg"
        >
          {(() => {
            const accrual = getLoanAccrual(selectedReceiptLoan);
            const policy = normalizeInterestPolicy(
              selectedReceiptLoan.interestPolicy,
              selectedReceiptLoan.interestType
            );
            const paymentsList: GirviPaymentRecord[] = selectedReceiptLoan.payments || [];
            const activePayment =
              paymentsList.find((p) => p.id === selectedPaymentId) || paymentsList[0] || null;

            return (
              <div className="space-y-4">
                {/* Receipt View Mode Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-2 no-print">
                  <div className="inline-flex p-1 rounded-lg bg-black/30 border border-white/[0.06] text-xs">
                    {[
                      { id: "pledge", label: "Pledge Ticket (Form 7)" },
                      { id: "repayment", label: `Repayment Receipt (${paymentsList.length})` },
                      ...(selectedReceiptLoan.status === "released"
                        ? [{ id: "release", label: "Release Certificate" }]
                        : []),
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setReceiptMode(tab.id as ReceiptViewMode)}
                        className={`px-3 py-1 rounded transition-colors ${
                          receiptMode === tab.id
                            ? "bg-[#C5A059]/25 text-[#DFC488] font-semibold"
                            : "text-[var(--text-secondary)] hover:text-white"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  {isLoadingReceipt && (
                    <span className="text-[11px] text-[var(--text-tertiary)]">Refreshing ledger...</span>
                  )}
                </div>

                {/* Printable Receipt Paper */}
                <div className="p-6 rounded-xl bg-white text-black text-xs space-y-4 font-serif">
                  <div className="text-center pb-3 border-b-2 border-black space-y-1">
                    <h2 className="text-xl font-bold uppercase tracking-wider">{shopName}</h2>
                    <p className="text-[10px] text-gray-600">
                      Govt. Licensed Pawn Broker &amp; Fine Jewellery Showroom · Sarafa Bazaar
                    </p>
                    <div className="text-[12px] font-sans font-bold pt-1 uppercase tracking-wide">
                      {receiptMode === "pledge" && "Form No. 7 · Pledge Receipt / गिरवी रसीद पर्ची"}
                      {receiptMode === "repayment" && "Girvi Repayment Receipt / गिरवी भुगतान रसीद"}
                      {receiptMode === "release" && "Girvi Pledge Release Certificate / गिरवी चुकता प्रमाण पत्र"}
                    </div>
                  </div>

                  {/* Header Grid */}
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-sans border-b border-black pb-3">
                    <div>
                      <strong>Loan No (खाता नं):</strong> {selectedReceiptLoan.loanNumber}
                    </div>
                    <div className="text-right">
                      <strong>Pledge Date:</strong>{" "}
                      {new Date(selectedReceiptLoan.startDate).toLocaleDateString("en-IN")}
                    </div>
                    <div>
                      <strong>Vault Packet No:</strong>{" "}
                      <span className="font-bold underline">{selectedReceiptLoan.packetNumber || "PKT-101"}</span>
                    </div>
                    <div className="text-right">
                      <strong>Safe Location:</strong>{" "}
                      <span>{selectedReceiptLoan.safeLocation || "Tijori #1"}</span>
                    </div>
                    <div>
                      <strong>Borrower:</strong> {selectedReceiptLoan.customerName}
                    </div>
                    <div className="text-right">
                      <strong>Phone:</strong> {selectedReceiptLoan.customerPhone}
                    </div>
                    <div>
                      <strong>Interest Policy:</strong> {policy} ({selectedReceiptLoan.monthlyInterestRate}%/mo)
                    </div>
                    <div className="text-right">
                      <strong>Status:</strong> {selectedReceiptLoan.status.toUpperCase()}
                    </div>
                  </div>

                  {/* Mode 1: Pledge Ticket */}
                  {receiptMode === "pledge" && (
                    <>
                      <table className="w-full text-left border border-black text-[11px] font-sans">
                        <thead className="bg-gray-100 border-b border-black">
                          <tr>
                            <th className="p-1.5 border-r border-black">Article Description</th>
                            <th className="p-1.5 border-r border-black">Metal</th>
                            <th className="p-1.5 border-r border-black">Purity</th>
                            <th className="p-1.5 border-r border-black text-right">Gross Wt</th>
                            <th className="p-1.5 text-right">Net Wt</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedReceiptLoan.ornaments.map((o) => (
                            <tr key={o.id} className="border-b border-black">
                              <td className="p-1.5 border-r border-black font-medium">{o.name}</td>
                              <td className="p-1.5 border-r border-black uppercase">{o.metal}</td>
                              <td className="p-1.5 border-r border-black">{o.purity}</td>
                              <td className="p-1.5 border-r border-black text-right font-mono">
                                {formatGrams(o.grossWeight)}
                              </td>
                              <td className="p-1.5 text-right font-mono">{formatGrams(o.netWeight)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <div className="p-3 bg-gray-50 border border-black text-[11px] font-sans space-y-1.5">
                        <div className="flex justify-between">
                          <span>1. Original Loan Principal (मूलधन):</span>
                          <span className="font-mono font-bold">
                            {formatINR(selectedReceiptLoan.principalAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>2. Principal Repaid / Remaining Unpaid Base:</span>
                          <span className="font-mono">
                            {formatINR(selectedReceiptLoan.principalRepaid)} repaid ·{" "}
                            <strong>{formatINR(accrual.remainingPrincipal)} unpaid</strong>
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>3. Accrued Interest ({accrual.monthsElapsed} mos, {policy}):</span>
                          <span className="font-mono font-semibold">
                            {formatINR(accrual.totalAccruedInterest)} (Paid: {formatINR(selectedReceiptLoan.totalInterestPaid)})
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-black pt-1 text-sm font-bold">
                          <span>NET PAYABLE TO REDEEM TODAY:</span>
                          <span className="font-mono">{formatINR(accrual.netPayableToRelease)}</span>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Mode 2: Repayment Receipt */}
                  {receiptMode === "repayment" && (
                    <div className="space-y-3 font-sans text-[11px]">
                      {paymentsList.length === 0 ? (
                        <div className="p-4 border border-dashed border-gray-400 text-center text-gray-600">
                          No repayments have been posted for this loan yet.
                        </div>
                      ) : (
                        <>
                          {paymentsList.length > 1 && (
                            <div className="no-print flex items-center gap-2">
                              <span className="font-semibold">Select Receipt:</span>
                              <select
                                value={activePayment?.id || ""}
                                onChange={(e) => setSelectedPaymentId(e.target.value)}
                                className="border border-gray-400 rounded px-2 py-1 text-xs bg-white text-black"
                              >
                                {paymentsList.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.receiptNumber} · {new Date(p.date).toLocaleDateString("en-IN")} · {formatINR(p.amount)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                          {activePayment && (
                            <div className="p-3 bg-gray-50 border border-black space-y-1.5">
                              <div className="flex justify-between font-bold border-b border-gray-300 pb-1">
                                <span>Receipt / Voucher #: {activePayment.receiptNumber}</span>
                                <span>Date: {new Date(activePayment.date).toLocaleString("en-IN")}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Transaction Type:</span>
                                <span className="uppercase font-semibold">
                                  {activePayment.action === "release" ? "Full Release Settlement" : "Partial Repayment"}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>Principal Paid:</span>
                                <span className="font-mono font-semibold">
                                  {formatINR(activePayment.principalPaid ?? (activePayment.type === "principal" ? activePayment.amount : 0))}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>Interest Paid:</span>
                                <span className="font-mono font-semibold">
                                  {formatINR(activePayment.interestPaid ?? (activePayment.type === "interest" ? activePayment.amount : 0))}
                                </span>
                              </div>
                              <div className="flex justify-between border-t border-black pt-1 text-sm font-bold">
                                <span>TOTAL COLLECTED ({activePayment.paymentMethod}):</span>
                                <span className="font-mono">{formatINR(activePayment.amount)}</span>
                              </div>
                              <div className="flex justify-between text-[10px] text-gray-700 pt-1">
                                <span>Remaining Unpaid Principal After Payment:</span>
                                <span className="font-mono font-bold">{formatINR(accrual.remainingPrincipal)}</span>
                              </div>
                              {activePayment.notes && (
                                <div className="text-[10px] text-gray-700">
                                  <strong>Notes:</strong> {activePayment.notes}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Mode 3: Full Release Certificate */}
                  {receiptMode === "release" && (
                    <div className="space-y-3 font-sans text-[11px]">
                      <div className="p-3 bg-emerald-50 border border-black space-y-1.5">
                        <div className="font-bold text-sm uppercase">
                          Pledge Settled &amp; Ornaments Released
                        </div>
                        <div className="flex justify-between">
                          <span>Settled Date:</span>
                          <span className="font-mono font-semibold">
                            {selectedReceiptLoan.settledDate
                              ? new Date(selectedReceiptLoan.settledDate).toLocaleString("en-IN")
                              : new Date().toLocaleDateString("en-IN")}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Release Authorized By:</span>
                          <span className="font-mono font-semibold">
                            {selectedReceiptLoan.releaseAuthorizedById || "Authorized Officer"}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Total Principal Settled:</span>
                          <span className="font-mono font-bold">
                            {formatINR(selectedReceiptLoan.principalRepaid)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Total Interest Settled:</span>
                          <span className="font-mono font-bold">
                            {formatINR(selectedReceiptLoan.totalInterestPaid)}
                          </span>
                        </div>
                        <div className="pt-1 border-t border-gray-300 text-[10px]">
                          <strong>Released Packet:</strong> {selectedReceiptLoan.packetNumber} from{" "}
                          {selectedReceiptLoan.safeLocation} ({selectedReceiptLoan.ornaments.map((o) => o.name).join(", ")})
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Full Transaction Payment History Ledger */}
                  <div className="p-2.5 bg-gray-50 border border-black text-[10px] font-sans space-y-1.5">
                    <div className="font-bold uppercase tracking-wider">
                      Full Transaction Payment History ({paymentsList.length})
                    </div>
                    {paymentsList.length === 0 ? (
                      <div className="text-gray-600">No payments recorded yet.</div>
                    ) : (
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-gray-400 text-[9px] uppercase">
                            <th className="py-1">Date</th>
                            <th className="py-1">Voucher</th>
                            <th className="py-1">Action</th>
                            <th className="py-1 text-right">Principal</th>
                            <th className="py-1 text-right">Interest</th>
                            <th className="py-1 text-right">Total</th>
                            <th className="py-1 text-right">Mode</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paymentsList.map((p) => (
                            <tr
                              key={p.id}
                              onClick={() => {
                                setSelectedPaymentId(p.id);
                                setReceiptMode("repayment");
                              }}
                              className="border-t border-gray-200 cursor-pointer hover:bg-gray-100"
                            >
                              <td className="py-1 font-mono">
                                {new Date(p.date).toLocaleDateString("en-IN")}
                              </td>
                              <td className="py-1 font-mono">{p.receiptNumber}</td>
                              <td className="py-1 uppercase">{p.action || p.type}</td>
                              <td className="py-1 text-right font-mono">
                                {formatINR(p.principalPaid ?? (p.type === "principal" ? p.amount : 0))}
                              </td>
                              <td className="py-1 text-right font-mono">
                                {formatINR(p.interestPaid ?? (p.type === "interest" ? p.amount : 0))}
                              </td>
                              <td className="py-1 text-right font-mono font-bold">
                                {formatINR(p.amount)}
                              </td>
                              <td className="py-1 text-right">{p.paymentMethod}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  {/* Signature Block */}
                  <div className="grid grid-cols-2 pt-6 text-[11px] font-sans">
                    <div className="text-center">
                      <div className="border-t border-black pt-1 w-40 mx-auto">
                        Borrower Signature (कर्जदार हस्ताक्षर)
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="border-t border-black pt-1 w-44 mx-auto">
                        For {shopName} (अधिकृत हस्ताक्षर)
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-gray-200 flex justify-end gap-2 no-print">
                    <GlassButton
                      variant="primary"
                      size="sm"
                      onClick={() => window.print()}
                      icon={<Printer size={14} />}
                    >
                      Print Receipt
                    </GlassButton>
                  </div>
                </div>
              </div>
            );
          })()}
        </GlassDialog>
      )}

      {/* Girvi Partial Repayment / Release Dialog */}
      {settleTargetLoan && (
        <GlassDialog
          isOpen={Boolean(settleTargetLoan)}
          onClose={() => setSettleTargetLoan(null)}
          title={`Girvi Settlement · ${settleTargetLoan.loanNumber}`}
          description={`Borrower: ${settleTargetLoan.customerName} · Remaining Unpaid Principal: ${formatINR(getLoanAccrual(settleTargetLoan).remainingPrincipal)}`}
          maxWidth="md"
        >
          {(() => {
            const accrual = getLoanAccrual(settleTargetLoan);
            const policy = normalizeInterestPolicy(
              settleTargetLoan.interestPolicy,
              settleTargetLoan.interestType
            );
            return (
              <form onSubmit={handleSettleSubmit} className="space-y-3 text-xs">
                {settleError && (
                  <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400">
                    {settleError}
                  </div>
                )}

                <div className="p-3 rounded-lg bg-black/30 border border-white/[0.06] space-y-1 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Interest Policy ({accrual.monthsElapsed} mos):</span>
                    <span className="font-mono text-[#DFC488]">{policy}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Accrued on Unpaid Principal:</span>
                    <span className="font-mono">{formatINR(accrual.totalAccruedInterest)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Unpaid Interest Due:</span>
                    <span className="font-mono text-[var(--accent-emerald)] font-bold">
                      {formatINR(accrual.unpaidInterest)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-white/[0.06] pt-1 font-bold">
                    <span>Net Payable to Release:</span>
                    <span className="font-mono text-[#DFC488]">
                      {formatINR(accrual.netPayableToRelease)}
                    </span>
                  </div>
                </div>

                <GlassSelect
                  label="Settlement Action *"
                  value={settleAction}
                  onChange={(val) => {
                    const next = val as "release" | "partial_payment";
                    setSettleAction(next);
                    if (next === "partial_payment") {
                      setSettlePrincipal("0");
                      setWaiveInterest(false);
                    } else {
                      setSettlePrincipal(String(accrual.remainingPrincipal));
                      setSettleInterest(String(accrual.unpaidInterest));
                    }
                  }}
                  options={[
                    { value: "release", label: "Full Release & Return Ornaments" },
                    { value: "partial_payment", label: "Partial Interest / Principal Payment" },
                  ]}
                />

                <div className="grid grid-cols-2 gap-3">
                  <GlassInput
                    label="Interest Paid (₹)"
                    type="number"
                    step="0.01"
                    prefixSymbol="₹"
                    value={settleInterest}
                    onChange={(e) => setSettleInterest(e.target.value)}
                  />
                  <GlassInput
                    label="Principal Repaid (₹)"
                    type="number"
                    step="0.01"
                    prefixSymbol="₹"
                    value={settlePrincipal}
                    onChange={(e) => setSettlePrincipal(e.target.value)}
                    disabled={settleAction === "release"}
                  />
                </div>

                {settleAction === "release" &&
                  Number(settleInterest || 0) < accrual.unpaidInterest && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer text-amber-300 font-medium">
                        <input
                          type="checkbox"
                          checked={waiveInterest}
                          onChange={(e) => setWaiveInterest(e.target.checked)}
                        />
                        <ShieldCheck size={14} />
                        <span>Explicit Interest Waiver (Owner/Admin Authorization)</span>
                      </label>
                      {waiveInterest && (
                        <GlassInput
                          label="Waiver Reason *"
                          placeholder="e.g. Owner approved goodwill interest discount"
                          value={waiverReason}
                          onChange={(e) => setWaiverReason(e.target.value)}
                          required
                        />
                      )}
                    </div>
                  )}

                <GlassSelect
                  label="Collection Mode *"
                  value={settleMode}
                  onChange={(val) => setSettleMode(val as "Cash" | "UPI" | "Bank")}
                  options={[
                    { value: "Cash", label: "Cash Drawer (1010)", dotColor: "#1B7F46" },
                    { value: "UPI", label: "UPI / GPay (1030)", dotColor: "#4F8FF7" },
                    { value: "Bank", label: "Bank Transfer (1020)", dotColor: "#9B6CF6" },
                  ]}
                />

                <GlassInput
                  label="Receipt Notes"
                  placeholder="Optional reference..."
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                />

                <div className="flex justify-end gap-2 pt-2">
                  <GlassButton variant="ghost" type="button" onClick={() => setSettleTargetLoan(null)}>
                    Cancel
                  </GlassButton>
                  <GlassButton variant="primary" type="submit" disabled={isSubmittingSettle}>
                    {isSubmittingSettle
                      ? "Processing..."
                      : settleAction === "release"
                      ? "Confirm Authorized Release"
                      : "Post Payment Receipt"}
                  </GlassButton>
                </div>
              </form>
            );
          })()}
        </GlassDialog>
      )}
    </div>
  );
};
