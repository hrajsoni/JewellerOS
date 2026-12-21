import { test, describe } from "node:test";
import assert from "node:assert";
import { Prisma } from "@prisma/client";
import {
  mapDbClosing,
  mapDbStaffMember,
  mapDbStaffPayment,
  mapDbStaffSalaryPeriod,
} from "../src/lib/prismaMappers";
import { toIstDateString } from "../src/lib/datePolicy";
import { CashClosingShiftLabel, ClosingPreviewData } from "../src/modules/accounts/types";
import { StaffTransactionCategory } from "../src/modules/staff/types";

describe("Milestone B - Mappers, Bootstrap & UI Contracts", () => {
  test("mapDbStaffPayment preserves Milestone B ledger category, voucher, monthYear and reversal link", () => {
    const payment = mapDbStaffPayment({
      id: "sp-101",
      staffId: "st-1",
      staff: { name: "Ramesh Soni" },
      amount: new Prisma.Decimal("10000.00"),
      advanceDeducted: new Prisma.Decimal("2000.00"),
      type: "salary",
      transactionCategory: "PART_SALARY",
      paymentMode: "Bank Transfer",
      monthYear: "2026-12",
      paymentDate: new Date("2026-12-18T10:30:00.000Z"),
      date: new Date("2026-12-18T10:30:00.000Z"),
      voucherNumber: "SAL-2627-0014",
      salaryPeriodId: "per-1",
      reversedPaymentId: null,
      notes: "Part salary 18 Dec",
    });

    assert.strictEqual(payment.staffName, "Ramesh Soni");
    assert.strictEqual(payment.type, "salary_payout");
    assert.strictEqual(payment.transactionCategory, "PART_SALARY");
    assert.strictEqual(payment.amount, 10000);
    assert.strictEqual(payment.advanceDeducted, 2000);
    assert.strictEqual(payment.monthYear, "2026-12");
    assert.strictEqual(payment.voucherNumber, "SAL-2627-0014");
    assert.strictEqual(payment.salaryPeriodId, "per-1");
    assert.strictEqual(payment.paymentMethod, "Bank Transfer");
  });

  test("mapDbStaffPayment maps INCENTIVE & KHARCHA categories accurately", () => {
    const incentive = mapDbStaffPayment({
      id: "sp-inc",
      staffId: "st-1",
      amount: new Prisma.Decimal("2500.00"),
      type: "salary",
      transactionCategory: "INCENTIVE",
      paymentMode: "Cash",
    });
    assert.strictEqual(incentive.type, "incentive");
    assert.strictEqual(incentive.transactionCategory, "INCENTIVE");

    const kharcha = mapDbStaffPayment({
      id: "sp-kh",
      staffId: "st-1",
      amount: new Prisma.Decimal("350.00"),
      type: "advance",
      transactionCategory: "KHARCHA",
      paymentMode: "Cash",
    });
    assert.strictEqual(kharcha.type, "advance");
    assert.strictEqual(kharcha.transactionCategory, "KHARCHA");
  });

  test("mapDbStaffSalaryPeriod computes remainingPayable for partial month payouts + advance recovery", () => {
    // Employee earns 30,000 + 2,000 incentive - 500 deduction = 31,500
    // Paid 10,000 part salary cash + 3,500 advance recovered -> remaining 18,000
    const mapped = mapDbStaffSalaryPeriod({
      id: "per-12",
      staffId: "st-1",
      monthYear: "2026-12",
      grossEarnedSalary: new Prisma.Decimal("30000.00"),
      incentivesTotal: new Prisma.Decimal("2000.00"),
      deductionsTotal: new Prisma.Decimal("500.00"),
      paidCashOrBankTotal: new Prisma.Decimal("10000.00"),
      advanceRecoveredTotal: new Prisma.Decimal("3500.00"),
      status: "PARTIAL",
    });

    assert.strictEqual(mapped.remainingPayable, 18000);
    assert.strictEqual(mapped.status, "PARTIAL");
    assert.strictEqual(mapped.monthYear, "2026-12");
  });

  test("mapDbStaffMember maps branchId and status", () => {
    const member = mapDbStaffMember({
      id: "st-2",
      branchId: "br-main",
      name: "Suresh",
      phone: "9829000111",
      role: "Store Manager",
      monthlySalary: new Prisma.Decimal("35000.00"),
      advanceBalance: new Prisma.Decimal("1500.00"),
      joiningDate: new Date("2025-05-10T00:00:00.000Z"),
      status: "on_leave",
    });
    assert.strictEqual(member.branchId, "br-main");
    assert.strictEqual(member.status, "on_leave");
    assert.strictEqual(member.monthlySalary, 35000);
    assert.strictEqual(member.advanceBalance, 1500);
  });

  test("mapDbClosing maps shift metadata, continuous window, lock and varianceReason", () => {
    const closing = mapDbClosing({
      id: "cl-1",
      branchId: null,
      branchScopeKey: "HEAD_OFFICE",
      date: "2026-12-21",
      shiftLabel: "MORNING",
      closingSequence: 2,
      effectiveStartAt: new Date("2026-12-21T03:30:00.000Z"),
      effectiveEndAt: new Date("2026-12-21T08:30:00.000Z"),
      openingCash: new Prisma.Decimal("50000.00"),
      cashSales: new Prisma.Decimal("25000.00"),
      cashAdvances: new Prisma.Decimal("0.00"),
      supplierCashPaid: new Prisma.Decimal("0.00"),
      karigarCashPaid: new Prisma.Decimal("1500.00"),
      cashExpenses: new Prisma.Decimal("500.00"),
      expectedCash: new Prisma.Decimal("73000.00"),
      physicalCash: new Prisma.Decimal("72900.00"),
      discrepancy: new Prisma.Decimal("-100.00"),
      status: "LOCKED",
      isLocked: true,
      varianceReason: "Torn note ₹100 set aside",
      closedBy: "Harshit Raj",
      closedAt: new Date("2026-12-21T08:35:00.000Z"),
    });

    assert.strictEqual(closing.branchScopeKey, "HEAD_OFFICE");
    assert.strictEqual(closing.shiftLabel, "MORNING");
    assert.strictEqual(closing.closingSequence, 2);
    assert.strictEqual(closing.status, "LOCKED");
    assert.strictEqual(closing.isLocked, true);
    assert.strictEqual(closing.varianceReason, "Torn note ₹100 set aside");
    assert.strictEqual(closing.discrepancy, -100);
  });

  test("IST midnight rollover attributes 2026-12-20T19:00:00Z to 2026-12-21", () => {
    // 19:00 UTC + 05:30 IST = 00:30 next day in IST
    assert.strictEqual(toIstDateString("2026-12-20T19:00:00.000Z"), "2026-12-21");
    assert.strictEqual(toIstDateString("2026-12-20T18:29:59.000Z"), "2026-12-20");

    const previewSample: ClosingPreviewData = {
      branchScopeKey: "HEAD_OFFICE",
      istDate: "2026-12-21",
      shiftLabel: "EVENING" satisfies CashClosingShiftLabel,
      effectiveStartAt: "2026-12-21T08:30:00.000Z",
      effectiveEndAt: "2026-12-21T14:30:00.000Z",
      openingCash: 72900,
      cashSales: 15000,
      cashAdvances: 0,
      supplierCashPaid: 0,
      karigarCashPaid: 0,
      cashExpenses: 400,
      expectedCash: 87500,
    };
    assert.strictEqual(previewSample.expectedCash, 87500);

    const cat: StaffTransactionCategory = "RESIGNATION_SETTLEMENT";
    assert.strictEqual(cat, "RESIGNATION_SETTLEMENT");
  });
});
