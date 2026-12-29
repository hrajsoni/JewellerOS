"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { AppShell } from "../components/layout/AppShell";
import { FinancialOverview } from "../components/dashboard/FinancialOverview";
import { OwnerExceptionsPanel } from "../components/dashboard/OwnerExceptionsPanel";
import { useShowroom } from "../context/ShowroomContext";

const TaxInvoiceModal = dynamic(
  () => import("../components/invoicing/TaxInvoiceModal").then((m) => m.TaxInvoiceModal),
  { ssr: false }
);
import { useAuth } from "../modules/auth/AuthContext";
import { useRouter } from "next/navigation";
import { FinalizedInvoice } from "../modules/invoicing/types";
import { GlassButton } from "../components/glass/GlassButton";
import { GlassPanel } from "../components/glass/GlassPanel";
import { ShowroomBrandMark } from "../components/glass/ShowroomBrandMark";
import { SkymetricsCard } from "../components/motion/MotionPrimitives";
import { formatINR, formatGrams } from "../lib/formatters";
import {
  Calculator,
  Receipt,
  Package,
  Users,
  Landmark,
  Hammer,
  BookOpen,
  Settings,
  RefreshCw,
  AlertTriangle,
  Database,
  Sparkles,
} from "lucide-react";

function DashboardContent() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const isOwnerOrManager = hasPermission("VIEW_OWNER_REPORTS");

  const {
    invoices,
    stockItems,
    customers,
    karigars,
    suppliers,
    girviLoans,
    repairs,
    bookings,
    memos,
    accounts,
    goldRate,
    silverRate,
    activeTenant,
    activeBranchId,
    showroomSettings,
    dashboardState,
    loadDashboardAggregates,
  } = useShowroom();

  const [selectedInvoice, setSelectedInvoice] = useState<FinalizedInvoice | null>(null);

  useEffect(() => {
    void loadDashboardAggregates();
  }, [activeTenant.id, activeBranchId, loadDashboardAggregates]);

  const dashboardData = dashboardState.data;
  const agg = dashboardData?.aggregates;
  const isInitialLoading = dashboardState.loading && !dashboardData;
  const isEmptyShowroom =
    Boolean(agg) &&
    agg!.sales.invoiceCount === 0 &&
    agg!.inventory.activeStockCount === 0;

  const baseQuickLinks = [
    {
      id: "pos",
      label: "POS Counter",
      href: "/pos",
      icon: Calculator,
      tint: "text-emerald-600 dark:text-emerald-400",
      badgeBg: "bg-emerald-500/12 border-emerald-500/25",
    },
    {
      id: "invoices",
      label: "Invoices",
      href: "/invoices",
      icon: Receipt,
      tint: "text-indigo-600 dark:text-indigo-400",
      badgeBg: "bg-indigo-500/12 border-indigo-500/25",
    },
    {
      id: "inventory",
      label: "Inventory",
      href: "/inventory",
      icon: Package,
      tint: "text-amber-600 dark:text-amber-400",
      badgeBg: "bg-amber-500/12 border-amber-500/25",
    },
    {
      id: "customers",
      label: "Customers",
      href: "/customers",
      icon: Users,
      tint: "text-sky-600 dark:text-sky-400",
      badgeBg: "bg-sky-500/12 border-sky-500/25",
    },
    {
      id: "girvi",
      label: "Girvi Loans",
      href: "/girvi",
      icon: Landmark,
      tint: "text-violet-600 dark:text-violet-400",
      badgeBg: "bg-violet-500/12 border-violet-500/25",
    },
    {
      id: "karigar",
      label: "Karigar",
      href: "/karigar",
      icon: Hammer,
      tint: "text-orange-600 dark:text-orange-400",
      badgeBg: "bg-orange-500/12 border-orange-500/25",
    },
    {
      id: "accounts",
      label: "Accounts",
      href: "/accounts",
      icon: BookOpen,
      tint: "text-teal-600 dark:text-teal-400",
      badgeBg: "bg-teal-500/12 border-teal-500/25",
    },
    {
      id: "settings",
      label: "Settings",
      href: "/settings",
      icon: Settings,
      tint: "text-slate-600 dark:text-slate-300",
      badgeBg: "bg-slate-500/12 border-slate-500/25",
    },
  ];
  const pinnedOrder = showroomSettings.experienceConfig?.pinnedQuickActions ?? [];
  const quickLinks = [...baseQuickLinks].sort((a, b) => {
    const ai = pinnedOrder.indexOf(a.id);
    const bi = pinnedOrder.indexOf(b.id);
    if (ai === -1 && bi === -1) return 0;
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });

  const effectiveInvoices = dashboardData?.recentInvoices?.length
    ? dashboardData.recentInvoices
    : invoices;
  const effectiveAccounts = dashboardData?.accounts?.length
    ? dashboardData.accounts
    : accounts;
  const effectiveBookings = dashboardData?.bookings?.length
    ? dashboardData.bookings
    : bookings;
  const effectiveRepairs = dashboardData?.repairs?.length
    ? dashboardData.repairs
    : repairs;

  return (
    <div className="space-y-5">
      {/* Executive Welcome & Multi-Counter Quick Access */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 sm:p-5 rounded-xl bg-gradient-to-r from-[var(--accent-gold-soft)] via-[var(--surface-primary)] to-[var(--surface-primary)] border border-[var(--accent-gold-border)] shadow-[var(--glass-panel-shadow)]">
        <ShowroomBrandMark
          name={activeTenant.businessName}
          cityBadge={activeTenant.city || "Showroom"}
          logoConfig={showroomSettings.brandLogoConfig}
          subtitle="Live Sarafa Control Board · Multi-counter terminal, verified GST ledger, and bullion vault."
          variant="hero"
          className="min-w-0"
        />

        <div className="flex items-center gap-2 shrink-0">
          <GlassButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} className={dashboardState.loading ? "animate-spin" : ""} />}
            onClick={() => void loadDashboardAggregates({ force: true, isRetry: true })}
            disabled={dashboardState.loading}
          >
            Sync Ledger
          </GlassButton>
          <Link href="/calculator" prefetch={true}>
            <GlassButton
              variant="primary"
              size="sm"
              icon={<Calculator size={14} />}
            >
              Launch POS Counter
            </GlassButton>
          </Link>
        </div>
      </div>

      {/* Quick Launchpad Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {quickLinks.map((link, idx) => {
          const Icon = link.icon;
          return (
            <Link key={link.href} href={link.href} prefetch={true} className="block">
              <SkymetricsCard
                index={idx}
                className="p-3 flex flex-col items-center justify-center gap-2 text-center group cursor-pointer h-full"
              >
                <div
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-transform group-hover:scale-110 ${link.badgeBg}`}
                >
                  <Icon size={17} className={link.tint} />
                </div>
                <span className="text-[11px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-gold-text)] transition-colors">
                  {link.label}
                </span>
              </SkymetricsCard>
            </Link>
          );
        })}
      </div>

      {/* Error & Retry State */}
      {dashboardState.error && (
        <GlassPanel className="p-4 border-[var(--accent-coral-border)] bg-[var(--accent-coral-soft)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={16} className="text-[var(--accent-coral)] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[var(--accent-coral)]">
                Unable to load live server aggregates
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {dashboardState.error}
              </p>
            </div>
          </div>
          <GlassButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} />}
            onClick={() => void loadDashboardAggregates({ force: true, isRetry: true })}
          >
            Retry Dashboard
          </GlassButton>
        </GlassPanel>
      )}

      {/* Initial Loading Skeleton */}
      {isInitialLoading && (
        <GlassPanel className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <div className="w-4 h-4 rounded-full border-2 border-[var(--accent-gold)] border-t-transparent animate-spin" />
              <span>
                {dashboardState.slow
                  ? "Slow network detected — still computing authoritative showroom aggregates..."
                  : "Computing authoritative showroom aggregates..."}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-20 rounded-xl bg-[var(--surface-secondary)] animate-pulse border border-[var(--border-subtle)]"
              />
            ))}
          </div>
        </GlassPanel>
      )}

      {/* Authoritative Server Aggregates Summary Strip (untruncated across all DB rows) */}
      {agg && (
        <GlassPanel className="p-3.5 sm:p-4 border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Database size={14} className="text-[var(--accent-gold-text)]" />
              <span className="text-xs font-bold text-[var(--text-primary)]">
                Authoritative Server Ledger Aggregates
              </span>
              {activeBranchId && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] font-mono">
                  Branch Scoped
                </span>
              )}
            </div>
            {dashboardData?.meta && (
              <span className="text-[10px] font-mono text-[var(--text-tertiary)]">
                {dashboardData.meta.queryCount} queries ·{" "}
                {(dashboardData.meta.payloadBytes / 1024).toFixed(1)} KB
              </span>
            )}
          </div>

          {isOwnerOrManager ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">All-Time Sales</div>
                <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 num-tabular mt-0.5">
                  {formatINR(Math.round(agg.sales.totalSalesVolume ?? 0))}
                </div>
                <div className="text-[10px] text-[var(--text-secondary)]">
                  {agg.sales.invoiceCount} total bills
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">Vault &amp; Showcase Stock</div>
                <div className="text-sm font-bold text-[var(--text-primary)] num-tabular mt-0.5">
                  {formatINR(Math.round(agg.inventory.totalEstimatedStockValuation ?? 0))}
                </div>
                <div className="text-[10px] text-[var(--text-secondary)]">
                  {agg.inventory.activeStockCount} pcs · {formatGrams(agg.inventory.totalGoldFineGrams)} fine
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">Treasury &amp; Receivables</div>
                <div className="text-sm font-bold text-teal-600 dark:text-teal-400 num-tabular mt-0.5">
                  {formatINR(Math.round(agg.workingCapital.liquidCashBank ?? 0))}
                </div>
                <div className="text-[10px] text-[var(--text-secondary)]">
                  Udhar: {formatINR(Math.round(agg.workingCapital.customerReceivables ?? 0))}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">Girvi &amp; Dues</div>
                <div className="text-sm font-bold text-[var(--accent-gold-text)] num-tabular mt-0.5">
                  {formatINR(Math.round(agg.workingCapital.girviCapitalDeployed ?? 0))}
                </div>
                <div className="text-[10px] text-[var(--text-secondary)]">
                  {agg.workingCapital.activeGirviCount ?? 0} active · Dues {formatINR(Math.round(agg.workingCapital.supplierPayables ?? 0))}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">Bills Settled</div>
                <div className="text-sm font-bold text-[var(--text-primary)] num-tabular mt-0.5">
                  {agg.sales.invoiceCount} Invoices
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">Gold Dispatched</div>
                <div className="text-sm font-bold text-[var(--text-primary)] num-tabular mt-0.5">
                  {formatGrams(agg.sales.goldDispatchedGrams)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">Active Counter Stock</div>
                <div className="text-sm font-bold text-[var(--text-primary)] num-tabular mt-0.5">
                  {agg.inventory.activeStockCount} pcs
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)]">
                <div className="text-[10px] text-[var(--text-tertiary)]">Ready for Pickup</div>
                <div className="text-sm font-bold text-[var(--text-primary)] num-tabular mt-0.5">
                  {agg.operations.readyBookingsCount + agg.operations.readyRepairsCount} Orders
                </div>
              </div>
            </div>
          )}
        </GlassPanel>
      )}

      {/* Empty Showroom State */}
      {isEmptyShowroom && (
        <GlassPanel className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)]/40">
          <div className="flex items-start gap-2.5">
            <Sparkles size={16} className="text-[var(--accent-gold-text)] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Showroom Ledger Ready
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                No ornaments or counter invoices recorded yet. Add your first stock tag or create a POS bill to begin.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <GlassButton variant="secondary" size="sm" onClick={() => router.push("/inventory")}>
              Add Stock
            </GlassButton>
            <GlassButton variant="primary" size="sm" onClick={() => router.push("/pos")}>
              Create First Bill
            </GlassButton>
          </div>
        </GlassPanel>
      )}

      {/* Owner Exception Dashboard (Phase 6C) */}
      {isOwnerOrManager && !isInitialLoading && <OwnerExceptionsPanel />}

      {/* Core Financial Overview Dashboard */}
      {!isInitialLoading && (
        <FinancialOverview
          onSelectCalculator={() => router.push("/pos")}
          onOpenInvoice={() => router.push("/pos")}
          onNavigateTab={(href) => router.push(href)}
          invoices={effectiveInvoices}
          stockItems={stockItems}
          customers={customers}
          karigars={karigars}
          suppliers={suppliers}
          girviLoans={girviLoans}
          repairs={effectiveRepairs}
          bookings={effectiveBookings}
          memos={memos}
          accounts={effectiveAccounts}
          gold24kRate={goldRate}
          silverRate={silverRate}
          onViewInvoice={(inv) => setSelectedInvoice(inv)}
          shopName={activeTenant.businessName}
        />
      )}

      {/* Selected Invoice Modal */}
      {selectedInvoice && (
        <TaxInvoiceModal
          isOpen={!!selectedInvoice}
          onClose={() => setSelectedInvoice(null)}
          invoice={selectedInvoice}
          shopDetails={{
            name: activeTenant.businessName,
            address: activeTenant.address,
            phone: activeTenant.phone,
            gstin: activeTenant.gstin,
          }}
        />
      )}
    </div>
  );
}

export default function HomePage() {
  return (
    <AppShell>
      <DashboardContent />
    </AppShell>
  );
}
