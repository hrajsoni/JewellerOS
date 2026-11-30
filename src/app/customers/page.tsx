"use client";

import React, { useState } from "react";
import { AppShell } from "../../components/layout/AppShell";
import { CustomerLedger } from "../../components/customers/CustomerLedger";
import { TaxInvoiceModal } from "../../components/invoicing/TaxInvoiceModal";
import { useShowroom } from "../../context/ShowroomContext";
import { useRouter } from "next/navigation";
import { Customer, NewCustomerInput } from "../../modules/customers/types";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { addCustomer, recordCustomerBalanceEntry } from "../../modules/customers/store";

function CustomersContent() {
  const router = useRouter();
  const { customers, invoices, activeTenant, refreshData } = useShowroom();
  const [selectedInvoice, setSelectedInvoice] = useState<FinalizedInvoice | null>(null);

  const handleAddCustomer = (input: NewCustomerInput) => {
    addCustomer(input, activeTenant.id);
    void refreshData();
  };

  const handleStartBillForCustomer = (customer: Customer) => {
    router.push(`/pos?customerId=${encodeURIComponent(customer.id)}`);
  };

  const handleSettleBalance = (
    customerId: string,
    amount: number,
    entryType: "collect_udhar" | "record_advance" | "add_udhar",
    method: "Cash" | "UPI" | "Card" | "Bank Transfer",
    notes?: string
  ) => {
    recordCustomerBalanceEntry(
      customerId,
      amount,
      entryType,
      method,
      notes,
      activeTenant.id
    );
    void refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Customer Ledger & Udhar Khata</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          KYC verification, purchase history, outstanding ledger credit balances, and WhatsApp statements.
        </p>
      </div>

      <CustomerLedger
        customers={customers}
        invoices={invoices}
        onAddCustomer={handleAddCustomer}
        onStartBillForCustomer={handleStartBillForCustomer}
        onViewInvoice={(inv) => setSelectedInvoice(inv)}
        shopName={activeTenant.businessName}
        onSettleBalance={handleSettleBalance}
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

export default function CustomersPage() {
  return (
    <AppShell>
      <CustomersContent />
    </AppShell>
  );
}
