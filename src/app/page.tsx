"use client";

import React, { useState } from "react";
import { AppShell } from "../components/layout/AppShell";
import { FinancialOverview } from "../components/dashboard/FinancialOverview";
import { TaxInvoiceModal } from "../components/invoicing/TaxInvoiceModal";
import { useShowroom } from "../context/ShowroomContext";
import { useRouter } from "next/navigation";
import { FinalizedInvoice } from "../modules/invoicing/types";
import { GlassButton } from "../components/glass/GlassButton";
import { SkymetricsCard } from "../components/motion/MotionPrimitives";
import {
  Calculator,
  Receipt,
  Package,
  Users,
  Landmark,
  Hammer,
  BookOpen,
  Settings,
  Store,
  Sparkles,
} from "lucide-react";

function DashboardContent() {
  const router = useRouter();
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
  } = useShowroom();

  const [selectedInvoice, setSelectedInvoice] = useState<FinalizedInvoice | null>(null);

  const quickLinks = [
    {
      label: "POS Counter",
      href: "/pos",
      icon: Calculator,
      tint: "text-emerald-600 dark:text-emerald-400",
      badgeBg: "bg-emerald-500/12 border-emerald-500/25",
    },
    {
      label: "Invoices",
      href: "/invoices",
      icon: Receipt,
      tint: "text-indigo-600 dark:text-indigo-400",
      badgeBg: "bg-indigo-500/12 border-indigo-500/25",
    },
    {
      label: "Inventory",
      href: "/inventory",
      icon: Package,
      tint: "text-amber-600 dark:text-amber-400",
      badgeBg: "bg-amber-500/12 border-amber-500/25",
    },
    {
      label: "Customers",
      href: "/customers",
      icon: Users,
      tint: "text-sky-600 dark:text-sky-400",
      badgeBg: "bg-sky-500/12 border-sky-500/25",
    },
    {
      label: "Girvi Loans",
      href: "/girvi",
      icon: Landmark,
      tint: "text-violet-600 dark:text-violet-400",
      badgeBg: "bg-violet-500/12 border-violet-500/25",
    },
    {
      label: "Karigar",
      href: "/karigar",
      icon: Hammer,
      tint: "text-orange-600 dark:text-orange-400",
      badgeBg: "bg-orange-500/12 border-orange-500/25",
    },
    {
      label: "Accounts",
      href: "/accounts",
      icon: BookOpen,
      tint: "text-teal-600 dark:text-teal-400",
      badgeBg: "bg-teal-500/12 border-teal-500/25",
    },
    {
      label: "Settings",
      href: "/settings",
      icon: Settings,
      tint: "text-slate-600 dark:text-slate-300",
      badgeBg: "bg-slate-500/12 border-slate-500/25",
    },
  ];

  return (
    <div className="space-y-5">
      {/* Executive Welcome & Multi-Counter Quick Access */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 sm:p-5 rounded-xl bg-gradient-to-r from-[var(--accent-gold-soft)] via-[var(--surface-primary)] to-[var(--surface-primary)] border border-[var(--accent-gold-border)] shadow-[var(--glass-panel-shadow)]">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[var(--accent-gold)]/15 border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] flex items-center justify-center shrink-0 shadow-sm">
            <Store size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] truncate">
                {activeTenant.businessName}
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--accent-gold)]/15 border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)]">
                <Sparkles size={11} />
                {activeTenant.city || "Showroom"} · Vault
              </span>
            </div>
            <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
              <span className="font-semibold text-[var(--accent-emerald)]">Live Sarafa Control Board</span>
              {" · "}
              Multi-counter terminal, verified GST ledger, and bullion vault overview.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlassButton
            variant="primary"
            size="sm"
            icon={<Calculator size={14} />}
            onClick={() => router.push("/pos")}
          >
            Launch POS Counter
          </GlassButton>
        </div>
      </div>

      {/* Quick Launchpad Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {quickLinks.map((link, idx) => {
          const Icon = link.icon;
          return (
            <SkymetricsCard
              key={link.href}
              index={idx}
              onClick={() => router.push(link.href)}
              className="p-3 flex flex-col items-center justify-center gap-2 text-center group"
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
          );
        })}
      </div>

      {/* Core Financial Overview Dashboard */}
      <FinancialOverview
        onSelectCalculator={() => router.push("/pos")}
        onOpenInvoice={() => router.push("/pos")}
        onNavigateTab={(href) => router.push(href)}
        invoices={invoices}
        stockItems={stockItems}
        customers={customers}
        karigars={karigars}
        suppliers={suppliers}
        girviLoans={girviLoans}
        repairs={repairs}
        bookings={bookings}
        memos={memos}
        accounts={accounts}
        gold24kRate={goldRate}
        silverRate={silverRate}
        onViewInvoice={(inv) => setSelectedInvoice(inv)}
        shopName={activeTenant.businessName}
      />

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
