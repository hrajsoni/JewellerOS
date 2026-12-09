"use client";

import React, { useState } from "react";
import { AppShell } from "../components/layout/AppShell";
import { FinancialOverview } from "../components/dashboard/FinancialOverview";
import { TaxInvoiceModal } from "../components/invoicing/TaxInvoiceModal";
import { useShowroom } from "../context/ShowroomContext";
import { useRouter } from "next/navigation";
import { FinalizedInvoice } from "../modules/invoicing/types";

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

  return (
    <div className="space-y-5">
      {/* Zajno Skymetrics Executive Intelligence Dashboard */}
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
