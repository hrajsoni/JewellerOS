"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { PurchaseManager } from "../../components/suppliers/PurchaseManager";
import { useShowroom } from "../../context/ShowroomContext";
import { useAuth } from "../../modules/auth/AuthContext";
import { NewSupplierInput, PurchaseInvoice, SupplierPaymentRecord } from "../../modules/suppliers/types";
import { recordPurchaseInvoice, recordSupplierPayment, addSupplier } from "../../modules/suppliers/store";

function PurchasesContent() {
  const { user } = useAuth();
  const { suppliers, purchases, supplierPayments, goldRate, activeTenant, refreshData } = useShowroom();

  const handleRecordPurchase = (invoice: Omit<PurchaseInvoice, "id" | "createdAt">) => {
    recordPurchaseInvoice(invoice, user, activeTenant.id);
    void refreshData();
  };

  const handleAddSupplier = (input: NewSupplierInput) => {
    addSupplier(input, activeTenant.id);
    void refreshData();
  };

  const handlePaySupplier = (payment: Omit<SupplierPaymentRecord, "id" | "date">) => {
    recordSupplierPayment(payment, activeTenant.id);
    void refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Suppliers & Purchase Inwarding</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Wholesale bullion bills, purchase orders, vendor ledger balances, and payment vouchers.
        </p>
      </div>

      <PurchaseManager
        gold24kRate={goldRate}
        suppliers={suppliers}
        purchases={purchases}
        payments={supplierPayments}
        onRecordPurchase={handleRecordPurchase}
        onAddSupplier={handleAddSupplier}
        onPaySupplier={handlePaySupplier}
      />
    </div>
  );
}

export default function PurchasesPage() {
  return (
    <AppShell>
      <PurchasesContent />
    </AppShell>
  );
}
