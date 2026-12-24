"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { GirviManager } from "../../components/girvi/GirviManager";
import { useShowroom } from "../../context/ShowroomContext";
import { NewGirviInput } from "../../modules/girvi/types";
import { createGirviLoan } from "../../modules/girvi/store";
import { neonApi } from "../../lib/neonApi";

function GirviContent() {
  const { girviLoans, activeTenant, refreshData } = useShowroom();

  const handleAddLoan = async (input: NewGirviInput) => {
    const res = await neonApi.createGirviLoan(activeTenant.id, input);
    if (!res) {
      createGirviLoan(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleReleaseLoan = async (
    loanId: string,
    opts?: {
      action?: "release" | "partial_payment";
      principalPaid?: number;
      interestPaid?: number;
      paymentMode?: "Cash" | "UPI" | "Bank";
      notes?: string;
      waiveInterest?: boolean;
      waiverReason?: string;
    }
  ) => {
    const target = girviLoans.find((l) => l.id === loanId);
    const res = await neonApi.girviPaymentStrict(activeTenant.id, {
      loanId,
      loanNumber: target?.loanNumber,
      action: opts?.action || "release",
      principalPaid: opts?.principalPaid ?? 0,
      interestPaid: opts?.interestPaid ?? 0,
      paymentMode: opts?.paymentMode || "Cash",
      notes: opts?.notes,
    });
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  return (
    <div className="space-y-6">
      <GirviManager
        loans={girviLoans}
        onAddLoan={handleAddLoan}
        onReleaseLoan={handleReleaseLoan}
        onRefresh={refreshData}
        businessId={activeTenant.id}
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
