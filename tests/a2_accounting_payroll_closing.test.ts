import { test, describe } from "node:test";
import assert from "node:assert";
import Decimal from "decimal.js";
import { AccountType, Prisma } from "@prisma/client";
import {
  toIstDateString,
  getIstDayBoundsUtc,
  getIstFiscalYearCode,
  normalizeMonthYearKey,
} from "../src/lib/datePolicy";
import {
  STANDARD_COA_ACCOUNTS,
  postBalancedJournalEntry,
  reverseJournalEntry,
} from "../src/lib/accounting/journalService";
import {
  computeServerCashWindowSummary,
  recordDailyCashClosing,
  reverseDailyCashClosing,
} from "../src/lib/accounting/cashClosingService";
import {
  issueStaffAdvanceOrKharcha,
  processSalaryPeriodPayout,
  reverseStaffPaymentRecord,
} from "../src/lib/accounting/staffPayrollService";

function createInMemoryAccountingTx(businessId: string) {
  let idSeq = 1;
  const nextId = (p: string) => `${p}_${idSeq++}`;

  const accounts = STANDARD_COA_ACCOUNTS.map((a) => ({
    id: nextId("acc"),
    businessId,
    code: a.code,
    name: a.name,
    type: a.type,
    currentBalance: new Prisma.Decimal(a.openingBalance),
  }));

  const sequences = new Map<string, number>();
  const journalEntries: any[] = [];
  const journalLines: any[] = [];
  const staffMembers: any[] = [];
  const staffPayments: any[] = [];
  const staffSalaryPeriods: any[] = [];
  const cashClosings: any[] = [];

  const applyDecimalOp = (cur: any, op: any) => {
    const c = new Decimal((cur ?? 0).toString());
    if (op && typeof op === "object" && "increment" in op) {
      return new Prisma.Decimal(c.plus(new Decimal(op.increment.toString())).toFixed(2));
    }
    if (op && typeof op === "object" && "decrement" in op) {
      return new Prisma.Decimal(c.minus(new Decimal(op.decrement.toString())).toFixed(2));
    }
    return op !== undefined ? new Prisma.Decimal(new Decimal(op.toString()).toFixed(2)) : cur;
  };

  const tx: any = {
    $executeRaw: async () => 1,
    businessSequence: {
      upsert: async ({ where, create }: any) => {
        const key = `${where.businessId_sequenceKey.businessId}:${where.businessId_sequenceKey.sequenceKey}`;
        const nextVal = (sequences.get(key) ?? 0) + 1;
        sequences.set(key, nextVal);
        return {
          id: nextId("seq"),
          businessId: create.businessId,
          sequenceKey: create.sequenceKey,
          lastValue: nextVal,
        };
      },
    },
    account: {
      findMany: async ({ where }: any) =>
        accounts.filter((a) => {
          if (where.businessId && a.businessId !== where.businessId) return false;
          if (where.code?.in && !where.code.in.includes(a.code)) return false;
          if (where.id?.in && !where.id.in.includes(a.id)) return false;
          return true;
        }),
      findUnique: async ({ where }: any) => {
        if (where.businessId_code) {
          return (
            accounts.find(
              (a) =>
                a.businessId === where.businessId_code.businessId &&
                a.code === where.businessId_code.code
            ) || null
          );
        }
        return accounts.find((a) => a.id === where.id) || null;
      },
      findFirst: async ({ where }: any) =>
        accounts.find((a) => (!where.id || a.id === where.id) && (!where.businessId || a.businessId === where.businessId)) || null,
      createMany: async () => ({ count: 0 }),
      update: async ({ where, data }: any) => {
        const acc = accounts.find((a) => a.id === where.id);
        if (!acc) throw new Error(`Account ${where.id} not found`);
        if (data.currentBalance !== undefined) {
          acc.currentBalance = applyDecimalOp(acc.currentBalance, data.currentBalance);
        }
        return acc;
      },
    },
    journalEntry: {
      findFirst: async ({ where, include }: any) => {
        const match = journalEntries.find((e) => {
          if (where.businessId && e.businessId !== where.businessId) return false;
          if (where.id && e.id !== where.id) return false;
          if (where.idempotencyKey && e.idempotencyKey !== where.idempotencyKey) return false;
          if (where.voucherNumber && e.voucherNumber !== where.voucherNumber) return false;
          return true;
        });
        if (!match) return null;
        return include?.lines ? { ...match, lines: journalLines.filter((l) => l.journalEntryId === match.id) } : match;
      },
      create: async ({ data }: any) => {
        const entry = {
          id: nextId("jv"),
          businessId: data.businessId,
          voucherNumber: data.voucherNumber,
          branchId: data.branchId || null,
          branchScopeKey: data.branchScopeKey || "HEAD_OFFICE",
          transactionType: data.transactionType || null,
          description: data.description,
          date: data.date || new Date(),
          status: data.status || "POSTED",
          reversedEntryId: null,
          reversesEntryId: data.reversesEntryId || null,
          idempotencyKey: data.idempotencyKey || null,
          createdById: data.createdById || null,
        };
        journalEntries.push(entry);
        const createdLines = (data.lines?.create || []).map((l: any) => {
          const line = {
            id: nextId("jl"),
            journalEntryId: entry.id,
            accountId: l.accountId,
            debitAmount: l.debitAmount,
            creditAmount: l.creditAmount,
          };
          journalLines.push(line);
          return line;
        });
        return { ...entry, lines: createdLines };
      },
      update: async ({ where, data }: any) => {
        const entry = journalEntries.find((e) => e.id === where.id);
        if (!entry) throw new Error("JV not found");
        Object.assign(entry, data);
        return entry;
      },
    },
    journalLine: {
      findMany: async ({ where, include }: any) => {
        const filtered = journalLines.filter((l) => {
          if (where.accountId && l.accountId !== where.accountId) return false;
          const entry = journalEntries.find((e) => e.id === l.journalEntryId);
          if (!entry) return false;
          if (where.journalEntry?.businessId && entry.businessId !== where.journalEntry.businessId) return false;
          if (where.journalEntry?.branchScopeKey && (entry.branchScopeKey || "HEAD_OFFICE") !== where.journalEntry.branchScopeKey) return false;
          if (where.journalEntry?.status && entry.status !== where.journalEntry.status) return false;
          if (where.journalEntry?.date?.gt && !(new Date(entry.date).getTime() > where.journalEntry.date.gt.getTime())) {
            return false;
          }
          if (where.journalEntry?.date?.lte && !(new Date(entry.date).getTime() <= where.journalEntry.date.lte.getTime())) {
            return false;
          }
          return true;
        });
        return filtered.map((l) =>
          include?.journalEntry
            ? { ...l, journalEntry: journalEntries.find((e) => e.id === l.journalEntryId) }
            : l
        );
      },
    },
    staffMember: {
      findFirst: async ({ where }: any) =>
        staffMembers.find((s) => s.id === where.id && s.businessId === where.businessId) || null,
      update: async ({ where, data }: any) => {
        const s = staffMembers.find((x) => x.id === where.id);
        if (!s) throw new Error("Staff not found");
        if (data.advanceBalance !== undefined) {
          s.advanceBalance = applyDecimalOp(s.advanceBalance, data.advanceBalance);
        }
        if (data.status !== undefined) s.status = data.status;
        return s;
      },
    },
    staffSalaryPeriod: {
      findFirst: async ({ where }: any) =>
        staffSalaryPeriods.find(
          (p) =>
            p.businessId === where.businessId &&
            p.staffId === where.staffId &&
            p.monthYear === where.monthYear
        ) || null,
      create: async ({ data }: any) => {
        const p = { id: nextId("ssp"), ...data };
        staffSalaryPeriods.push(p);
        return p;
      },
      update: async ({ where, data }: any) => {
        const p = staffSalaryPeriods.find((x) => x.id === where.id);
        if (!p) throw new Error("Period not found");
        if (data.incentivesTotal !== undefined) p.incentivesTotal = applyDecimalOp(p.incentivesTotal, data.incentivesTotal);
        if (data.deductionsTotal !== undefined) p.deductionsTotal = applyDecimalOp(p.deductionsTotal, data.deductionsTotal);
        if (data.paidCashOrBankTotal !== undefined) p.paidCashOrBankTotal = applyDecimalOp(p.paidCashOrBankTotal, data.paidCashOrBankTotal);
        if (data.advanceRecoveredTotal !== undefined) p.advanceRecoveredTotal = applyDecimalOp(p.advanceRecoveredTotal, data.advanceRecoveredTotal);
        if (data.status !== undefined) p.status = data.status;
        return p;
      },
    },
    staffPayment: {
      findFirst: async ({ where }: any) =>
        staffPayments.find((p) => {
          if (where.businessId && p.businessId !== where.businessId) return false;
          if (where.id && p.id !== where.id) return false;
          if (where.idempotencyKey && p.idempotencyKey !== where.idempotencyKey) return false;
          if (where.reversedPaymentId && p.reversedPaymentId !== where.reversedPaymentId) return false;
          return true;
        }) || null,
      create: async ({ data }: any) => {
        const staff = staffMembers.find((s) => s.id === data.staffId);
        const rec = { id: nextId("sp"), ...data, staff: staff ? { name: staff.name } : undefined };
        staffPayments.push(rec);
        return rec;
      },
    },
    dailyCashClosing: {
      findFirst: async ({ where, orderBy }: any) => {
        const list = cashClosings.filter((c) => {
          if (where.businessId && c.businessId !== where.businessId) return false;
          if (where.id && c.id !== where.id) return false;
          if (where.branchScopeKey && c.branchScopeKey !== where.branchScopeKey) return false;
          if (where.date && c.date !== where.date) return false;
          if (where.shiftLabel && c.shiftLabel !== where.shiftLabel) return false;
          if (where.status && c.status !== where.status) return false;
          return true;
        });
        if (orderBy?.closingSequence === "desc") {
          list.sort((a, b) => b.closingSequence - a.closingSequence);
        }
        return list[0] || null;
      },
      create: async ({ data }: any) => {
        const rec = { id: nextId("cls"), ...data };
        cashClosings.push(rec);
        return rec;
      },
      update: async ({ where, data }: any) => {
        const c = cashClosings.find((x) => x.id === where.id);
        if (!c) throw new Error("Closing not found");
        Object.assign(c, data);
        return c;
      },
    },
    _state: { accounts, journalEntries, journalLines, staffMembers, staffPayments, staffSalaryPeriods, cashClosings },
  };
  return tx;
}

describe("Gate A2: Authoritative Accounting, IST Policy, Payroll Accrual & Multi-Shift Cash Closing", () => {
  test("IST date boundaries, FY transition, and month-year normalization", () => {
    assert.strictEqual(toIstDateString("2026-12-21T18:29:59.000Z"), "2026-12-21");
    assert.strictEqual(toIstDateString("2026-12-21T18:30:00.000Z"), "2026-12-22");

    const bounds = getIstDayBoundsUtc("2026-12-21");
    assert.strictEqual(bounds.startUtc.toISOString(), "2026-12-20T18:30:00.000Z");
    assert.strictEqual(bounds.endUtc.toISOString(), "2026-12-21T18:30:00.000Z");

    assert.strictEqual(getIstFiscalYearCode("2026-03-31T18:29:59.000Z"), "2526");
    assert.strictEqual(getIstFiscalYearCode("2026-03-31T18:30:00.000Z"), "2627");

    assert.strictEqual(normalizeMonthYearKey("Dec 2026"), "2026-12");
    assert.strictEqual(normalizeMonthYearKey("12/2026"), "2026-12");
  });

  test("postBalancedJournalEntry enforces exact 2-decimal Debit === Credit (rejects 0.01 diff) and supports immutable reversal", async () => {
    const biz = "biz_a2_jv";
    const tx = createInMemoryAccountingTx(biz);

    await assert.rejects(
      () =>
        postBalancedJournalEntry(tx, biz, {
          description: "Unbalanced voucher",
          lines: [
            { accountCode: "1010", debit: 1000.0, credit: 0 },
            { accountCode: "3010", debit: 0, credit: 1000.01 },
          ],
        }),
      /Double-Entry Accounting Violation/
    );

    const cashBefore = Number(
      tx._state.accounts.find((a: any) => a.code === "1010").currentBalance
    );
    const entry = await postBalancedJournalEntry(tx, biz, {
      description: "Cash sale voucher",
      idempotencyKey: "sale-1",
      lines: [
        { accountCode: "1010", debit: 1500.5, credit: 0 },
        { accountCode: "3010", debit: 0, credit: 1500.5 },
      ],
    });
    assert.match(entry.voucherNumber, /^VCH-\d{4}-0001$/);
    assert.strictEqual(
      Number(tx._state.accounts.find((a: any) => a.code === "1010").currentBalance),
      cashBefore + 1500.5
    );

    // Idempotent replay returns same entry without double increment
    const replay = await postBalancedJournalEntry(tx, biz, {
      description: "Cash sale voucher",
      idempotencyKey: "sale-1",
      lines: [
        { accountCode: "1010", debit: 1500.5, credit: 0 },
        { accountCode: "3010", debit: 0, credit: 1500.5 },
      ],
    });
    assert.strictEqual(replay.id, entry.id);
    assert.strictEqual(
      Number(tx._state.accounts.find((a: any) => a.code === "1010").currentBalance),
      cashBefore + 1500.5
    );

    // Immutable reversal restores balances and rejects duplicate reversal
    const rev = await reverseJournalEntry(tx, biz, entry.id, {
      reason: "Entered wrong amount",
      createdById: "user_owner",
    });
    const persistedEntry = await tx.journalEntry.findFirst({ where: { id: entry.id } });
    assert.strictEqual(persistedEntry.status, "REVERSED");
    assert.strictEqual(persistedEntry.reversedEntryId, rev.id);
    assert.strictEqual(
      Number(tx._state.accounts.find((a: any) => a.code === "1010").currentBalance),
      cashBefore
    );

    await assert.rejects(
      () => reverseJournalEntry(tx, biz, entry.id, { reason: "Second attempt" }),
      /REVERSAL_CONFLICT/
    );
  });

  test("Staff Payroll accrual avoids double-expense across ₹2k advance -> ₹5k part salary -> ₹13k+₹2k settlement", async () => {
    const biz = "biz_a2_staff";
    const tx = createInMemoryAccountingTx(biz);
    tx._state.staffMembers.push({
      id: "stf_1",
      businessId: biz,
      name: "Ramesh Kumar",
      monthlySalary: new Prisma.Decimal("20000.00"),
      advanceBalance: new Prisma.Decimal("0.00"),
      status: "active",
    });

    // Reject 0 / negative advances
    await assert.rejects(
      () => issueStaffAdvanceOrKharcha(tx, biz, { staffId: "stf_1", amount: 0 }),
      /VALIDATION_ERROR/
    );

    // 5 Nov: ₹2,000 advance
    const advRes = await issueStaffAdvanceOrKharcha(tx, biz, {
      staffId: "stf_1",
      amount: 2000,
      category: "ADVANCE",
      paymentMethod: "Cash",
      paymentDate: "2026-11-05T06:00:00Z",
      idempotencyKey: "adv-nov-5",
    });
    assert.strictEqual(Number(advRes.staff.advanceBalance), 2000);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "1070").currentBalance), 2000);

    // Shop Kharcha must NOT inflate employee advance balance
    const kharchaRes = await issueStaffAdvanceOrKharcha(tx, biz, {
      staffId: "stf_1",
      amount: 350,
      category: "KHARCHA",
      paymentMethod: "Cash",
      paymentDate: "2026-11-10T06:00:00Z",
      idempotencyKey: "kharcha-nov-10",
    });
    assert.strictEqual(Number(kharchaRes.staff.advanceBalance), 2000);

    // 15 Nov: ₹5,000 part salary via Bank (triggers single ₹20,000 expense accrual)
    const partRes = await processSalaryPeriodPayout(tx, biz, {
      staffId: "stf_1",
      category: "PART_SALARY",
      netPaid: 5000,
      deductAdvance: 0,
      salaryMonth: "Nov 2026",
      paymentMethod: "Bank",
      paymentDate: "2026-11-15T06:00:00Z",
      idempotencyKey: "part-nov-15",
    });
    assert.strictEqual(partRes.salaryPeriod.status, "PARTIAL");
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "4050").currentBalance), 20000);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "2060").currentBalance), 15000);

    // 30 Nov: Final settlement ₹13,000 Bank + ₹2,000 Advance Recovery
    const finalRes = await processSalaryPeriodPayout(tx, biz, {
      staffId: "stf_1",
      category: "SALARY_SETTLEMENT",
      netPaid: 13000,
      deductAdvance: 2000,
      salaryMonth: "2026-11",
      paymentMethod: "Bank",
      paymentDate: "2026-11-30T06:00:00Z",
      idempotencyKey: "settle-nov-30",
    });
    assert.strictEqual(finalRes.salaryPeriod.status, "SETTLED");
    assert.strictEqual(Number(finalRes.staff.advanceBalance), 0);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "4050").currentBalance), 20000);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "2060").currentBalance), 0);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "1070").currentBalance), 0);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "1020").currentBalance), 250000 - 18000);

    // Duplicate settlement attempt after SETTLED must fail cleanly
    await assert.rejects(
      () =>
        processSalaryPeriodPayout(tx, biz, {
          staffId: "stf_1",
          category: "SALARY_SETTLEMENT",
          netPaid: 1000,
          salaryMonth: "2026-11",
          idempotencyKey: "settle-dup-attempt",
        }),
      /DUPLICATE_SETTLEMENT/
    );

    // Reverse part salary and confirm period re-opens and balances adjust accurately
    await reverseStaffPaymentRecord(tx, biz, {
      paymentId: partRes.payment.id,
      reason: "Test reversal of bank payout",
    });
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "2060").currentBalance), 5000);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "1020").currentBalance), 250000 - 13000);
  });

  test("Multi-shift IST Cash Closing computes continuous window (prev.effectiveEndAt, targetEndAt] and enforces discrepancy approval", async () => {
    const biz = "biz_a2_close";
    const tx = createInMemoryAccountingTx(biz);
    // Initial 1010 = ₹50,000

    // Morning shift 10:00 IST -> 14:00 IST on 2026-12-20 (04:30Z -> 08:30Z): +12,000 sale, -2,000 advance => ₹60,000
    await postBalancedJournalEntry(tx, biz, {
      description: "POS Cash Sale Morning",
      date: new Date("2026-12-20T05:00:00.000Z"),
      lines: [
        { accountCode: "1010", debit: 12000, credit: 0 },
        { accountCode: "3010", debit: 0, credit: 12000 },
      ],
    });
    await postBalancedJournalEntry(tx, biz, {
      description: "Staff Advance Cash Morning",
      date: new Date("2026-12-20T06:30:00.000Z"),
      lines: [
        { accountCode: "1070", debit: 2000, credit: 0 },
        { accountCode: "1010", debit: 0, credit: 2000 },
      ],
    });

    // Variance without supervisor approval must be rejected
    await assert.rejects(
      () =>
        recordDailyCashClosing(tx, biz, {
          shiftLabel: "MORNING",
          targetEndAt: new Date("2026-12-20T08:30:00.000Z"),
          physicalCash: 59700,
        }),
      /DISCREPANCY_APPROVAL_REQUIRED/
    );

    // Morning closing with supervisor approval -> posts ₹300 shortage to 4070 at 08:30Z; 1010 = ₹59,700
    const morningClose = await recordDailyCashClosing(tx, biz, {
      shiftLabel: "MORNING",
      targetEndAt: new Date("2026-12-20T08:30:00.000Z"),
      physicalCash: 59700,
      approvedById: "owner_1",
      varianceReason: "Torn notes shortage",
    });
    assert.strictEqual(morningClose.date, "2026-12-20");
    assert.strictEqual(morningClose.branchScopeKey, "HEAD_OFFICE");
    assert.strictEqual(Number(morningClose.openingCash), 50000);
    assert.strictEqual(Number(morningClose.expectedCash), 60000);
    assert.strictEqual(Number(morningClose.discrepancy), -300);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "1010").currentBalance), 59700);
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "4070").currentBalance), 300);

    // Duplicate MORNING shift lock must fail
    await assert.rejects(
      () =>
        recordDailyCashClosing(tx, biz, {
          shiftLabel: "MORNING",
          targetEndAt: new Date("2026-12-20T09:00:00.000Z"),
          physicalCash: 59700,
        }),
      /CONFLICT_CLOSING/
    );

    // Evening shift (> 08:30Z .. 16:30Z): +10,000 sale => expected = 59,700 + 10,000 = 69,700
    await postBalancedJournalEntry(tx, biz, {
      description: "POS Cash Sale Evening",
      date: new Date("2026-12-20T12:00:00.000Z"),
      lines: [
        { accountCode: "1010", debit: 10000, credit: 0 },
        { accountCode: "3010", debit: 0, credit: 10000 },
      ],
    });

    const eveningSummary = await computeServerCashWindowSummary(tx, biz, {
      shiftLabel: "EVENING",
      targetEndAt: new Date("2026-12-20T16:30:00.000Z"),
    });
    assert.strictEqual(Number(eveningSummary.openingCash), 59700);
    assert.strictEqual(Number(eveningSummary.cashSales), 10000);
    assert.strictEqual(Number(eveningSummary.cashAdvances), 0);
    assert.strictEqual(Number(eveningSummary.expectedCash), 69700);

    const eveningClose = await recordDailyCashClosing(tx, biz, {
      shiftLabel: "EVENING",
      targetEndAt: new Date("2026-12-20T16:30:00.000Z"),
      physicalCash: 69700,
    });
    assert.ok(eveningClose.closingSequence > morningClose.closingSequence);
    assert.strictEqual(Number(eveningClose.discrepancy), 0);

    // Reverse evening closing first, then morning closing (including 4070 variance reversal)
    await reverseDailyCashClosing(tx, biz, {
      closingId: eveningClose.id,
      reversedById: "owner_1",
      reason: "Recount needed",
    });
    await reverseDailyCashClosing(tx, biz, {
      closingId: morningClose.id,
      reversedById: "owner_1",
      reason: "Found missing ₹300 in tray",
    });
    assert.strictEqual(Number(tx._state.accounts.find((a: any) => a.code === "4070").currentBalance), 0);
  });
});
