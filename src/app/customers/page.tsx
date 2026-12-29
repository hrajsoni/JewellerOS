"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { AppShell } from "../../components/layout/AppShell";
import { CustomerLedger } from "../../components/customers/CustomerLedger";
import { CustomerCrmPanel } from "../../components/customers/CustomerCrmPanel";
import { useShowroom } from "../../context/ShowroomContext";

const TaxInvoiceModal = dynamic(
  () => import("../../components/invoicing/TaxInvoiceModal").then((m) => m.TaxInvoiceModal),
  { ssr: false }
);
import { useRouter } from "next/navigation";
import { Customer, NewCustomerInput } from "../../modules/customers/types";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { addCustomer, recordCustomerBalanceEntry } from "../../modules/customers/store";
import { neonApi } from "../../lib/neonApi";

function CustomersContent() {
  const router = useRouter();
  const { customers, invoices, activeTenant, refreshData } = useShowroom();
  const [selectedInvoice, setSelectedInvoice] = useState<FinalizedInvoice | null>(null);

  const handleAddCustomer = async (input: NewCustomerInput) => {
    try {
      await neonApi.addCustomer(activeTenant.id, input);
    } catch {
      addCustomer(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleStartBillForCustomer = (customer: Customer) => {
    router.push(`/pos?customerId=${encodeURIComponent(customer.id)}`);
  };

  const handleSettleBalance = async (
    customerId: string,
    amount: number,
    entryType: "collect_udhar" | "record_advance" | "add_udhar",
    method: "Cash" | "UPI" | "Card" | "Bank Transfer",
    notes?: string
  ) => {
    const targetCustomer = customers.find((c) => c.id === customerId);
    try {
      await neonApi.settleCustomerBalance(activeTenant.id, {
        customerId,
        customerPhone: targetCustomer?.phone,
        customerName: targetCustomer?.name,
        paymentAmount: amount,
        entryType,
        method,
      });
    } catch {
      recordCustomerBalanceEntry(
        customerId,
        amount,
        entryType,
        method,
        notes,
        activeTenant.id
      );
    }
    await refreshData();
  };

  return (
    <div className="space-y-6">
      <CustomerLedger
        customers={customers}
        invoices={invoices}
        onAddCustomer={handleAddCustomer}
        onStartBillForCustomer={handleStartBillForCustomer}
        onViewInvoice={(inv) => setSelectedInvoice(inv)}
        shopName={activeTenant.businessName}
        onSettleBalance={handleSettleBalance}
      />

      <CustomerCrmPanel customers={customers} />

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

export default function CustomersPage() {
  return (
    <AppShell>
      <CustomersContent />
    </AppShell>
  );
}
