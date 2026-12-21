"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { StaffManager } from "../../components/staff/StaffManager";
import { useShowroom } from "../../context/ShowroomContext";
import {
  AddStaffInput,
  IssueAdvanceInput,
  PaySalaryInput,
  UpdateStaffInput,
  ReverseStaffPaymentInput,
} from "../../modules/staff/types";
import { neonApi } from "../../lib/neonApi";

function mapSalaryAction(category?: PaySalaryInput["transactionCategory"]) {
  switch (category) {
    case "PART_SALARY":
      return "part_salary";
    case "INCENTIVE":
      return "add_incentive";
    case "DEDUCTION":
      return "add_deduction";
    case "RESIGNATION_SETTLEMENT":
      return "resignation_settlement";
    default:
      return "pay_salary";
  }
}

function StaffContent() {
  const { staff, staffPayments, staffSalaryPeriods, activeTenant, refreshData } = useShowroom();

  const handleAddStaff = async (input: AddStaffInput) => {
    const res = await neonApi.staffActionStrict(activeTenant.id, "add_staff", input);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  const handleUpdateStaff = async (input: UpdateStaffInput) => {
    const res = await neonApi.updateStaffStrict(activeTenant.id, input);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  const handleIssueAdvance = async (input: IssueAdvanceInput) => {
    const res = await neonApi.staffActionStrict(activeTenant.id, "issue_advance", input);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  const handlePaySalary = async (input: PaySalaryInput) => {
    const action = mapSalaryAction(input.transactionCategory);
    const res = await neonApi.staffActionStrict(activeTenant.id, action, input);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  const handleReversePayment = async (input: ReverseStaffPaymentInput) => {
    const res = await neonApi.staffActionStrict(activeTenant.id, "reverse_payment", input);
    if (!res.ok) throw new Error(res.error);
    await refreshData();
  };

  return (
    <div className="space-y-6">
      <StaffManager
        staffList={staff}
        paymentRecords={staffPayments}
        salaryPeriods={staffSalaryPeriods}
        onAddStaff={handleAddStaff}
        onUpdateStaff={handleUpdateStaff}
        onIssueAdvance={handleIssueAdvance}
        onPaySalary={handlePaySalary}
        onReversePayment={handleReversePayment}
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
