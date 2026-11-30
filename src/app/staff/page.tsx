"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { StaffManager } from "../../components/staff/StaffManager";
import { useShowroom } from "../../context/ShowroomContext";
import { AddStaffInput, IssueAdvanceInput, PaySalaryInput } from "../../modules/staff/types";
import { addStaffMember, issueStaffAdvance, payStaffSalary } from "../../modules/staff/store";

function StaffContent() {
  const { staff, staffPayments, activeTenant, refreshData } = useShowroom();

  const handleAddStaff = (input: AddStaffInput) => {
    addStaffMember(input, activeTenant.id);
    void refreshData();
  };

  const handleIssueAdvance = (input: IssueAdvanceInput) => {
    issueStaffAdvance(input, activeTenant.id);
    void refreshData();
  };

  const handlePaySalary = (input: PaySalaryInput) => {
    payStaffSalary(input, activeTenant.id);
    void refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Staff Directory & Payroll</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Employee onboarding, individual PIN assignments, salary advances, monthly payouts, and role-based permissions.
        </p>
      </div>

      <StaffManager
        staffList={staff}
        paymentRecords={staffPayments}
        onAddStaff={handleAddStaff}
        onIssueAdvance={handleIssueAdvance}
        onPaySalary={handlePaySalary}
        shopName={activeTenant.businessName}
      />
    </div>
  );
}

export default function StaffPage() {
  return (
    <AppShell>
      <StaffContent />
    </AppShell>
  );
}
