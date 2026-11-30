"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { AccountsManager } from "../../components/accounts/AccountsManager";
import { useShowroom } from "../../context/ShowroomContext";
import { useAuth } from "../../modules/auth/AuthContext";
import { RecordExpenseInput, RecordCashClosingInput } from "../../modules/accounts/types";
import { recordExpense, recordDailyCashClosing } from "../../modules/accounts/store";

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

  const handleRecordExpense = (input: RecordExpenseInput) => {
    recordExpense(input, activeTenant.id);
    void refreshData();
  };

  const handleRecordClosing = (input: RecordCashClosingInput) => {
    recordDailyCashClosing(input, activeTenant.id);
    void refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Accounts & Daily Cash Closing (रोकड़ मिलान)</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Indian Chart of Accounts, voucher postings, currency denomination breakdown, and daily cash drawer reconciliation.
        </p>
      </div>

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
