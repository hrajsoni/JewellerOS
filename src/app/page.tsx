"use client";

import React, { useState } from "react";
import { AppShell } from "../components/layout/AppShell";
import { FinancialOverview } from "../components/dashboard/FinancialOverview";
import { TaxInvoiceModal } from "../components/invoicing/TaxInvoiceModal";
import { useShowroom } from "../context/ShowroomContext";
import { useRouter } from "next/navigation";
import { FinalizedInvoice } from "../modules/invoicing/types";
import { GlassButton } from "../components/glass/GlassButton";
import { Calculator, Receipt, Package, Users, Landmark, Hammer, BookOpen, Settings } from "lucide-react";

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
    { label: "POS Counter", href: "/pos", icon: Calculator, color: "text-[#DFC488]" },
    { label: "Invoices", href: "/invoices", icon: Receipt, color: "text-emerald-400" },
    { label: "Inventory", href: "/inventory", icon: Package, color: "text-amber-400" },
    { label: "Customers", href: "/customers", icon: Users, color: "text-blue-400" },
    { label: "Girvi Loans", href: "/girvi", icon: Landmark, color: "text-purple-400" },
    { label: "Karigar", href: "/karigar", icon: Hammer, color: "text-orange-400" },
    { label: "Accounts", href: "/accounts", icon: BookOpen, color: "text-cyan-400" },
    { label: "Settings", href: "/settings", icon: Settings, color: "text-neutral-400" },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Welcome & Multi-Counter Quick Access */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 rounded-2xl bg-gradient-to-r from-white/[0.04] to-white/[0.01] border border-white/[0.06]">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {activeTenant.businessName} · Executive Control Board
            </h1>
          </div>
          <p className="text-xs text-[var(--text-tertiary)] mt-1">
            Real-time Sarafa operations, multi-counter terminal state, verified GST tax ledger, and bullion vault overview.
          </p>
        </div>

        <div className="flex items-center gap-2">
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
        {quickLinks.map((link) => {
          const Icon = link.icon;
          return (
            <button
              key={link.href}
              onClick={() => router.push(link.href)}
              className="p-3 rounded-xl bg-[var(--surface-primary)] border border-white/[0.05] hover:border-[#C5A059]/40 hover:bg-white/[0.03] transition-all flex flex-col items-center justify-center gap-1.5 text-center group"
            >
              <Icon size={18} className={`${link.color} group-hover:scale-110 transition-transform`} />
              <span className="text-[11px] font-semibold text-[var(--text-secondary)] group-hover:text-white">
                {link.label}
              </span>
            </button>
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

export default function DashboardPage() {
  return (
    <AppShell>
      <DashboardContent />
    </AppShell>
  );
}
