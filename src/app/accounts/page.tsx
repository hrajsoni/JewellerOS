"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { AccountsManager } from "../../components/accounts/AccountsManager";
import { useShowroom } from "../../context/ShowroomContext";
import { useAuth } from "../../modules/auth/AuthContext";
import { RecordExpenseInput, RecordCashClosingInput } from "../../modules/accounts/types";
import { recordExpense } from "../../modules/accounts/store";
import { neonApi } from "../../lib/neonApi";

function AccountsContent() {
  const { user } = useAuth();
  const {
    accounts,
    expenses,
    dailyClosings,
    invoices,
    supplierPayments,
    girviLoans,
    karigarTxns,
    staffPayments,
    activeTenant,
    refreshData,
  } = useShowroom();

  const handleRecordExpense = async (input: RecordExpenseInput) => {
    const res = await neonApi.recordExpense(activeTenant.id, input);
    if (!res) {
      recordExpense(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleRecordClosing = async (input: RecordCashClosingInput) => {
    const res = await neonApi.recordClosingStrict(activeTenant.id, input);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  const handlePreviewClosing = async (shiftLabel: string) => {
    const res = await neonApi.previewClosing(activeTenant.id, shiftLabel);
    if (!res.ok) throw new Error(res.error);
    return res.data.preview;
  };

  const handleReverseClosing = async (closingId: string, reason: string) => {
    const res = await neonApi.reverseClosingStrict(activeTenant.id, closingId, reason);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  const handleFetchBranchReconciliation = async () => {
    const res = await neonApi.reconcileBranch(activeTenant.id);
    if (!res.ok) throw new Error(res.error);
    return res.data.reconciliation;
  };

  return (
    <div className="space-y-6">
      <AccountsManager
        accounts={accounts}
        expenses={expenses}
        dailyClosings={dailyClosings}
        invoices={invoices}
        supplierPayments={supplierPayments}
        girviLoans={girviLoans}
        karigarTxns={karigarTxns}
        staffPayments={staffPayments}
        onRecordExpense={handleRecordExpense}
        onRecordClosing={handleRecordClosing}
        onPreviewClosing={handlePreviewClosing}
        onReverseClosing={handleReverseClosing}
        onFetchBranchReconciliation={handleFetchBranchReconciliation}
        shopName={activeTenant.businessName}
        tenantId={activeTenant.id}
        currentUser={user.fullName}
      />
    </div>
  );
}

export default function AccountsPage() {
  return (
    <AppShell>
      <AccountsContent />
    </AppShell>
  );
}
