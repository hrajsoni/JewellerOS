"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { GirviManager } from "../../components/girvi/GirviManager";
import { useShowroom } from "../../context/ShowroomContext";
import { NewGirviInput } from "../../modules/girvi/types";
import { createGirviLoan, releaseGirviLoan } from "../../modules/girvi/store";

function GirviContent() {
  const { girviLoans, activeTenant, refreshData } = useShowroom();

  const handleAddLoan = (input: NewGirviInput) => {
    createGirviLoan(input, activeTenant.id);
    void refreshData();
  };

  const handleReleaseLoan = (loanId: string) => {
    releaseGirviLoan(loanId, activeTenant.id);
    void refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Girvi & Gold Loans (Pawn Brokering)</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Indian Sarafa monthly interest calculation, sealed vault packet numbering, and statutory Form 7 pledge tickets.
        </p>
      </div>

      <GirviManager
        loans={girviLoans}
        onAddLoan={handleAddLoan}
        onReleaseLoan={handleReleaseLoan}
        shopName={activeTenant.businessName}
      />
    </div>
  );
}

export default function GirviPage() {
  return (
    <AppShell>
      <GirviContent />
    </AppShell>
  );
}
