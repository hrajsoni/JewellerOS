"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { StaffManager } from "../../components/staff/StaffManager";
import { useShowroom } from "../../context/ShowroomContext";
import { AddStaffInput, IssueAdvanceInput, PaySalaryInput } from "../../modules/staff/types";
import { addStaffMember, issueStaffAdvance, payStaffSalary } from "../../modules/staff/store";
import { neonApi } from "../../lib/neonApi";

function StaffContent() {
  const { staff, staffPayments, activeTenant, refreshData } = useShowroom();

  const handleAddStaff = async (input: AddStaffInput) => {
    try {
      await neonApi.staffAction(activeTenant.id, "add_staff", input);
    } catch {
      addStaffMember(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleIssueAdvance = async (input: IssueAdvanceInput) => {
    try {
      await neonApi.staffAction(activeTenant.id, "issue_advance", input);
    } catch {
      issueStaffAdvance(input, activeTenant.id);
    }
    await refreshData();
  };

  const handlePaySalary = async (input: PaySalaryInput) => {
    try {
      await neonApi.staffAction(activeTenant.id, "pay_salary", input);
    } catch {
      payStaffSalary(input, activeTenant.id);
    }
    await refreshData();
  };

  return (
    <div className="space-y-6">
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
