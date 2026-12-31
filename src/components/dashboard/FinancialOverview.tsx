"use client";

import React, { useState, useEffect } from "react";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassButton } from "../glass/GlassButton";
import {
  AnimatedNumber,
  SkymetricsCard,
  DeltaPill,
  DirectionDot,
} from "../motion/MotionPrimitives";
import {
  TrendingUp,
  Receipt,
  Coins,
  Scale,
  Printer,
  ArrowUpRight,
  AlertTriangle,
  Building2,
  Landmark,
  Hammer,
  Truck,
  Users,
  Wrench,
  Sparkles,
  Search,
  Clock,
  ArrowRight,
  FileSpreadsheet,
} from "lucide-react";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { StockItem } from "../../modules/inventory/types";
import { Customer } from "../../modules/customers/types";
import { Karigar } from "../../modules/karigar/types";
import { SupplierProfile } from "../../modules/suppliers/types";
import { GirviLoan } from "../../modules/girvi/types";
import { RepairJob, CustomBookingOrder } from "../../modules/repairs/types";
import { ConsignmentMemo } from "../../modules/wholesale/types";
import { Account } from "../../modules/accounts/types";
import { useAuth } from "../../modules/auth/AuthContext";
import { formatINR, formatGrams } from "../../lib/formatters";

export interface FinancialOverviewProps {
  onSelectCalculator?: () => void;
  onOpenInvoice?: () => void;
  onNavigateTab?: (href: string) => void;
  invoices?: FinalizedInvoice[];
  stockItems?: StockItem[];
  customers?: Customer[];
  karigars?: Karigar[];
  suppliers?: SupplierProfile[];
  girviLoans?: GirviLoan[];
  repairs?: RepairJob[];
  bookings?: CustomBookingOrder[];
  memos?: ConsignmentMemo[];
  accounts?: Account[];
  gold24kRate?: number;
  silverRate?: number;
  onViewInvoice?: (invoice: FinalizedInvoice) => void;
  shopName?: string;
}

export const FinancialOverview: React.FC<FinancialOverviewProps> = ({
  onSelectCalculator,
  onOpenInvoice,
  onNavigateTab,
  invoices = [],
  stockItems = [],
  customers = [],
  karigars = [],
  suppliers = [],
  girviLoans = [],
  repairs = [],
  bookings = [],
  memos = [],
  accounts = [],
  gold24kRate = 150000,
  silverRate = 95000,
  onViewInvoice,
}) => {
  const { user, role, hasPermission } = useAuth();
  const isOwnerOrManager = hasPermission("VIEW_OWNER_REPORTS");

  const [stockSearchQuery, setStockSearchQuery] = useState("");
  const [onboarding, setOnboarding] = useState<any>(null);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [supportData, setSupportData] = useState<{ announcements: any[]; tickets: any[] }>({ announcements: [], tickets: [] });
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketMsg, setTicketMsg] = useState("");
  const [ticketBusy, setTicketBusy] = useState(false);
  const [ticketNotice, setTicketNotice] = useState("");

  useEffect(() => {
    if (!isOwnerOrManager) return;
    fetch("/api/onboarding")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.checklist) {
          setOnboarding(j.checklist);
          if (j.checklist.completedCount < j.checklist.totalCount) setChecklistOpen(true);
        }
      })
      .catch(() => {});
    fetch("/api/support")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.success) setSupportData({ announcements: j.announcements || [], tickets: j.tickets || [] });
      })
      .catch(() => {});
  }, [isOwnerOrManager]);

  const handleToggleOnboardingSkip = async (stepKey: string, skipped: boolean) => {
    const res = await fetch("/api/onboarding", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stepKey, skipped }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json.checklist) setOnboarding(json.checklist);
    }
  };

  const handleCreateSupportTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketMsg.trim()) return;
    setTicketBusy(true);
    setTicketNotice("");
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: ticketSubject.trim(), message: ticketMsg.trim(), category: "GENERAL" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTicketNotice(json.error || "Unable to submit ticket.");
      } else {
        setTicketSubject("");
        setTicketMsg("");
        setTicketNotice("Support ticket logged. Our SaaS specialists will reply shortly.");
        setSupportData((prev) => ({ ...prev, tickets: [json.ticket, ...prev.tickets] }));
      }
    } finally {
      setTicketBusy(false);
    }
  };

  // 1. Sales & Revenue Aggregates
  const totalSalesVolume = invoices.reduce((s, inv) => s + inv.grandTotal, 0);
  const goldDispatchedGrams = invoices
    .flatMap((inv) => inv.items.filter((i) => i.metal === "gold"))
    .reduce((s, i) => s + i.grossWeight, 0);
  const invoiceCount = invoices.length;

  // 2. Physical Inventory & Valuation
  const inShowcaseItems = stockItems.filter(
    (i) => i.status === "in_showcase" || i.status === "in_vault"
  );
  const goldStockItems = inShowcaseItems.filter((i) => i.metal === "gold");
  const silverStockItems = inShowcaseItems.filter((i) => i.metal === "silver");

  const totalGoldGrossGrams = goldStockItems.reduce((s, i) => s + i.grossWeight, 0);
  const totalGoldFineGrams = goldStockItems.reduce(
    (s, i) => s + (i.fineWeight || i.netWeight * 0.916),
    0
  );
  const totalSilverGrossGrams = silverStockItems.reduce((s, i) => s + i.grossWeight, 0);

  const totalAcquisitionCost = inShowcaseItems.reduce(
    (s, i) => s + (i.acquisitionCost || 0),
    0
  );
  const goldRetailVal = totalGoldFineGrams * (gold24kRate / 10);
  const silverRetailVal = (totalSilverGrossGrams / 1000) * silverRate;
  const totalEstimatedStockValuation = Math.round(goldRetailVal + silverRetailVal);
  const unrealizedGrossMargin = Math.max(
    0,
    totalEstimatedStockValuation - totalAcquisitionCost
  );

  // 3. Sarafa Working Capital & Balances
  const drawerCash = accounts.find((a) => a.code === "1010")?.balance || 0;
  const bankCurrent = accounts.find((a) => a.code === "1020")?.balance || 0;
  const upiSettled = accounts.find((a) => a.code === "1030")?.balance || 0;
  const liquidCashBank = drawerCash + bankCurrent + upiSettled;

  const customerReceivables = customers.reduce(
    (s, c) => s + (c.outstandingCredit < 0 ? Math.abs(c.outstandingCredit) : 0),
    0
  );
  const supplierPayables = suppliers.reduce(
    (s, sup) => s + (sup.outstandingBalanceINR || 0),
    0
  );

  const karigarPureGoldGrams = karigars.reduce(
    (s, k) => s + Math.max(0, k.pureGoldBalanceGrams || 0),
    0
  );
  const karigarLabourDue = karigars.reduce((s, k) => s + (k.labourBalanceDue || 0), 0);

  const activeGirviLoans = girviLoans.filter((g) => g.status === "active");
  const girviCapitalDeployed = activeGirviLoans.reduce(
    (s, g) => s + (g.principalAmount - g.principalRepaid),
    0
  );

  const activeConsignmentMemos = memos.filter(
    (m) => m.status === "active_issued" || m.status === "partially_settled"
  );
  const memoGoodsValuation = activeConsignmentMemos.reduce((s, m) => {
    const onMemoItems = m.items.filter((i) => i.status === "on_memo");
    return s + onMemoItems.reduce((isum, it) => isum + it.totalValue, 0);
  }, 0);

  // 4. Operational Attention & Deliveries Radar
  const pendingBookings = bookings.filter(
    (b) => b.status === "booked" || b.status === "in_crafting"
  );
  const readyBookings = bookings.filter((b) => b.status === "ready");

  const pendingRepairs = repairs.filter(
    (r) => r.status === "received" || r.status === "in_repair"
  );
  const readyRepairs = repairs.filter((r) => r.status === "ready_for_delivery");

  const categoryCounts: Record<string, number> = {};
  inShowcaseItems.forEach((i) => {
    categoryCounts[i.category] = (categoryCounts[i.category] || 0) + 1;
  });
  const lowStockCategories = Object.entries(categoryCounts).filter(
    ([, count]) => count < 3
  );

  const searchedStock = stockSearchQuery.trim()
    ? stockItems.filter(
        (i) =>
          i.name.toLowerCase().includes(stockSearchQuery.toLowerCase()) ||
          i.sku.toLowerCase().includes(stockSearchQuery.toLowerCase()) ||
          i.barcode.includes(stockSearchQuery) ||
          i.category.toLowerCase().includes(stockSearchQuery.toLowerCase())
      )
    : inShowcaseItems.slice(0, 4);

  return (
    <div className="flex flex-col gap-5">
      {/* Platform Announcements & Support Bar */}
      {isOwnerOrManager && (supportData.announcements.length > 0 || true) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles size={14} className="text-[#DFC488] shrink-0" />
            {supportData.announcements[0] ? (
              <span className="truncate text-[var(--text-primary)]">
                <strong>{supportData.announcements[0].title}:</strong>{" "}
                <span className="text-[var(--text-secondary)]">{supportData.announcements[0].message}</span>
              </span>
            ) : (
              <span className="text-[var(--text-secondary)] truncate">
                JewelBill SaaS Concierge &amp; Showroom Operations Desk
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onboarding && onboarding.completedCount < onboarding.totalCount && (
              <button
                type="button"
                onClick={() => setChecklistOpen((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-[#C5A059]/15 text-[#DFC488] border border-[#C5A059]/30 font-semibold"
              >
                Setup: {onboarding.completedCount}/{onboarding.totalCount}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSupportModal(true)}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[var(--text-primary)] border border-[var(--border-subtle)] font-medium"
            >
              Support ({supportData.tickets.length})
            </button>
          </div>
        </div>
      )}

      {/* Guided 8-Step Showroom Setup Checklist */}
      {isOwnerOrManager && onboarding && onboarding.completedCount < onboarding.totalCount && checklistOpen && (
        <GlassPanel className="p-4 space-y-3 border-[#C5A059]/30">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Showroom Setup Checklist ({onboarding.completedCount} of {onboarding.totalCount} complete)
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Complete these live database milestones to configure your showroom end to end.
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-[#DFC488]">{onboarding.progressPct}%</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
            <div className="h-full bg-[#C5A059] transition-all" style={{ width: `${onboarding.progressPct}%` }} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            {(onboarding.steps || []).map((step: any) => (
              <div
                key={step.key}
                className={`p-2.5 rounded-xl border flex flex-col justify-between gap-2 ${
                  step.completed || step.skipped
                    ? "bg-emerald-500/8 border-emerald-500/20"
                    : "bg-white/[0.02] border-[var(--border-subtle)]"
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <span className="font-medium text-[var(--text-primary)]">{step.title}</span>
                  <span className="text-[10px] font-mono text-[#DFC488]">
                    {step.completed ? "Done" : step.skipped ? "Skipped" : "Pending"}
                  </span>
                </div>
                {!step.completed && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => onNavigateTab?.(step.route)}
                      className="text-[#DFC488] font-semibold hover:underline"
                    >
                      Configure &rarr;
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleOnboardingSkip(step.key, !step.skipped)}
                      className="text-[var(--text-tertiary)] hover:underline"
                    >
                      {step.skipped ? "Restore" : "Skip"}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </GlassPanel>
      )}

      {showSupportModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--surface-primary)] border border-[var(--border-strong)] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text-primary)]">JewelBill Platform Support</h3>
              <button type="button" onClick={() => setShowSupportModal(false)} className="text-xs text-[var(--text-secondary)]">
                Close
              </button>
            </div>
            {ticketNotice && (
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-400">
                {ticketNotice}
              </div>
            )}
            <form onSubmit={handleCreateSupportTicket} className="space-y-2.5 text-xs">
              <input
                type="text"
                required
                placeholder="Ticket subject (e.g. GSTIN billing or Thermal printer help)"
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                className="w-full p-2 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
              <textarea
                rows={3}
                required
                placeholder="Describe your request..."
                value={ticketMsg}
                onChange={(e) => setTicketMsg(e.target.value)}
                className="w-full p-2 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
              <GlassButton variant="primary" size="sm" type="submit" disabled={ticketBusy}>
                {ticketBusy ? "Submitting..." : "Submit Support Ticket"}
              </GlassButton>
            </form>
            {supportData.tickets.length > 0 && (
              <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-subtle)] text-xs">
                {supportData.tickets.map((t: any) => (
                  <div key={t.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[var(--text-primary)]">{t.subject}</span>
                    <GlassBadge variant={t.status === "RESOLVED" || t.status === "CLOSED" ? "emerald" : "gold"} size="sm">
                      {t.status}
                    </GlassBadge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* ============================================================== */}
      {/* EXECUTIVE / OWNER COMMAND CENTER DASHBOARD                     */}
      {/* ============================================================== */}
      {isOwnerOrManager ? (
        <>
          {/* Top 4 Executive Financial & Bullion KPI Cards (Zajno Card Anatomy + Roll-up Motion) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <SkymetricsCard index={0} className="p-4 sm:p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 shrink-0">
                    <TrendingUp size={14} />
                  </div>
                  <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">
                    Today&apos;s Sales Turnover
                  </span>
                </div>
                <DeltaPill
                  value={invoiceCount > 0 ? `${invoiceCount} bills` : "0 bills"}
                  positive
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400 num-tabular">
                  <AnimatedNumber
                    value={totalSalesVolume}
                    formatter={(v) => formatINR(Math.round(v))}
                  />
                </span>
                <DirectionDot positive />
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>{invoiceCount} counter invoices settled</span>
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">POS Live</span>
              </div>
            </SkymetricsCard>

            <SkymetricsCard
              index={1}
              onClick={() => onNavigateTab?.("/inventory")}
              className="p-4 sm:p-5 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1.5 rounded-lg bg-indigo-500/12 border border-indigo-500/25 text-indigo-600 dark:text-indigo-400 shrink-0">
                    <Receipt size={14} />
                  </div>
                  <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">
                    Stock Retail Valuation
                  </span>
                </div>
                <DeltaPill
                  value={`+${formatINR(unrealizedGrossMargin)}`}
                  positive={unrealizedGrossMargin >= 0}
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold tracking-tight text-[var(--text-primary)] num-tabular">
                  <AnimatedNumber
                    value={totalEstimatedStockValuation}
                    formatter={(v) => formatINR(Math.round(v))}
                  />
                </span>
                <DirectionDot positive />
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span className="truncate">Acquisition cost: {formatINR(totalAcquisitionCost)}</span>
                <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 shrink-0">Valuation</span>
              </div>
            </SkymetricsCard>

            <SkymetricsCard
              index={2}
              onClick={() => onNavigateTab?.("/inventory")}
              className="p-4 sm:p-5 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1.5 rounded-lg bg-[var(--accent-gold)]/15 border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] shrink-0">
                    <Coins size={14} />
                  </div>
                  <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">
                    Physical Gold in Safe
                  </span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] font-semibold shrink-0">
                  {inShowcaseItems.length} pcs
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold tracking-tight text-[var(--accent-gold-text)] num-tabular">
                  <AnimatedNumber
                    value={totalGoldGrossGrams}
                    formatter={(v) => formatGrams(v)}
                  />
                </span>
                <DirectionDot positive />
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Fine 24K Equiv: <strong className="text-[var(--accent-gold-text)]">{formatGrams(totalGoldFineGrams)}</strong></span>
                <span className="text-[11px] font-medium text-[var(--accent-gold-text)] shrink-0">Bullion</span>
              </div>
            </SkymetricsCard>

            <SkymetricsCard
              index={3}
              onClick={() => onNavigateTab?.("/accounts")}
              className="p-4 sm:p-5 flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1.5 rounded-lg bg-teal-500/12 border border-teal-500/25 text-teal-600 dark:text-teal-400 shrink-0">
                    <Landmark size={14} />
                  </div>
                  <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">
                    Liquid Cash &amp; Bank
                  </span>
                </div>
                <DeltaPill value="Live" positive />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold tracking-tight text-teal-600 dark:text-teal-400 num-tabular">
                  <AnimatedNumber
                    value={liquidCashBank}
                    formatter={(v) => formatINR(Math.round(v))}
                  />
                </span>
                <DirectionDot positive />
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span className="truncate">
                  Drawer: {formatINR(drawerCash)} · Bank: {formatINR(bankCurrent)}
                </span>
                <span className="text-[11px] font-medium text-teal-600 dark:text-teal-400 shrink-0">Treasury</span>
              </div>
            </SkymetricsCard>
          </div>

          {/* Sarafa Working Capital Ledger Balances (6 Cards) */}
          <div className="p-4 sm:p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-lg bg-[var(--accent-gold)]/15 border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] shrink-0">
                  <Scale size={15} />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-bold tracking-tight text-[var(--text-primary)] flex flex-wrap items-center gap-2">
                    <span>Sarafa Working Capital &amp; Bullion Balances</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)]">
                      रोकड़ व धातु स्थिति
                    </span>
                  </h3>
                </div>
              </div>
              <span className="text-[11px] text-[var(--accent-emerald)] font-mono font-medium bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-border)] px-2 py-0.5 rounded-md">
                Real-time Ledger Sync
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {/* Customer Udhar */}
              <div
                onClick={() => onNavigateTab && onNavigateTab("/customers")}
                className="p-3 rounded-xl bg-[var(--accent-gold-soft)]/50 border border-[var(--accent-gold-border)] hover:brightness-95 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>Customer Udhar</span>
                  <div className="p-1 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400">
                    <Users size={12} />
                  </div>
                </div>
                <div className="text-sm sm:text-base font-bold text-[var(--accent-gold-text)] mt-1.5 num-tabular">
                  {formatINR(customerReceivables)}
                </div>
                <div className="text-[10px] text-[var(--accent-gold-text)] mt-1 flex items-center gap-1 font-medium">
                  <span>Ledger Due</span>
                  <ArrowRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>

              {/* Supplier Payables */}
              <div
                onClick={() => onNavigateTab && onNavigateTab("/purchases")}
                className="p-3 rounded-xl bg-[var(--accent-coral-soft)]/50 border border-[var(--accent-coral-border)] hover:brightness-95 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>Supplier Dues</span>
                  <div className="p-1 rounded-md bg-red-500/15 text-[var(--accent-coral)]">
                    <Truck size={12} />
                  </div>
                </div>
                <div className="text-sm sm:text-base font-bold text-[var(--accent-coral)] mt-1.5 num-tabular">
                  {formatINR(supplierPayables)}
                </div>
                <div className="text-[10px] text-[var(--text-tertiary)] mt-1 flex items-center gap-1">
                  <span>{suppliers.length} bullion parties</span>
                </div>
              </div>

              {/* Karigar Pure Gold */}
              <div
                onClick={() => onNavigateTab && onNavigateTab("/karigar")}
                className="p-3 rounded-xl bg-orange-500/5 border border-orange-500/20 hover:bg-orange-500/10 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>Karigar 24K Gold</span>
                  <div className="p-1 rounded-md bg-orange-500/15 text-orange-600 dark:text-orange-400">
                    <Hammer size={12} />
                  </div>
                </div>
                <div className="text-sm sm:text-base font-bold text-orange-600 dark:text-orange-400 mt-1.5 num-tabular">
                  {formatGrams(karigarPureGoldGrams)}
                </div>
                <div className="text-[10px] text-[var(--text-tertiary)] mt-1">
                  <span>Wages: {formatINR(karigarLabourDue)}</span>
                </div>
              </div>

              {/* Active Girvi Capital */}
              <div
                onClick={() => onNavigateTab && onNavigateTab("/girvi")}
                className="p-3 rounded-xl bg-[var(--accent-emerald-soft)]/50 border border-[var(--accent-emerald-border)] hover:brightness-95 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>Girvi Principal</span>
                  <div className="p-1 rounded-md bg-emerald-500/15 text-[var(--accent-emerald)]">
                    <Landmark size={12} />
                  </div>
                </div>
                <div className="text-sm sm:text-base font-bold text-[var(--accent-emerald)] mt-1.5 num-tabular">
                  {formatINR(girviCapitalDeployed)}
                </div>
                <div className="text-[10px] text-[var(--text-tertiary)] mt-1">
                  <span>{activeGirviLoans.length} active loans</span>
                </div>
              </div>

              {/* Wholesale Consignments */}
              <div
                onClick={() => onNavigateTab && onNavigateTab("/wholesale")}
                className="p-3 rounded-xl bg-sky-500/5 border border-sky-500/20 hover:bg-sky-500/10 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>Wholesale Memos</span>
                  <div className="p-1 rounded-md bg-sky-500/15 text-sky-600 dark:text-sky-400">
                    <FileSpreadsheet size={12} />
                  </div>
                </div>
                <div className="text-sm sm:text-base font-bold text-sky-600 dark:text-sky-400 mt-1.5 num-tabular">
                  {formatINR(memoGoodsValuation)}
                </div>
                <div className="text-[10px] text-[var(--text-tertiary)] mt-1">
                  <span>{activeConsignmentMemos.length} B2B memos</span>
                </div>
              </div>

              {/* Physical Silver Stock */}
              <div
                onClick={() => onNavigateTab && onNavigateTab("/inventory")}
                className="p-3 rounded-xl bg-slate-500/5 border border-slate-500/20 hover:bg-slate-500/10 transition-all cursor-pointer group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>Silver Stock</span>
                  <div className="p-1 rounded-md bg-slate-500/15 text-slate-600 dark:text-slate-300">
                    <Scale size={12} />
                  </div>
                </div>
                <div className="text-sm sm:text-base font-bold text-[var(--text-primary)] mt-1.5 num-tabular">
                  {(totalSilverGrossGrams / 1000).toFixed(2)} kg
                </div>
                <div className="text-[10px] text-[var(--text-tertiary)] mt-1">
                  <span>Val: {formatINR(silverRetailVal)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Sarafa Operational Action Rail */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
            <GlassButton
              variant="gold-outline"
              size="sm"
              className="w-full justify-center"
              onClick={onSelectCalculator}
              icon={<Coins size={14} />}
            >
              Counter Calc
            </GlassButton>
            <GlassButton
              variant="primary"
              size="sm"
              className="w-full justify-center"
              onClick={onOpenInvoice}
              icon={<Receipt size={14} />}
            >
              New Tax Bill
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              onClick={() => onNavigateTab && onNavigateTab("/girvi")}
              icon={<Landmark size={14} />}
            >
              New Girvi
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              onClick={() => onNavigateTab && onNavigateTab("/karigar")}
              icon={<Hammer size={14} />}
            >
              Issue Bullion
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              onClick={() => onNavigateTab && onNavigateTab("/wholesale")}
              icon={<FileSpreadsheet size={14} />}
            >
              Issue Memo
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              onClick={() => onNavigateTab && onNavigateTab("/accounts")}
              icon={<Building2 size={14} />}
            >
              Cash Closing
            </GlassButton>
          </div>
        </>
      ) : (
        /* ============================================================== */
        /* FRONT-COUNTER SALESPERSON TERMINAL (COSTS & MARGINS MASKED)    */
        /* ============================================================== */
        <div className="space-y-5">
          <div className="p-5 sm:p-6 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold text-[var(--accent-emerald)] uppercase tracking-wider block">
                  Front-Counter Billing Terminal
                </span>
                <h2 className="text-lg sm:text-xl font-semibold text-[var(--text-primary)] mt-0.5">
                  Welcome, {user.fullName} ({role.replace("_", " ")})
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Today&apos;s Daily Sarafa Board: 24K @ {formatINR(gold24kRate)}/10g · 22K (916) @{" "}
                  {formatINR(Math.round((gold24kRate / 24) * 22))}/10g · Silver @{" "}
                  {formatINR(silverRate)}/kg
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <GlassButton
                  variant="primary"
                  size="sm"
                  onClick={onSelectCalculator}
                  icon={<Coins size={14} />}
                >
                  Quick Pricing Calc
                </GlassButton>
                <GlassButton
                  variant="secondary"
                  size="sm"
                  onClick={onOpenInvoice}
                  icon={<Receipt size={14} />}
                >
                  Create Bill
                </GlassButton>
              </div>
            </div>

            {/* Quick Barcode / SKU Showcase Item Search for Counter Staff */}
            <div className="pt-1">
              <div className="relative">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]"
                />
                <input
                  type="text"
                  placeholder="Scan barcode gun or search ornament SKU, name, tray..."
                  value={stockSearchQuery}
                  onChange={(e) => setStockSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 rounded-xl glass-input text-xs"
                />
              </div>

              {stockSearchQuery.trim() && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {searchedStock.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)] truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-tertiary)] font-mono truncate">
                          {item.sku} · {item.purityDisplay} · {item.trayLocation}
                        </div>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <div className="font-semibold text-[var(--text-primary)] num-tabular">
                          {item.grossWeight.toFixed(3)}g
                        </div>
                        <GlassBadge
                          variant={item.status === "in_showcase" ? "emerald" : "neutral"}
                          size="sm"
                        >
                          {item.status.replace("_", " ")}
                        </GlassBadge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Salesperson Counter Metrics Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <SkymetricsCard index={0} className="p-4 sm:p-5">
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                Today&apos;s Bills Settled
              </div>
              <div className="text-2xl font-semibold text-[var(--text-primary)] mt-1">
                <AnimatedNumber value={invoiceCount} formatter={(v) => `${Math.round(v)} Invoices`} />
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
                100% payments reconciled
              </div>
            </SkymetricsCard>
            <SkymetricsCard index={1} className="p-4 sm:p-5">
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                Gold Weight Dispatched
              </div>
              <div className="text-2xl font-semibold text-[var(--text-primary)] mt-1">
                <AnimatedNumber value={goldDispatchedGrams} formatter={(v) => formatGrams(v)} />
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
                Handed over to retail customers
              </div>
            </SkymetricsCard>
            <SkymetricsCard index={2} className="p-4 sm:p-5">
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                Ready for Delivery
              </div>
              <div className="text-2xl font-semibold text-[var(--text-primary)] mt-1">
                <AnimatedNumber
                  value={readyBookings.length + readyRepairs.length}
                  formatter={(v) => `${Math.round(v)} Orders`}
                />
              </div>
              <div className="text-[11px] text-[var(--text-tertiary)] mt-1">
                Awaiting customer pickup
              </div>
            </SkymetricsCard>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* LOWER SECTION: RECENT INVOICES & OPERATIONAL RADAR             */}
      {/* ============================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Invoices Table (8 cols) */}
        <div className="lg:col-span-8">
          <GlassPanel className="p-4 sm:p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Recent Counter Invoices &amp; Settlements
                </h3>
                <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                  Immutable tax snapshots with locked metal rates &amp; GST
                </p>
              </div>
              <GlassButton
                variant="secondary"
                size="sm"
                onClick={onOpenInvoice}
                icon={<ArrowUpRight size={14} />}
              >
                New Invoice
              </GlassButton>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[540px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-tertiary)] uppercase tracking-wider text-[10px]">
                    <th className="pb-2.5 font-semibold">Bill No.</th>
                    <th className="pb-2.5 font-semibold">Customer</th>
                    <th className="pb-2.5 font-semibold">Item &amp; Weight</th>
                    <th className="pb-2.5 font-semibold text-right">Amount</th>
                    <th className="pb-2.5 font-semibold text-center">Status</th>
                    <th className="pb-2.5 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {invoices.slice(0, 6).map((inv) => (
                    <tr
                      key={inv.id}
                      className="hover:bg-[var(--surface-secondary)]/50 transition-colors"
                    >
                      <td className="py-3 font-mono text-[var(--text-primary)] font-semibold">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3">
                        <div className="font-medium text-[var(--text-primary)]">
                          {inv.customer.name}
                        </div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">
                          {new Date(inv.invoiceDate).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          · {inv.payments?.[0]?.method || "UPI"}
                        </div>
                      </td>
                      <td className="py-3">
                        <div className="text-[var(--text-primary)]">
                          {inv.items[0]?.name || "Gold Ornament"}
                        </div>
                        <div className="text-[10px] text-[var(--text-secondary)] num-tabular">
                          {inv.items.reduce((s, i) => s + i.grossWeight, 0).toFixed(3)}g (
                          {inv.items[0]?.purity || "22K"})
                        </div>
                      </td>
                      <td className="py-3 text-right font-semibold text-[var(--text-primary)] num-tabular text-sm">
                        {formatINR(inv.grandTotal)}
                      </td>
                      <td className="py-3 text-center">
                        <GlassBadge variant="emerald" size="sm">
                          {inv.status}
                        </GlassBadge>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => onViewInvoice?.(inv)}
                          title="View / Print Tax Invoice"
                          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] transition-colors"
                        >
                          <Printer size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {invoices.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[var(--text-tertiary)]">
                        No invoices generated yet for this showroom. Click &quot;New Invoice&quot; to begin billing.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </GlassPanel>
        </div>

        {/* Operational Attention Radar (4 cols) */}
        <div className="lg:col-span-4 flex flex-col gap-3.5">
          {/* Pending Bridal Orders & Deliveries */}
          <GlassPanel className="p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
              <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles size={14} className="text-[#D99B26]" />
                Custom Orders &amp; Delivery Radar
              </span>
              <span className="text-[10px] text-[var(--accent-emerald)] font-semibold">
                {readyBookings.length} Ready
              </span>
            </div>

            <div className="space-y-2">
              {readyBookings.map((b) => (
                <div
                  key={b.id}
                  className="p-2.5 rounded-lg bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-border)] text-xs flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-[var(--accent-emerald)]">{b.title}</div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      {b.customerName} · {b.customerPhone}
                    </div>
                  </div>
                  <GlassBadge variant="emerald" size="sm">
                    Ready
                  </GlassBadge>
                </div>
              ))}

              {pendingBookings.slice(0, 3).map((b) => (
                <div
                  key={b.id}
                  className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)] text-xs flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">{b.title}</div>
                    <div className="text-[10px] text-[var(--text-tertiary)] flex items-center gap-1 mt-0.5">
                      <Clock size={10} /> Due {new Date(b.dueDate).toLocaleDateString("en-IN")}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-primary)] font-medium">
                    {b.targetWeightGrams}g
                  </span>
                </div>
              ))}

              {pendingBookings.length === 0 && readyBookings.length === 0 && (
                <div className="py-3 text-center text-xs text-[var(--text-tertiary)]">
                  All custom orders are up to date!
                </div>
              )}
            </div>
          </GlassPanel>

          {/* Pending Repairs Queue */}
          <GlassPanel className="p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
              <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Wrench size={14} className="text-[var(--text-secondary)]" />
                Repairs Queue &amp; Workshop
              </span>
              <span className="text-[10px] text-[var(--accent-emerald)] font-semibold">
                {readyRepairs.length} Ready
              </span>
            </div>

            <div className="space-y-2">
              {readyRepairs.map((r) => (
                <div
                  key={r.id}
                  className="p-2.5 rounded-lg bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-border)] text-xs flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-[var(--accent-emerald)]">
                      {r.ornamentDescription}
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)]">
                      {r.customerName} · ₹{r.finalCharges}
                    </div>
                  </div>
                  <GlassBadge variant="emerald" size="sm">
                    Ready
                  </GlassBadge>
                </div>
              ))}

              {pendingRepairs.slice(0, 3).map((r) => (
                <div
                  key={r.id}
                  className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)] text-xs flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      {r.ornamentDescription}
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)]">
                      {r.customerName} · {r.repairType.replace("_", " ")}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                    {r.intakeGrossWeight}g
                  </span>
                </div>
              ))}

              {pendingRepairs.length === 0 && readyRepairs.length === 0 && (
                <div className="py-3 text-center text-xs text-[var(--text-tertiary)]">
                  No active repair slips pending.
                </div>
              )}
            </div>
          </GlassPanel>

          {/* Low Stock Warnings */}
          {lowStockCategories.length > 0 && isOwnerOrManager && (
            <GlassPanel className="p-4 flex flex-col gap-1.5 border-[var(--accent-coral-border)] bg-[var(--accent-coral-soft)]">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-coral)]">
                <AlertTriangle size={14} />
                <span>Showroom Low Stock Alert</span>
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Categories needing replenishment:{" "}
                {lowStockCategories.map(([cat, count]) => (
                  <span key={cat} className="font-semibold text-[var(--text-primary)]">
                    {cat} ({count} pcs) ·{" "}
                  </span>
                ))}
              </div>
            </GlassPanel>
          )}
        </div>
      </div>
    </div>
  );
};
