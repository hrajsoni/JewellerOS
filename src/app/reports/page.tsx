"use client";

import React, { useState } from "react";
import { AppShell } from "../../components/layout/AppShell";
import { ReportsOverview } from "../../components/reports/ReportsOverview";
import { TaxInvoiceModal } from "../../components/invoicing/TaxInvoiceModal";
import { useShowroom } from "../../context/ShowroomContext";
import { FinalizedInvoice } from "../../modules/invoicing/types";

function ReportsContent() {
  const {
    invoices,
    stockItems,
    expenses,
    purchases,
    karigars,
    karigarTxns,
    goldRate,
    silverRate,
    activeTenant,
  } = useShowroom();

  const [selectedInvoice, setSelectedInvoice] = useState<FinalizedInvoice | null>(null);

  return (
    <div className="space-y-6">
      <ReportsOverview
        invoices={invoices}
        stockItems={stockItems}
        expenses={expenses}
        purchases={purchases}
        karigars={karigars}
        karigarTxns={karigarTxns}
        currentGoldRate={goldRate}
        currentSilverRate={silverRate}
        onViewInvoice={(inv) => setSelectedInvoice(inv)}
        shopName={activeTenant.businessName}
        gstin={activeTenant.gstin}
      />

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

export default function ReportsPage() {
  return (
    <AppShell>
      <ReportsContent />
    </AppShell>
  );
}
