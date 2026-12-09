"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { PurchaseManager } from "../../components/suppliers/PurchaseManager";
import { useShowroom } from "../../context/ShowroomContext";
import { useAuth } from "../../modules/auth/AuthContext";
import { NewSupplierInput, PurchaseInvoice, SupplierPaymentRecord } from "../../modules/suppliers/types";
import { recordPurchaseInvoice, recordSupplierPayment, addSupplier } from "../../modules/suppliers/store";
import { neonApi } from "../../lib/neonApi";

function PurchasesContent() {
  const { user } = useAuth();
  const { suppliers, purchases, supplierPayments, goldRate, activeTenant, refreshData } = useShowroom();

  const handleRecordPurchase = async (invoice: Omit<PurchaseInvoice, "id" | "createdAt">) => {
    const res = await neonApi.recordPurchase(activeTenant.id, invoice);
    if (!res) {
      recordPurchaseInvoice(invoice, user, activeTenant.id);
    }
    await refreshData();
  };

  const handleAddSupplier = async (input: NewSupplierInput) => {
    const res = await neonApi.addSupplier(activeTenant.id, input);
    if (!res) {
      addSupplier(input, activeTenant.id);
    }
    await refreshData();
  };

  const handlePaySupplier = async (payment: Omit<SupplierPaymentRecord, "id" | "date">) => {
    const res = await neonApi.recordSupplierPayment(activeTenant.id, payment);
    if (!res) {
      recordSupplierPayment(payment, activeTenant.id);
    }
    await refreshData();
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
