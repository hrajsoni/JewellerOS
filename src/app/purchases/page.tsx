"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { PurchaseManager } from "../../components/suppliers/PurchaseManager";
import { useShowroom } from "../../context/ShowroomContext";
import { useAuth } from "../../modules/auth/AuthContext";
import {
  NewSupplierInput,
  PurchaseInvoice,
  SupplierPaymentRecord,
  SupplierStatementSummary,
} from "../../modules/suppliers/types";
import {
  recordPurchaseInvoice,
  recordSupplierPayment,
  addSupplier,
} from "../../modules/suppliers/store";
import { buildSupplierStatement } from "../../modules/suppliers/statement";
import { neonApi } from "../../lib/neonApi";

function PurchasesContent() {
  const { user } = useAuth();
  const {
    suppliers,
    purchases,
    supplierPayments,
    goldRate,
    activeTenant,
    dbSyncStatus,
    refreshData,
  } = useShowroom();

  const handleRecordPurchase = async (invoice: Omit<PurchaseInvoice, "id" | "createdAt">) => {
    if (dbSyncStatus === "offline") {
      recordPurchaseInvoice(invoice, user, activeTenant.id);
      await refreshData();
      return;
    }

    const res = await fetch("/api/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId: activeTenant.id, ...invoice }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Failed to record purchase invoice (${res.status})`);
    }
    await refreshData();
  };

  const handleAddSupplier = async (input: NewSupplierInput) => {
    if (dbSyncStatus === "offline") {
      addSupplier(input, activeTenant.id);
      await refreshData();
      return;
    }
    const res = await fetch("/api/suppliers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId: activeTenant.id,
        action: "add_supplier",
        payload: input,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Failed to add supplier (${res.status})`);
    }
    await refreshData();
  };

  const handlePaySupplier = async (payment: Omit<SupplierPaymentRecord, "id" | "date">) => {
    if (dbSyncStatus === "offline") {
      recordSupplierPayment(payment, activeTenant.id);
      await refreshData();
      return;
    }
    const res = await neonApi.recordSupplierPaymentStrict(activeTenant.id, payment);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  const handlePurchaseReturn = async (payload: {
    purchaseId: string;
    returnAmount: number;
    gstReversed?: number;
    refundMode?: "PAYABLE_CREDIT" | "Cash" | "Bank Transfer" | "UPI";
    reason?: string;
    idempotencyKey?: string;
  }) => {
    const res = await fetch("/api/purchases", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId: activeTenant.id,
        action: "purchase_return",
        ...payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Failed to process purchase return (${res.status})`);
    }
    await refreshData();
  };

  const handleReversePayment = async (payload: {
    paymentId: string;
    reason: string;
    idempotencyKey?: string;
  }) => {
    const res = await fetch("/api/suppliers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId: activeTenant.id,
        action: "reverse_payment",
        payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Failed to reverse supplier payment (${res.status})`);
    }
    await refreshData();
  };

  const handleLoadStatement = async (supplierId: string): Promise<SupplierStatementSummary | null> => {
    const sup = suppliers.find((s) => s.id === supplierId);
    if (dbSyncStatus !== "offline") {
      try {
        const res = await fetch(
          `/api/suppliers?statement=1&supplierId=${encodeURIComponent(supplierId)}`
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.statement) return json.statement as SupplierStatementSummary;
        }
      } catch {
        // Fallback to local computation
      }
    }
    if (!sup) return null;
    return buildSupplierStatement(sup, purchases, supplierPayments);
  };

  return (
    <div className="space-y-6">
      <PurchaseManager
        gold24kRate={goldRate}
        suppliers={suppliers}
        purchases={purchases}
        payments={supplierPayments}
        onRecordPurchase={handleRecordPurchase}
        onAddSupplier={handleAddSupplier}
        onPaySupplier={handlePaySupplier}
        onPurchaseReturn={handlePurchaseReturn}
        onReversePayment={handleReversePayment}
        onLoadSupplierStatement={handleLoadStatement}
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
