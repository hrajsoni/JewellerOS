import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { normalizeMonthYearKey } from "@/lib/datePolicy";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
  reverseJournalEntry,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";

function dec2(val: number | string | Decimal | Prisma.Decimal | null | undefined): Decimal {
  if (val === undefined || val === null || val === "") return new Decimal(0);
  const d = new Decimal(val.toString());
  if (!d.isFinite()) throw new Error(`VALIDATION_ERROR: Non-finite monetary amount '${String(val)}'.`);
  return d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

async function lockStaffRow(
  tx: Prisma.TransactionClient,
  businessId: string,
  staffId: string
) {
  const anyTx = tx as any;
  if (typeof anyTx.$executeRaw === "function") {
    await anyTx.$executeRaw`
      SELECT id FROM "staff_members" WHERE id = ${staffId} AND "businessId" = ${businessId} FOR UPDATE
    `;
  }
  const staff = await tx.staffMember.findFirst({
    where: { id: staffId, businessId },
  });
  if (!staff) {
    throw new Error("NOT_FOUND: Staff member not found in your showroom.");
  }
  return staff;
}

export async function issueStaffAdvanceOrKharcha(
  tx: Prisma.TransactionClient,
  businessId: string,
  params: {
    staffId: string;
    amount: number | string;
    category?: "ADVANCE" | "LOAN" | "KHARCHA";
    paymentMethod?: string;
    paymentDate?: Date | string;
    notes?: string;
    idempotencyKey?: string;
    branchId?: string | null;
    createdById?: string;
  }
) {
  const category = params.category || "ADVANCE";
  if (!["ADVANCE", "LOAN", "KHARCHA"].includes(category)) {
    throw new Error(`VALIDATION_ERROR: Unsupported staff advance/kharcha category '${category}'.`);
  }

  const amount = dec2(params.amount);
  if (amount.lte(0)) {
    throw new Error("VALIDATION_ERROR: Amount must be strictly greater than ₹0.00.");
  }

  if (params.idempotencyKey) {
    const dup = await tx.staffPayment.findFirst({
      where: { businessId, idempotencyKey: params.idempotencyKey } as any,
    });
    if (dup) {
      throw new Error("DUPLICATE_SUBMISSION: This staff transaction key was already processed.");
    }
  }

  const existingStaff = await lockStaffRow(tx, businessId, params.staffId);
  if (existingStaff.status !== "active") {
    throw new Error(
      `VALIDATION_ERROR: Staff member '${existingStaff.name}' is marked '${existingStaff.status}' and cannot receive new advances.`
    );
  }

  const paymentDate = params.paymentDate ? new Date(params.paymentDate) : new Date();
  if (Number.isNaN(paymentDate.getTime()) || paymentDate.getTime() > Date.now() + 60_000) {
    throw new Error("VALIDATION_ERROR: Invalid or future paymentDate supplied.");
  }

  const cashBankCode = resolveCashBankAccountCode(params.paymentMethod || "Cash");
  const isPersonalAdvanceOrLoan = category === "ADVANCE" || category === "LOAN";
  const debitAcct = isPersonalAdvanceOrLoan ? "1070" : "4010";
  const voucherNumber = await allocateFySequenceNumber(tx, businessId, "STF", paymentDate);

  await postBalancedJournalEntry(tx, businessId, {
    voucherNumber,
    description: `${category === "KHARCHA" ? "Shop Kharcha" : category === "LOAN" ? "Staff Loan" : "Staff Advance"} for ${existingStaff.name} via ${params.paymentMethod || "Cash"}`,
    date: paymentDate,
    branchId: params.branchId ?? null,
    transactionType: category === "KHARCHA" ? "STAFF_KHARCHA" : "STAFF_ADVANCE",
    idempotencyKey: params.idempotencyKey ? `stf-jv:${params.idempotencyKey}` : undefined,
    createdById: params.createdById,
    lines: [
      { accountCode: debitAcct, debit: amount, credit: 0 },
      { accountCode: cashBankCode, debit: 0, credit: amount },
    ],
  });

  const staff = isPersonalAdvanceOrLoan
    ? await tx.staffMember.update({
        where: { id: existingStaff.id },
        data: { advanceBalance: { increment: new Prisma.Decimal(amount.toFixed(2)) } },
      })
    : existingStaff;

  const payment = await tx.staffPayment.create({
    data: {
      businessId,
      staffId: existingStaff.id,
      amount: new Prisma.Decimal(amount.toFixed(2)),
      advanceDeducted: new Prisma.Decimal("0.00"),
      type: category === "KHARCHA" ? "kharcha" : "advance",
      transactionCategory: category,
      paymentMode: params.paymentMethod || "Cash",
      paymentDate,
      date: paymentDate,
      notes: params.notes || undefined,
      voucherNumber,
      idempotencyKey: params.idempotencyKey || undefined,
      createdById: params.createdById || undefined,
    } as any,
    include: { staff: { select: { name: true } } },
  });

  return { staff, payment };
}

export async function processSalaryPeriodPayout(
  tx: Prisma.TransactionClient,
  businessId: string,
  params: {
    staffId: string;
    category?: "PART_SALARY" | "SALARY_SETTLEMENT" | "INCENTIVE" | "DEDUCTION" | "RESIGNATION_SETTLEMENT";
    netPaid?: number | string;
    deductAdvance?: number | string;
    amount?: number | string;
    grossSalaryOverride?: number | string;
    salaryMonth?: string;
    paymentMethod?: string;
    paymentDate?: Date | string;
    notes?: string;
    idempotencyKey?: string;
    branchId?: string | null;
    createdById?: string;
  }
) {
  const category = params.category || "SALARY_SETTLEMENT";
  const paymentDate = params.paymentDate ? new Date(params.paymentDate) : new Date();
  if (Number.isNaN(paymentDate.getTime()) || paymentDate.getTime() > Date.now() + 60_000) {
    throw new Error("VALIDATION_ERROR: Invalid or future paymentDate supplied.");
  }

  if (params.idempotencyKey) {
    const dup = await tx.staffPayment.findFirst({
      where: { businessId, idempotencyKey: params.idempotencyKey } as any,
    });
    if (dup) {
      throw new Error("DUPLICATE_SUBMISSION: This salary payment key was already processed.");
    }
  }

  const existingStaff = await lockStaffRow(tx, businessId, params.staffId);
  const monthYear = normalizeMonthYearKey(params.salaryMonth, paymentDate);

  const anyTx = tx as any;
  let period = await anyTx.staffSalaryPeriod.findFirst({
    where: { businessId, staffId: existingStaff.id, monthYear },
  });

  // Accrue gross monthly salary ONCE per (staffId, monthYear) on first payroll action for that period.
  if (!period) {
    const gross =
      params.grossSalaryOverride !== undefined
        ? dec2(params.grossSalaryOverride)
        : dec2(existingStaff.monthlySalary);
    if (gross.lt(0)) {
      throw new Error("VALIDATION_ERROR: Gross earned salary cannot be negative.");
    }

    let accrualEntryId: string | null = null;
    if (gross.gt(0)) {
      const accrualJv = await postBalancedJournalEntry(tx, businessId, {
        voucherPrefix: "PAY",
        description: `Monthly Salary Accrual (${monthYear}) for ${existingStaff.name}`,
        date: paymentDate,
        branchId: params.branchId ?? null,
        transactionType: "SALARY_ACCRUAL",
        idempotencyKey: `accrual:${businessId}:${existingStaff.id}:${monthYear}`,
        createdById: params.createdById,
        lines: [
          { accountCode: "4050", debit: gross, credit: 0 },
          { accountCode: "2060", debit: 0, credit: gross },
        ],
      });
      accrualEntryId = accrualJv.id;
    }

    period = await anyTx.staffSalaryPeriod.create({
      data: {
        businessId,
        staffId: existingStaff.id,
        monthYear,
        grossEarnedSalary: new Prisma.Decimal(gross.toFixed(2)),
        incentivesTotal: new Prisma.Decimal("0.00"),
        deductionsTotal: new Prisma.Decimal("0.00"),
        expenseJournalEntryId: accrualEntryId,
        paidCashOrBankTotal: new Prisma.Decimal("0.00"),
        advanceRecoveredTotal: new Prisma.Decimal("0.00"),
        status: gross.isZero() ? "SETTLED" : "OPEN",
      },
    });
  }

  const gross = dec2(period.grossEarnedSalary);
  const incentives = dec2(period.incentivesTotal);
  const deductions = dec2(period.deductionsTotal);
  const paidSoFar = dec2(period.paidCashOrBankTotal);
  const advSoFar = dec2(period.advanceRecoveredTotal);

  if (category === "INCENTIVE") {
    const incAmt = dec2(params.amount ?? params.netPaid ?? 0);
    if (incAmt.lte(0)) {
      throw new Error("VALIDATION_ERROR: Incentive amount must be positive.");
    }
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "STF", paymentDate);
    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Salary Incentive (${monthYear}) accrued for ${existingStaff.name}`,
      date: paymentDate,
      branchId: params.branchId ?? null,
      transactionType: "SALARY_INCENTIVE",
      idempotencyKey: params.idempotencyKey ? `stf-jv:${params.idempotencyKey}` : undefined,
      createdById: params.createdById,
      lines: [
        { accountCode: "4050", debit: incAmt, credit: 0 },
        { accountCode: "2060", debit: 0, credit: incAmt },
      ],
    });
    const updatedPeriod = await anyTx.staffSalaryPeriod.update({
      where: { id: period.id },
      data: {
        incentivesTotal: { increment: new Prisma.Decimal(incAmt.toFixed(2)) },
        status: "PARTIAL",
      },
    });
    const payment = await tx.staffPayment.create({
      data: {
        businessId,
        staffId: existingStaff.id,
        amount: new Prisma.Decimal(incAmt.toFixed(2)),
        advanceDeducted: new Prisma.Decimal("0.00"),
        type: "incentive",
        transactionCategory: "INCENTIVE",
        paymentMode: "Accrual",
        monthYear,
        paymentDate,
        date: paymentDate,
        notes: params.notes || undefined,
        salaryPeriodId: updatedPeriod.id,
        voucherNumber,
        idempotencyKey: params.idempotencyKey || undefined,
        createdById: params.createdById || undefined,
      } as any,
      include: { staff: { select: { name: true } } },
    });
    return { staff: existingStaff, payment, salaryPeriod: updatedPeriod };
  }

  const remainingPayable = gross.plus(incentives).minus(deductions).minus(paidSoFar).minus(advSoFar);

  if (category === "DEDUCTION") {
    const dedAmt = dec2(params.amount ?? 0);
    if (dedAmt.lte(0) || dedAmt.gt(remainingPayable)) {
      throw new Error(
        `VALIDATION_ERROR: Deduction ₹${dedAmt.toFixed(2)} must be positive and within remaining payable ₹${remainingPayable.toFixed(2)}.`
      );
    }
    const voucherNumber = await allocateFySequenceNumber(tx, businessId, "STF", paymentDate);
    await postBalancedJournalEntry(tx, businessId, {
      voucherNumber,
      description: `Salary Deduction (${monthYear}) for ${existingStaff.name}`,
      date: paymentDate,
      branchId: params.branchId ?? null,
      transactionType: "SALARY_DEDUCTION",
      idempotencyKey: params.idempotencyKey ? `stf-jv:${params.idempotencyKey}` : undefined,
      createdById: params.createdById,
      lines: [
        { accountCode: "2060", debit: dedAmt, credit: 0 },
        { accountCode: "4050", debit: 0, credit: dedAmt },
      ],
    });
    const nextRemaining = remainingPayable.minus(dedAmt);
    const updatedPeriod = await anyTx.staffSalaryPeriod.update({
      where: { id: period.id },
      data: {
        deductionsTotal: { increment: new Prisma.Decimal(dedAmt.toFixed(2)) },
        status: nextRemaining.isZero() ? "SETTLED" : "PARTIAL",
      },
    });
    const payment = await tx.staffPayment.create({
      data: {
        businessId,
        staffId: existingStaff.id,
        amount: new Prisma.Decimal(dedAmt.toFixed(2)),
        advanceDeducted: new Prisma.Decimal("0.00"),
        type: "deduction",
        transactionCategory: "DEDUCTION",
        paymentMode: "Adjustment",
        monthYear,
        paymentDate,
        date: paymentDate,
        notes: params.notes || undefined,
        salaryPeriodId: updatedPeriod.id,
        voucherNumber,
        idempotencyKey: params.idempotencyKey || undefined,
        createdById: params.createdById || undefined,
      } as any,
      include: { staff: { select: { name: true } } },
    });
    return { staff: existingStaff, payment, salaryPeriod: updatedPeriod };
  }

  if (period.status === "SETTLED" || remainingPayable.lte(0)) {
    throw new Error(
      `DUPLICATE_SETTLEMENT: Salary for ${existingStaff.name} in ${monthYear} has already been settled.`
    );
  }

  const netPaid = dec2(params.netPaid ?? 0);
  const deductAdvance = dec2(params.deductAdvance ?? 0);
  if (netPaid.isNegative() || deductAdvance.isNegative()) {
    throw new Error("VALIDATION_ERROR: Salary payout and advance recovery amounts cannot be negative.");
  }

  const totalSettled = netPaid.plus(deductAdvance);
  if (totalSettled.lte(0)) {
    throw new Error("VALIDATION_ERROR: Total salary payout or advance adjustment must exceed ₹0.00.");
  }

  const currentAdvanceBalance = dec2(existingStaff.advanceBalance);
  if (deductAdvance.gt(currentAdvanceBalance)) {
    throw new Error(
      `VALIDATION_ERROR: Advance deduction ₹${deductAdvance.toFixed(2)} exceeds employee advance balance ₹${currentAdvanceBalance.toFixed(2)}.`
    );
  }

  if (totalSettled.gt(remainingPayable)) {
    throw new Error(
      `DUPLICATE_SETTLEMENT: Combined settlement ₹${totalSettled.toFixed(2)} exceeds remaining ${monthYear} payable ₹${remainingPayable.toFixed(2)}.`
    );
  }

  const cashBankCode = resolveCashBankAccountCode(params.paymentMethod || "Cash");
  const voucherNumber = await allocateFySequenceNumber(tx, businessId, "STF", paymentDate);
  const lines: JournalLineInput[] = [{ accountCode: "2060", debit: totalSettled, credit: 0 }];
  if (netPaid.gt(0)) lines.push({ accountCode: cashBankCode, debit: 0, credit: netPaid });
  if (deductAdvance.gt(0)) lines.push({ accountCode: "1070", debit: 0, credit: deductAdvance });

  await postBalancedJournalEntry(tx, businessId, {
    voucherNumber,
    description: `${category === "PART_SALARY" ? "Part Salary" : category === "RESIGNATION_SETTLEMENT" ? "Final Resignation Settlement" : "Salary Settlement"} (${monthYear}) for ${existingStaff.name}`,
    date: paymentDate,
    branchId: params.branchId ?? null,
    transactionType: "STAFF_SALARY",
    idempotencyKey: params.idempotencyKey ? `stf-jv:${params.idempotencyKey}` : undefined,
    createdById: params.createdById,
    lines,
  });

  const staffUpdateData: Record<string, any> = {};
  if (deductAdvance.gt(0)) {
    staffUpdateData.advanceBalance = { decrement: new Prisma.Decimal(deductAdvance.toFixed(2)) };
  }
  if (category === "RESIGNATION_SETTLEMENT") {
    staffUpdateData.status = "resigned";
  }

  const staff =
    Object.keys(staffUpdateData).length > 0
      ? await tx.staffMember.update({
          where: { id: existingStaff.id },
          data: staffUpdateData,
        })
      : existingStaff;

  const nextRemaining = remainingPayable.minus(totalSettled);
  const updatedPeriod = await anyTx.staffSalaryPeriod.update({
    where: { id: period.id },
    data: {
      paidCashOrBankTotal: { increment: new Prisma.Decimal(netPaid.toFixed(2)) },
      advanceRecoveredTotal: { increment: new Prisma.Decimal(deductAdvance.toFixed(2)) },
      status: nextRemaining.isZero() ? "SETTLED" : "PARTIAL",
    },
  });

  const payment = await tx.staffPayment.create({
    data: {
      businessId,
      staffId: existingStaff.id,
      amount: new Prisma.Decimal(netPaid.toFixed(2)),
      advanceDeducted: new Prisma.Decimal(deductAdvance.toFixed(2)),
      type: "salary",
      transactionCategory: category,
      paymentMode: params.paymentMethod || "Cash",
      monthYear,
      paymentDate,
      date: paymentDate,
      notes: params.notes || undefined,
      salaryPeriodId: updatedPeriod.id,
      voucherNumber,
      idempotencyKey: params.idempotencyKey || undefined,
      createdById: params.createdById || undefined,
    } as any,
    include: { staff: { select: { name: true } } },
  });

  return { staff, payment, salaryPeriod: updatedPeriod };
}

export async function reverseStaffPaymentRecord(
  tx: Prisma.TransactionClient,
  businessId: string,
  params: {
    paymentId: string;
    reason: string;
    idempotencyKey?: string;
    createdById?: string;
  }
) {
  if (!params.reason || params.reason.trim().length < 3) {
    throw new Error("VALIDATION_ERROR: A reversal reason is required.");
  }

  const target = await tx.staffPayment.findFirst({
    where: { id: params.paymentId, businessId },
    include: { staff: { select: { id: true, name: true } } },
  });
  if (!target) {
    throw new Error("NOT_FOUND: Staff payment record not found.");
  }

  const alreadyReversed = await tx.staffPayment.findFirst({
    where: { businessId, reversedPaymentId: target.id } as any,
  });
  if (alreadyReversed) {
    throw new Error("REVERSAL_CONFLICT: This staff payment has already been reversed.");
  }

  await lockStaffRow(tx, businessId, target.staffId);

  const voucherNumber = (target as any).voucherNumber;
  let reversalVoucherNumber: string | undefined;
  if (voucherNumber) {
    const jv = await tx.journalEntry.findFirst({
      where: { businessId, voucherNumber },
    });
    if (jv) {
      const rev = await reverseJournalEntry(tx, businessId, jv.id, {
        reason: params.reason,
        idempotencyKey: params.idempotencyKey ? `rev-jv:${params.idempotencyKey}` : undefined,
        createdById: params.createdById,
      });
      reversalVoucherNumber = rev.voucherNumber;
    }
  }

  const cat = (target as any).transactionCategory || (target.type === "advance" ? "ADVANCE" : "SALARY_SETTLEMENT");
  const amt = dec2(target.amount);
  const advDed = dec2((target as any).advanceDeducted);

  if (cat === "ADVANCE" || cat === "LOAN") {
    await tx.staffMember.update({
      where: { id: target.staffId },
      data: { advanceBalance: { decrement: new Prisma.Decimal(amt.toFixed(2)) } },
    });
  } else if (["PART_SALARY", "SALARY_SETTLEMENT", "RESIGNATION_SETTLEMENT"].includes(cat)) {
    if (advDed.gt(0)) {
      await tx.staffMember.update({
        where: { id: target.staffId },
        data: { advanceBalance: { increment: new Prisma.Decimal(advDed.toFixed(2)) } },
      });
    }
    if ((target as any).salaryPeriodId) {
      await (tx as any).staffSalaryPeriod.update({
        where: { id: (target as any).salaryPeriodId },
        data: {
          paidCashOrBankTotal: { decrement: new Prisma.Decimal(amt.toFixed(2)) },
          advanceRecoveredTotal: { decrement: new Prisma.Decimal(advDed.toFixed(2)) },
          status: "PARTIAL",
        },
      });
    }
  }

  return tx.staffPayment.create({
    data: {
      businessId,
      staffId: target.staffId,
      amount: new Prisma.Decimal(amt.toFixed(2)),
      advanceDeducted: new Prisma.Decimal(advDed.toFixed(2)),
      type: "reversal",
      transactionCategory: "REVERSAL",
      paymentMode: target.paymentMode,
      monthYear: target.monthYear,
      paymentDate: new Date(),
      date: new Date(),
      notes: `Reversal of ${voucherNumber || target.id}: ${params.reason.trim()}`,
      salaryPeriodId: (target as any).salaryPeriodId || undefined,
      voucherNumber: reversalVoucherNumber,
      reversedPaymentId: target.id,
      idempotencyKey: params.idempotencyKey || undefined,
      createdById: params.createdById || undefined,
    } as any,
    include: { staff: { select: { name: true } } },
  });
}
