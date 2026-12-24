import "fake-indexeddb/auto";
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { getIstFiscalYearCode } from "../src/lib/datePolicy";
import {
  STANDARD_COA_ACCOUNTS,
  postBalancedJournalEntry,
  reverseJournalEntry,
  resolveBranchScopeKey,
} from "../src/lib/accounting/journalService";
import {
  computeServerCashWindowSummary,
  recordDailyCashClosing,
  assertNotInLockedCashWindow,
  recordInterBranchCashTransfer,
  getBranchCashReconciliationReport,
} from "../src/lib/accounting/cashClosingService";
import { JewelleryOfflineDatabase } from "../src/lib/offline/db";
import {
  queueInvoiceMutation,
  processOutbox,
  getOutboxItems,
  resumeAuthExpiredOutbox,
  clearBusinessOfflineData,
} from "../src/lib/offline/syncManager";
import { processServerOutboxBatch } from "../src/lib/offline/serverSync";
import { calculateGoldPricing } from "../src/modules/pricing/engine";

function createPhase2MockAccountingTx(businessId = "biz-branch-test") {
  let idSeq = 1;
  const nextId = (p: string) => `${p}-${idSeq++}`;

  const accounts = STANDARD_COA_ACCOUNTS.map((a) => ({
    id: nextId("acc"),
    businessId,
    code: a.code,
    name: a.name,
    type: a.type,
    currentBalance: new Prisma.Decimal(a.openingBalance),
  }));

  const journalEntries: any[] = [];
  const journalLines: any[] = [];
  const cashClosings: any[] = [];
  const sequences = new Map<string, number>();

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
        const val = (sequences.get(key) ?? 0) + 1;
        sequences.set(key, val);
        return {
          id: nextId("seq"),
          businessId: create.businessId,
          sequenceKey: create.sequenceKey,
          lastValue: val,
        };
      },
    },
    account: {
      findMany: async ({ where }: any) =>
        accounts.filter((a) => {
          if (where.businessId && a.businessId !== where.businessId) return false;
          if (where.code?.in && !where.code.in.includes(a.code)) return false;
          return true;
        }),
      findUnique: async ({ where }: any) =>
        where.businessId_code
          ? accounts.find(
              (a) =>
                a.businessId === where.businessId_code.businessId &&
                a.code === where.businessId_code.code
            ) || null
          : accounts.find((a) => a.id === where.id) || null,
      update: async ({ where, data }: any) => {
        const acc = accounts.find((a) => a.id === where.id);
        if (!acc) throw new Error("Account missing");
        if (data.currentBalance !== undefined) {
          acc.currentBalance = applyDecimalOp(acc.currentBalance, data.currentBalance);
        }
        return acc;
      },
    },
    journalEntry: {
      findFirst: async ({ where, include }: any) => {
        const match = journalEntries.find(
          (e) =>
            (!where.id || e.id === where.id) &&
            (!where.businessId || e.businessId === where.businessId) &&
            (!where.idempotencyKey || e.idempotencyKey === where.idempotencyKey)
        );
        if (!match) return null;
        return include?.lines
          ? { ...match, lines: journalLines.filter((l) => l.journalEntryId === match.id) }
          : match;
      },
      create: async ({ data }: any) => {
        const entry = {
          id: nextId("jv"),
          businessId: data.businessId,
          branchId: data.branchId ?? null,
          branchScopeKey: data.branchScopeKey || "HEAD_OFFICE",
          transactionType: data.transactionType ?? null,
          voucherNumber: data.voucherNumber,
          description: data.description,
          date: data.date ? new Date(data.date) : new Date(),
          status: "POSTED",
          idempotencyKey: data.idempotencyKey || null,
          reversedByEntryId: null as string | null,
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
        const e = journalEntries.find((x) => x.id === where.id);
        if (e) Object.assign(e, data);
        return e;
      },
    },
    journalLine: {
      findMany: async ({ where }: any) => {
        const jeFilter = where?.journalEntry || {};
        return journalLines
          .map((l) => ({
            ...l,
            journalEntry: journalEntries.find((e) => e.id === l.journalEntryId),
          }))
          .filter((l) => {
            if (where?.accountId && l.accountId !== where.accountId) return false;
            if (!l.journalEntry) return false;
            if (jeFilter.businessId && l.journalEntry.businessId !== jeFilter.businessId) return false;
            if (jeFilter.branchScopeKey && l.journalEntry.branchScopeKey !== jeFilter.branchScopeKey) return false;
            if (jeFilter.date?.gt && !(l.journalEntry.date > jeFilter.date.gt)) return false;
            if (jeFilter.date?.lte && !(l.journalEntry.date <= jeFilter.date.lte)) return false;
            return true;
          });
      },
    },
    dailyCashClosing: {
      findFirst: async ({ where, orderBy }: any) => {
        let rows = cashClosings.filter((c) => {
          if (where?.businessId && c.businessId !== where.businessId) return false;
          if (where?.branchScopeKey && c.branchScopeKey !== where.branchScopeKey) return false;
          if (where?.istDate && c.istDate !== where.istDate) return false;
          if (where?.shiftLabel && c.shiftLabel !== where.shiftLabel) return false;
          if (where?.status && c.status !== where.status) return false;
          return true;
        });
        if (orderBy?.closingSequence === "desc") {
          rows = rows.sort((a, b) => b.closingSequence - a.closingSequence);
        }
        return rows[0] || null;
      },
      findMany: async ({ where, orderBy, take }: any) => {
        let rows = cashClosings.filter((c) => {
          if (where?.businessId && c.businessId !== where.businessId) return false;
          if (where?.branchScopeKey && c.branchScopeKey !== where.branchScopeKey) return false;
          if (where?.status && c.status !== where.status) return false;
          return true;
        });
        if (orderBy?.closingSequence === "desc") {
          rows = rows.sort((a, b) => b.closingSequence - a.closingSequence);
        }
        return take ? rows.slice(0, take) : rows;
      },
      create: async ({ data }: any) => {
        const dup = cashClosings.find(
          (c) =>
            c.businessId === data.businessId &&
            c.branchScopeKey === data.branchScopeKey &&
            c.istDate === data.istDate &&
            c.shiftLabel === data.shiftLabel &&
            c.status === "ACTIVE"
        );
        if (dup) {
          throw new Error("DUPLICATE_CLOSING: Active closing already exists for shift.");
        }
        const row = { id: nextId("cls"), ...data };
        cashClosings.push(row);
        return row;
      },
    },
    cashClosings,
  };

  return tx;
}

describe("Phase 2A: Branch Accounting, Cash Transfers, Reversals & IST FY Boundaries", () => {
  it("resolves IST FY boundaries precisely across midnight IST (18:30 UTC Mar 31)", () => {
    const beforeMidnightIst = new Date("2026-03-31T18:29:00Z"); // 23:59 IST Mar 31
    const afterMidnightIst = new Date("2026-03-31T18:30:00Z"); // 00:00 IST Apr 1
    assert.equal(getIstFiscalYearCode(beforeMidnightIst), "2526");
    assert.equal(getIstFiscalYearCode(afterMidnightIst), "2627");
  });

  it("isolates cash windows by branch, includes reversals, supports inter-branch transfers & locks backdated edits", async () => {
    const tx = createPhase2MockAccountingTx("biz-multi-branch");
    const t0 = new Date(Date.now() - 120_000);
    const t1 = new Date(Date.now() - 90_000);
    const t2 = new Date(Date.now() - 60_000);
    const t3 = new Date(Date.now() - 30_000);

    // Head office sale ₹15,000 cash + expense ₹2,000 (later reversed!)
    await postBalancedJournalEntry(tx, "biz-multi-branch", {
      voucherPrefix: "INV",
      description: "HO Cash Sale",
      date: t0,
      branchId: null,
      transactionType: "POS_SALE",
      lines: [
        { accountCode: "1010", debit: 15000, credit: 0 },
        { accountCode: "3010", debit: 0, credit: 15000 },
      ],
    });
    const expJv = await postBalancedJournalEntry(tx, "biz-multi-branch", {
      voucherPrefix: "EXP",
      description: "HO Chai Expense",
      date: t1,
      branchId: null,
      transactionType: "EXPENSE",
      lines: [
        { accountCode: "4010", debit: 2000, credit: 0 },
        { accountCode: "1010", debit: 0, credit: 2000 },
      ],
    });
    await reverseJournalEntry(tx, "biz-multi-branch", expJv.id, {
      reason: "Wrong entry",
      date: t2,
      transactionType: "EXPENSE_REVERSAL",
    });

    // Branch MUM-01 independent sale ₹8,000
    await postBalancedJournalEntry(tx, "biz-multi-branch", {
      voucherPrefix: "INV",
      description: "Mumbai Cash Sale",
      date: t0,
      branchId: "BR-MUMBAI",
      transactionType: "POS_SALE",
      lines: [
        { accountCode: "1010", debit: 8000, credit: 0 },
        { accountCode: "3010", debit: 0, credit: 8000 },
      ],
    });

    // Inter-branch cash transfer ₹5,000 from HEAD_OFFICE -> BR-MUMBAI
    await recordInterBranchCashTransfer(tx, "biz-multi-branch", {
      fromBranchId: null,
      toBranchId: "BR-MUMBAI",
      amount: 5000,
      notes: "Vault top-up",
      date: t2,
    });

    const targetEnd = new Date(t3.getTime() + 1000);
    const hoWindow = await computeServerCashWindowSummary(tx, "biz-multi-branch", {
      branchId: null,
      shiftLabel: "MORNING",
      targetEndAt: targetEnd,
    });
    const mumbaiWindow = await computeServerCashWindowSummary(tx, "biz-multi-branch", {
      branchId: "BR-MUMBAI",
      shiftLabel: "MORNING",
      targetEndAt: targetEnd,
    });

    // HO opening is 50000 default + 15000 sale - 2000 exp + 2000 exp reversal - 5000 branch transfer = 60000
    assert.equal(hoWindow.openingCash.toNumber(), 50000);
    assert.equal(hoWindow.cashSales.toNumber(), 15000);
    assert.equal(hoWindow.cashExpenses.toNumber(), 5000); // 2000 - 2000 + 5000 transfer out
    assert.equal(hoWindow.expectedCash.toNumber(), 60000);

    // Mumbai opening is 0 + 8000 sale + 5000 transfer in = 13000
    assert.equal(mumbaiWindow.openingCash.toNumber(), 0);
    assert.equal(mumbaiWindow.cashSales.toNumber(), 13000);
    assert.equal(mumbaiWindow.expectedCash.toNumber(), 13000);

    // Variance without reason/approval is rejected
    await assert.rejects(
      () =>
        recordDailyCashClosing(tx, "biz-multi-branch", {
          branchId: "BR-MUMBAI",
          shiftLabel: "MORNING",
          targetEndAt: targetEnd,
          physicalCash: 12500,
          denominations: { count500: 25, count200: 0, count100: 0, count50: 0, count20: 0, coinsTotal: 0 },
        }),
      /DISCREPANCY_APPROVAL_REQUIRED/
    );

    const mumbaiClosed = await recordDailyCashClosing(tx, "biz-multi-branch", {
      branchId: "BR-MUMBAI",
      shiftLabel: "MORNING",
      targetEndAt: targetEnd,
      physicalCash: 13000,
      denominations: { count500: 26, count200: 0, count100: 0, count50: 0, count20: 0, coinsTotal: 0 },
    });
    assert.equal(Number(mumbaiClosed.discrepancy), 0);

    // Reconcile branch report reflects locked physical cash & next open window cleanly
    const recon = await getBranchCashReconciliationReport(tx, "biz-multi-branch", "BR-MUMBAI");
    assert.equal(recon.branchScopeKey, resolveBranchScopeKey("BR-MUMBAI"));
    assert.equal(recon.lockedClosingCount, 1);
    assert.equal(recon.latestLockedPhysicalCash, 13000);
    assert.equal(recon.cumulativeDiscrepancy, 0);

    // Backdated write before closed window end is blocked
    await assert.rejects(
      () => assertNotInLockedCashWindow(tx, "biz-multi-branch", "BR-MUMBAI", t3),
      /LOCKED_PERIOD_CONFLICT/
    );

    // Second shift (EVENING) starts cleanly with opening = 13000
    const eveningWindow = await computeServerCashWindowSummary(tx, "biz-multi-branch", {
      branchId: "BR-MUMBAI",
      shiftLabel: "EVENING",
      targetEndAt: new Date(targetEnd.getTime() + 5000),
    });
    assert.equal(eveningWindow.openingCash.toNumber(), 13000);
  });
});

describe("Phase 2B: Offline Sync Partitioning, Cross-Tenant Isolation, Auth Expiry & Recovery", () => {
  let db: JewelleryOfflineDatabase;

  beforeEach(async () => {
    db = new JewelleryOfflineDatabase(`Phase2TestDb-${Date.now()}-${Math.random()}`);
    await db.open();
  });

  it("partitions outbox per business, recovers stale SYNCING, handles 401 AUTH_EXPIRED, corrupt JSON & clear", async () => {
    await queueInvoiceMutation(
      {
        businessId: "biz-A",
        customerName: "A Customer",
        customerPhone: "9829000001",
        grandTotal: 10300,
        igstAmount: 300,
        bookingOrderId: "ord-1",
        bookingAdvanceApplied: 1000,
        oldGoldExchange: [{ description: "Old", metal: "gold", netWeight: 1, totalExchangeCredit: 500 }],
        items: [{ description: "Ring", metal: "GOLD", purityKey: "22K", grossWeight: 1, netWeight: 1, itemSubtotal: 10000 }],
      },
      [{ method: "Cash", amount: 8800 }],
      { db, customIdempotencyKey: "shared-uuid-1" }
    );

    await queueInvoiceMutation(
      {
        businessId: "biz-B",
        customerName: "B Customer",
        customerPhone: "9829000002",
        grandTotal: 5150,
        items: [{ description: "Coin", metal: "GOLD", purityKey: "24K", grossWeight: 0.5, netWeight: 0.5, itemSubtotal: 5000 }],
      },
      [{ method: "UPI", amount: 5150 }],
      { db, customIdempotencyKey: "shared-uuid-1" }
    );

    // Inject a stale SYNCING record for biz-A and a corrupt JSON item for biz-A
    const queuedA = await getOutboxItems("QUEUED", db, "biz-A");
    assert.equal(queuedA.length, 1);
    const parsedA = JSON.parse(queuedA[0].payloadJson);
    assert.equal(parsedA.igstAmount, "300");
    assert.equal(parsedA.bookingOrderId, "ord-1");
    assert.equal(parsedA.bookingAdvanceApplied, 1000);
    assert.equal(parsedA.oldGoldExchange.length, 1);

    // Simulate stale SYNCING item (>60s old)
    await db.outbox.update(queuedA[0].id, {
      status: "SYNCING",
      updatedAt: Date.now() - 120_000,
    });

    // 401 expiry pauses biz-A without burning attempts, and NEVER touches biz-B!
    const authFailRes = await processOutbox({
      db,
      businessId: "biz-A",
      fetchFn: async () =>
        new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    });
    assert.equal(authFailRes.authExpired, true);
    assert.equal((await getOutboxItems("AUTH_EXPIRED", db, "biz-A")).length, 1);
    assert.equal((await getOutboxItems("QUEUED", db, "biz-B")).length, 1);

    // Resume after sign-in -> syncs biz-A only
    const resumed = await resumeAuthExpiredOutbox("biz-A", db);
    assert.equal(resumed, 1);

    // Inject corrupt payload row in biz-A
    await db.outbox.put({
      id: "corrupt-1",
      idempotencyKey: "corrupt-key",
      businessId: "biz-A",
      deviceId: "DEV-1",
      mutationType: "CREATE_INVOICE",
      payloadJson: "{invalid-json",
      attempts: 0,
      status: "QUEUED",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    const syncRes = await processOutbox({
      db,
      businessId: "biz-A",
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body || "{}"));
        return new Response(
          JSON.stringify({
            success: true,
            syncedCount: body.mutations.length,
            results: body.mutations.map((m: any) => ({
              idempotencyKey: m.idempotencyKey,
              officialInvoiceNumber: "INV-FY2627-000101",
              status: "SYNCED",
            })),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });
    assert.equal(syncRes.syncedCount, 1);
    assert.equal((await getOutboxItems("FAILED", db, "biz-A")).length, 1); // corrupt item isolated
    assert.equal((await getOutboxItems("QUEUED", db, "biz-B")).length, 1); // biz-B untouched

    // Clear biz-A offline data only -> biz-B remains intact
    await clearBusinessOfflineData("biz-A", db);
    assert.equal((await getOutboxItems(undefined, db, "biz-A")).length, 0);
    assert.equal((await getOutboxItems(undefined, db, "biz-B")).length, 1);
  });

  it("handles cross-tenant identical idempotencyKey cleanly on server outbox without collision", async () => {
    const outboxRows = new Map<string, any>();
    const invoices = new Map<string, any>();
    const seq = new Map<string, number>();

    const mockPrisma: any = {
      businessSubscription: {
        findFirst: async ({ where }: any) => ({
          businessId: where.businessId,
          status: "ACTIVE",
          plan: {
            slug: "growth",
            entitlements: [
              { featureKey: "module.pos", enabled: true, limitValue: null },
              { featureKey: "limit.monthly_invoices", enabled: true, limitValue: 5000 },
            ],
          },
        }),
      },
      entitlementOverride: { findFirst: async () => null },
      offlineOutboxMutation: {
        findUnique: async ({ where }: any) => {
          if (where.businessId_idempotencyKey) {
            return (
              outboxRows.get(
                `${where.businessId_idempotencyKey.businessId}:${where.businessId_idempotencyKey.idempotencyKey}`
              ) || null
            );
          }
          return null;
        },
        create: async ({ data }: any) => {
          outboxRows.set(`${data.businessId}:${data.idempotencyKey}`, data);
          return data;
        },
      },
      $transaction: async (cb: any) =>
        cb({
          businessSubscription: mockPrisma.businessSubscription,
          entitlementOverride: mockPrisma.entitlementOverride,
          businessSequence: {
            upsert: async ({ where, create }: any) => {
              const k = `${where.businessId_sequenceKey.businessId}:${where.businessId_sequenceKey.sequenceKey}`;
              const val = (seq.get(k) ?? 0) + 1;
              seq.set(k, val);
              return { id: k, businessId: create.businessId, sequenceKey: create.sequenceKey, lastValue: val };
            },
          },
          customer: {
            upsert: async ({ create }: any) => ({ id: "cust-1", ...create }),
          },
          invoice: {
            count: async () => 0,
            findFirst: async () => null,
            create: async ({ data }: any) => {
              const r = { id: `inv-${invoices.size + 1}`, ...data };
              invoices.set(r.id, r);
              return r;
            },
          },
          offlineOutboxMutation: {
            create: async ({ data }: any) => {
              outboxRows.set(`${data.businessId}:${data.idempotencyKey}`, data);
              return data;
            },
          },
        }),
    };

    const calc = calculateGoldPricing({
      metal: "gold",
      productName: "22K Chain",
      grossWeight: 5,
      stoneDeduction: 0,
      purityKey: "22K",
      rate24kPer10g: 150000,
      makingType: "percentage",
      makingValue: 10,
    });
    const sub = calc.subtotalBeforeTax.toNumber();
    const gst = Math.round(sub * 0.03);
    const grand = sub + gst;

    const payload = {
      schemaVersion: "1.0",
      type: "RETAIL_GST",
      customerName: "Walk-in",
      customerPhone: "9829012345",
      items: [{ description: "22K Chain", metal: "GOLD", purityKey: "22K", grossWeight: 5, netWeight: 5, itemSubtotal: sub }],
      subtotal: sub,
      taxableAmount: sub,
      cgstAmount: Math.round((gst / 2) * 100) / 100,
      sgstAmount: Math.round((gst / 2) * 100) / 100,
      grandTotal: grand,
      netPayable: grand,
      totalPaid: grand,
      balanceDue: 0,
      payments: [{ method: "Cash", amount: grand }],
    };

    const rA = await processServerOutboxBatch(
      [{ idempotencyKey: "same-offline-key", businessId: "biz-1", payload }],
      { businessId: "biz-1", prismaClient: mockPrisma }
    );
    const rB = await processServerOutboxBatch(
      [{ idempotencyKey: "same-offline-key", businessId: "biz-2", payload }],
      { businessId: "biz-2", prismaClient: mockPrisma }
    );

    assert.equal(rA.syncedCount, 1);
    assert.equal(rB.syncedCount, 1);

    // Lost-response replay on biz-1 returns original number cleanly
    const replayA = await processServerOutboxBatch(
      [{ idempotencyKey: "same-offline-key", businessId: "biz-1", payload }],
      { businessId: "biz-1", prismaClient: mockPrisma }
    );
    assert.equal(replayA.results[0].status, "SYNCED");
    assert.equal(
      replayA.results[0].officialInvoiceNumber,
      rA.results[0].officialInvoiceNumber
    );
  });
});
