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
    { label: "POS Counter", href: "/pos", icon: Calculator, tint: "text-[var(--accent-emerald)]" },
    { label: "Invoices", href: "/invoices", icon: Receipt, tint: "text-[var(--text-primary)]" },
    { label: "Inventory", href: "/inventory", icon: Package, tint: "text-[#D99B26]" },
    { label: "Customers", href: "/customers", icon: Users, tint: "text-[#4F8FF7]" },
    { label: "Girvi Loans", href: "/girvi", icon: Landmark, tint: "text-[#9B6CF6]" },
    { label: "Karigar", href: "/karigar", icon: Hammer, tint: "text-[#E07A38]" },
    { label: "Accounts", href: "/accounts", icon: BookOpen, tint: "text-[#45B69C]" },
    { label: "Settings", href: "/settings", icon: Settings, tint: "text-[var(--text-secondary)]" },
  ];

  return (
    <div className="space-y-5">
      {/* Executive Welcome & Multi-Counter Quick Access */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 sm:p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-brand)] animate-pulse" />
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {activeTenant.businessName} · Executive Control Board
            </h1>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Real-time Sarafa operations, multi-counter terminal state, verified GST tax ledger, and bullion vault overview.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlassButton
            variant="primary"
            size="sm"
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
              className="p-3 flex flex-col items-center justify-center gap-1.5 text-center group"
            >
              <Icon size={17} className={`${link.tint} group-hover:scale-110 transition-transform`} />
              <span className="text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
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
