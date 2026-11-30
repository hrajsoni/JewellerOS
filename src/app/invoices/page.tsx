"use client";

import React, { useState } from "react";
import { AppShell } from "../../components/layout/AppShell";
import { InvoicesRegistry } from "../../components/invoicing/InvoicesRegistry";
import { TaxInvoiceModal } from "../../components/invoicing/TaxInvoiceModal";
import { useShowroom } from "../../context/ShowroomContext";
import { useRouter } from "next/navigation";
import { FinalizedInvoice } from "../../modules/invoicing/types";

function InvoicesContent() {
  const router = useRouter();
  const { invoices, activeTenant } = useShowroom();
  const [selectedInvoice, setSelectedInvoice] = useState<FinalizedInvoice | null>(null);

  return (
    <div className="space-y-6">
      <InvoicesRegistry
        invoices={invoices}
        onSelectInvoice={(inv) => setSelectedInvoice(inv)}
        onCreateNewBill={() => router.push("/pos")}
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

export default function InvoicesPage() {
  return (
    <AppShell>
      <InvoicesContent />
    </AppShell>
  );
}
