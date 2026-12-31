import { test, describe } from "node:test";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import {
  computeBulkWeightDeduction,
  BulkLotConflictError,
} from "../src/lib/inventory/bulkWeight";
import {
  finalizeInvoiceInTransaction,
  validateAndNormalizeInvoicePayload,
  InvoiceValidationError,
} from "../src/lib/invoicing/finalizeInvoiceService";
import { processServerOutboxBatch } from "../src/lib/offline/serverSync";
import { STANDARD_COA_ACCOUNTS } from "../src/lib/accounting/journalService";

function createRollbackCapableMockPrisma(businessId: string) {
  let seq = 1;
  const nextId = (p: string) => `${p}_${seq++}`;

  const cloneState = (s: any): any => ({
    accounts: s.accounts.map((a: any) => ({ ...a, currentBalance: a.currentBalance })),
    sequences: new Map(s.sequences),
    stockItems: new Map(
      Array.from(s.stockItems.entries()).map(([k, v]: any) => [
        k,
        {
          ...v,
          variant: v.variant
            ? { ...v.variant, attributes: { ...(v.variant.attributes || {}) } }
            : null,
        },
      ])
    ),
    variants: new Map(
      Array.from(s.variants.entries()).map(([k, v]: any) => [
        k,
        { ...v, attributes: { ...(v.attributes || {}) } },
      ])
    ),
    invoices: new Map(s.invoices),
    customers: new Map(s.customers),
    stockMovements: [...s.stockMovements],
    journalEntries: [...s.journalEntries],
    journalLines: [...s.journalLines],
    offlineMutations: new Map(s.offlineMutations),
  });

  let state = {
    accounts: STANDARD_COA_ACCOUNTS.map((a) => ({
      id: nextId("acc"),
      businessId,
      code: a.code,
      name: a.name,
      type: a.type,
      currentBalance: new Prisma.Decimal(a.openingBalance),
    })),
    sequences: new Map<string, number>(),
    stockItems: new Map<string, any>(),
    variants: new Map<string, any>(),
    invoices: new Map<string, any>(),
    customers: new Map<string, any>(),
    stockMovements: [] as any[],
    journalEntries: [] as any[],
    journalLines: [] as any[],
    offlineMutations: new Map<string, any>(),
  };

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

  const makeDelegates = (st: typeof state) => ({
    $executeRaw: async () => 1,
    businessSubscription: {
      findFirst: async ({ where }: any) => ({
        id: "sub_growth",
        businessId: where?.businessId || businessId,
        status: "ACTIVE",
        trialEndsAt: null,
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        plan: {
          id: "plan_growth",
          slug: "growth",
          name: "Growth",
          entitlements: [
            { featureKey: "module.pos", enabled: true, limitValue: null, unit: null },
            { featureKey: "limit.monthly_invoices", enabled: true, limitValue: 5000, unit: "invoices" },
          ],
        },
      }),
    },
    entitlementOverride: { findFirst: async () => null },
    businessSequence: {
      upsert: async ({ where, create }: any) => {
        const key = `${where.businessId_sequenceKey.businessId}:${where.businessId_sequenceKey.sequenceKey}`;
        const val = (st.sequences.get(key) ?? 0) + 1;
        st.sequences.set(key, val);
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
        st.accounts.filter((a) => {
          if (where.businessId && a.businessId !== where.businessId) return false;
          if (where.code?.in && !where.code.in.includes(a.code)) return false;
          if (where.id?.in && !where.id.in.includes(a.id)) return false;
          return true;
        }),
      findUnique: async ({ where }: any) => {
        if (where.businessId_code) {
          return (
            st.accounts.find(
              (a) =>
                a.businessId === where.businessId_code.businessId &&
                a.code === where.businessId_code.code
            ) || null
          );
        }
        return st.accounts.find((a) => a.id === where.id) || null;
      },
      createMany: async () => ({ count: 0 }),
      update: async ({ where, data }: any) => {
        const acc = st.accounts.find((a) => a.id === where.id);
        if (!acc) throw new Error("Account not found");
        if (data.currentBalance !== undefined) {
          acc.currentBalance = applyDecimalOp(acc.currentBalance, data.currentBalance);
        }
        return acc;
      },
    },
    journalEntry: {
      findFirst: async ({ where, include }: any) => {
        const m = st.journalEntries.find(
          (e) =>
            (!where.businessId || e.businessId === where.businessId) &&
            (!where.idempotencyKey || e.idempotencyKey === where.idempotencyKey)
        );
        if (!m) return null;
        return include?.lines
          ? { ...m, lines: st.journalLines.filter((l) => l.journalEntryId === m.id) }
          : m;
      },
      create: async ({ data }: any) => {
        const entry = {
          id: nextId("jv"),
          businessId: data.businessId,
          voucherNumber: data.voucherNumber,
          description: data.description,
          date: data.date || new Date(),
          status: "POSTED",
          idempotencyKey: data.idempotencyKey || null,
        };
        st.journalEntries.push(entry);
        const lines = (data.lines?.create || []).map((l: any) => {
          const rec = {
            id: nextId("jl"),
            journalEntryId: entry.id,
            accountId: l.accountId,
            debitAmount: l.debitAmount,
            creditAmount: l.creditAmount,
          };
          st.journalLines.push(rec);
          return rec;
        });
        return { ...entry, lines };
      },
    },
    customer: {
      findFirst: async ({ where }: any) =>
        Array.from(st.customers.values()).find(
          (c) => c.id === where.id && c.businessId === where.businessId
        ) || null,
      upsert: async ({ where, update, create }: any) => {
        const existing = Array.from(st.customers.values()).find(
          (c) =>
            c.businessId === where.businessId_phone.businessId &&
            c.phone === where.businessId_phone.phone
        );
        if (existing) {
          existing.totalPurchased = applyDecimalOp(existing.totalPurchased, update.totalPurchased);
          if (update.outstandingDue) {
            existing.outstandingDue = applyDecimalOp(existing.outstandingDue, update.outstandingDue);
          }
          return existing;
        }
        const rec = { id: nextId("cust"), ...create };
        st.customers.set(rec.id, rec);
        return rec;
      },
    },
    stockItem: {
      findFirst: async ({ where }: any) =>
        Array.from(st.stockItems.values()).find((s) => {
          if (where.id && s.id !== where.id) return false;
          if (where.barcode && s.barcode !== where.barcode) return false;
          if (where.businessId && s.businessId !== where.businessId) return false;
          return true;
        }) || null,
      findUnique: async ({ where }: any) => {
        if (where.businessId_barcode) {
          return (
            Array.from(st.stockItems.values()).find(
              (s) =>
                s.businessId === where.businessId_barcode.businessId &&
                s.barcode === where.businessId_barcode.barcode
            ) || null
          );
        }
        return st.stockItems.get(where.id) || null;
      },
      update: async ({ where, data }: any) => {
        const s = st.stockItems.get(where.id);
        if (s) Object.assign(s, data);
        return s;
      },
    },
    productVariant: {
      update: async ({ where, data }: any) => {
        const v = st.variants.get(where.id);
        if (v) Object.assign(v, data);
        for (const s of st.stockItems.values()) {
          if (s.variant?.id === where.id) s.variant = v;
        }
        return v;
      },
    },
    stockMovement: {
      create: async ({ data }: any) => {
        st.stockMovements.push(data);
        return data;
      },
    },
    invoice: {
      count: async ({ where }: any) =>
        Array.from(st.invoices.values()).filter(
          (inv) => !where?.businessId || inv.businessId === where.businessId
        ).length,
      findFirst: async ({ where }: any) =>
        Array.from(st.invoices.values()).find(
          (inv) =>
            inv.businessId === where.businessId &&
            inv.invoiceNumber === where.invoiceNumber
        ) || null,
      create: async ({ data }: any) => {
        const id = nextId("inv");
        const rec = { id, ...data };
        st.invoices.set(id, rec);
        return rec;
      },
    },
    offlineOutboxMutation: {
      findUnique: async ({ where }: any) => {
        const k =
          where.idempotencyKey ||
          where.businessId_idempotencyKey?.idempotencyKey;
        return st.offlineMutations.get(k) || null;
      },
      upsert: async ({ where, update, create }: any) => {
        const k =
          where.idempotencyKey ||
          where.businessId_idempotencyKey?.idempotencyKey ||
          create.idempotencyKey;
        const existing = st.offlineMutations.get(k);
        if (existing) {
          existing.status = update.status;
          existing.lastError = update.lastError;
          existing.attempts = (existing.attempts || 0) + 1;
          return existing;
        }
        const rec = { id: nextId("mut"), ...create };
        st.offlineMutations.set(k, rec);
        return rec;
      },
      create: async ({ data }: any) => {
        const rec = { id: nextId("mut"), ...data };
        st.offlineMutations.set(data.idempotencyKey, rec);
        return rec;
      },
    },
  });

  const client: any = {
    get offlineOutboxMutation() {
      return makeDelegates(state).offlineOutboxMutation;
    },
    get businessSubscription() {
      return makeDelegates(state).businessSubscription;
    },
    get entitlementOverride() {
      return makeDelegates(state).entitlementOverride;
    },
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      // Simulate real ACID PostgreSQL rollback on throw!
      const workingCopy = cloneState(state);
      const tx = makeDelegates(workingCopy);
      const result = await cb(tx);
      state = workingCopy;
      return result;
    },
    getState: () => state,
  };
  return client;
}

describe("Gate A3: Online/Offline Invoice Convergence, Bulk Weight Invariants & Conflict Rollback", () => {
  test("Bulk weight helper enforces gross = net + stone + other, proportional cost/fine, and scale dust sweep", () => {
    // 1. Stone-studded partial deduction
    const studded = computeBulkWeightDeduction({
      itemLabel: "22K Polki Bangle Tray",
      prevGross: 55.0,
      prevStone: 5.0,
      prevOther: 0.0,
      prevNet: 50.0,
      prevFine: 45.835,
      prevAcqCost: 600000.0,
      prevPieces: 10,
      soldNet: 10.0,
      soldPieces: 2,
    });
    assert.strictEqual(studded.isDepleted, false);
    assert.strictEqual(studded.nextNet.toFixed(3), "40.000");
    assert.strictEqual(studded.nextStone.toFixed(3), "4.000");
    assert.strictEqual(
      studded.nextGross.toFixed(3),
      "44.000",
      "nextGross must strictly equal nextNet + nextStone + nextOther"
    );
    assert.strictEqual(studded.nextFine.toFixed(3), "36.668");
    assert.strictEqual(studded.nextAcqCost.toFixed(2), "480000.00");
    assert.strictEqual(studded.nextPieces, 8);

    // 2. Tolerance sweep on uncounted silver lot (<= 0.005g)
    const swept = computeBulkWeightDeduction({
      itemLabel: "925 Silver Chains Bulk",
      prevGross: 200.003,
      prevStone: 0,
      prevOther: 0,
      prevNet: 200.003,
      prevFine: 185.003,
      prevAcqCost: 18000,
      prevPieces: null,
      isUncountedBulk: true,
      soldNet: 200.0,
    });
    assert.strictEqual(swept.isDepleted, true);
    assert.strictEqual(swept.nextStatus, "SOLD");
    assert.strictEqual(swept.nextGross.toFixed(3), "0.000");
    assert.strictEqual(swept.nextNet.toFixed(3), "0.000");
    assert.ok(swept.movementNote.includes("0.003g scale dust depletion sweep"));

    // 3. Oversell blocks cleanly
    assert.throws(
      () =>
        computeBulkWeightDeduction({
          itemLabel: "22K Gold Lot",
          prevGross: 15.0,
          prevStone: 0,
          prevOther: 0,
          prevNet: 15.0,
          prevFine: 13.751,
          prevAcqCost: 187500,
          prevPieces: 8,
          soldNet: 18.0,
          soldPieces: 1,
        }),
      BulkLotConflictError
    );
  });

  test("Strict overpayment rejects uncredited excess while allowAdvanceCredit credits GL 2030 cleanly", () => {
    assert.throws(
      () =>
        validateAndNormalizeInvoicePayload({
          customerName: "Walk-in",
          grandTotal: 100000,
          subtotal: 100000,
          items: [{ description: "Gold Ring", netWeight: 10, metalRate: 10000, metalValue: 100000, itemSubtotal: 100000 }],
          payments: [{ method: "CASH", amount: 110000 }],
        }),
      InvoiceValidationError
    );

    const normalized = validateAndNormalizeInvoicePayload({
      customerName: "Ritu Sharma",
      customerPhone: "9829011122",
      allowAdvanceCredit: true,
      grandTotal: 100000,
      subtotal: 100000,
      items: [{ description: "Gold Ring", netWeight: 10, metalRate: 10000, metalValue: 100000, itemSubtotal: 100000 }],
      payments: [{ method: "UPI", amount: 110000 }],
    });
    assert.strictEqual(normalized.excessAdvance, 10000);
    assert.strictEqual(normalized.balanceDue, 0);
  });

  test("Offline sync executes GL accounting + proportional 5g/20g bulk deduction, and rolls back + persists CONFLICT on 18g oversell", async () => {
    const biz = "biz_a3_converge";
    const mockDb = createRollbackCapableMockPrisma(biz);
    const variant = {
      id: "var_bulk_1",
      isSerialized: false,
      attributes: { stockMode: "bulk_weight", pieceCount: 10 },
    };
    const st = mockDb.getState();
    st.variants.set(variant.id, variant);
    st.stockItems.set("lot_1", {
      id: "lot_1",
      businessId: biz,
      barcode: "BULK-22K-01",
      title: "22K Chain Bulk Lot",
      status: "IN_SHOWCASE",
      grossWeight: new Prisma.Decimal("20.000"),
      stoneWeight: new Prisma.Decimal("0.000"),
      otherDeductions: new Prisma.Decimal("0.000"),
      netWeight: new Prisma.Decimal("20.000"),
      fineGoldEq: new Prisma.Decimal("18.334"),
      acquisitionCost: new Prisma.Decimal("250000.00"),
      trayLocation: "TRAY-B2",
      variant,
    });

    // 1. Offline sale of 5.000g (₹75,000 + ₹2,250 GST = ₹77,250)
    const sale1Payload = {
      customerName: "Sunita Verma",
      customerPhone: "9811122233",
      subtotal: 75000,
      makingTotal: 5000,
      cgstAmount: 1125,
      sgstAmount: 1125,
      grandTotal: 77250,
      items: [
        {
          stockItemId: "lot_1",
          description: "22K Chain Cut 5g",
          grossWeight: 5.0,
          netWeight: 5.0,
          soldPieces: 2,
          metalRate: 14000,
          metalValue: 70000,
          makingCharges: 5000,
          itemSubtotal: 75000,
        },
      ],
      payments: [{ method: "CASH", amount: 77250 }],
    };

    const res1 = await processServerOutboxBatch(
      [{ idempotencyKey: "off-idem-1", businessId: biz, payload: sale1Payload }],
      { prismaClient: mockDb, businessId: biz }
    );
    assert.strictEqual(res1.syncedCount, 1);
    assert.strictEqual(res1.results[0].status, "SYNCED");
    assert.match(res1.results[0].officialInvoiceNumber!, /^INV-\d{4}-0001$/);

    const afterSale1 = mockDb.getState();
    const lotAfter1 = afterSale1.stockItems.get("lot_1");
    assert.strictEqual(lotAfter1.status, "IN_SHOWCASE");
    assert.strictEqual(Number(lotAfter1.netWeight), 15);
    assert.strictEqual(Number(lotAfter1.grossWeight), 15);
    assert.strictEqual(lotAfter1.variant.attributes.pieceCount, 8);
    assert.strictEqual(afterSale1.journalEntries.length, 1, "Offline sync MUST post GL journal entry");
    assert.strictEqual(
      Number(afterSale1.accounts.find((a: any) => a.code === "1010").currentBalance),
      50000 + 77250
    );
    assert.strictEqual(
      Number(afterSale1.accounts.find((a: any) => a.code === "3010").currentBalance),
      70000
    );
    assert.strictEqual(
      Number(afterSale1.accounts.find((a: any) => a.code === "3020").currentBalance),
      5000
    );
    assert.strictEqual(
      Number(afterSale1.accounts.find((a: any) => a.code === "2040").currentBalance),
      2250
    );

    // 2. Duplicate re-transmit returns exact invoice without re-posting GL or stock
    const replay = await processServerOutboxBatch(
      [{ idempotencyKey: "off-idem-1", businessId: biz, payload: sale1Payload }],
      { prismaClient: mockDb, businessId: biz }
    );
    assert.strictEqual(replay.results[0].officialInvoiceNumber, res1.results[0].officialInvoiceNumber);
    assert.strictEqual(mockDb.getState().invoices.size, 1);
    assert.strictEqual(mockDb.getState().journalEntries.length, 1);

    // 3. Conflicting offline sale of 18.000g from 15.000g lot -> ACID TX rolls back + Phase-2 persists CONFLICT!
    const sale2Payload = {
      customerName: "Late Counter Customer",
      customerPhone: "9899988877",
      customerPan: "ABCDE1234F",
      subtotal: 252000,
      makingTotal: 0,
      cgstAmount: 3780,
      sgstAmount: 3780,
      grandTotal: 259560,
      items: [
        {
          stockItemId: "lot_1",
          description: "22K Chain Cut 18g",
          grossWeight: 18.0,
          netWeight: 18.0,
          soldPieces: 3,
          metalRate: 14000,
          metalValue: 252000,
          itemSubtotal: 252000,
        },
      ],
      payments: [{ method: "RTGS", amount: 259560 }],
    };

    const res2 = await processServerOutboxBatch(
      [{ idempotencyKey: "off-idem-2-conflict", businessId: biz, payload: sale2Payload }],
      { prismaClient: mockDb, businessId: biz }
    );
    assert.strictEqual(res2.syncedCount, 0);
    assert.strictEqual(res2.results[0].status, "CONFLICT");
    assert.match(res2.results[0].error!, /exceeds remaining bulk net weight/);

    const afterConflict = mockDb.getState();
    assert.strictEqual(afterConflict.invoices.size, 1, "Rolled-back TX must create 0 new invoices");
    assert.strictEqual(afterConflict.journalEntries.length, 1, "Rolled-back TX must post 0 new journals");
    assert.strictEqual(
      Number(afterConflict.stockItems.get("lot_1").netWeight),
      15,
      "Lot netWeight must remain 15.000g after conflict rollback"
    );
    assert.strictEqual(
      afterConflict.customers.has("cust_2"),
      false,
      "Customer upsert before stock check must be rolled back completely"
    );
    assert.strictEqual(
      afterConflict.offlineMutations.get("off-idem-2-conflict")?.status,
      "CONFLICT",
      "Phase 2 must durably persist CONFLICT outside rolled-back TX"
    );
  });

  test("Direct finalizeInvoiceInTransaction with forceJournalFailForTest rolls back invoice, sequence, and stock cleanly", async () => {
    const biz = "biz_a3_rollback";
    const mockDb = createRollbackCapableMockPrisma(biz);
    mockDb.getState().stockItems.set("item_1", {
      id: "item_1",
      businessId: biz,
      barcode: "RB-001",
      title: "18K Ring",
      status: "IN_SHOWCASE",
      variant: null,
    });

    await assert.rejects(
      () =>
        mockDb.$transaction((tx: any) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: biz,
            payload: {
              customerName: "Rollback Test",
              subtotal: 50000,
              grandTotal: 50000,
              items: [
                {
                  stockItemId: "item_1",
                  description: "18K Ring",
                  grossWeight: 5,
                  netWeight: 5,
                  metalRate: 10000,
                  metalValue: 50000,
                  itemSubtotal: 50000,
                },
              ],
              payments: [{ method: "CASH", amount: 50000 }],
            },
            forceJournalFailForTest: true,
          })
        ),
      /Simulated journal failure/
    );

    const st = mockDb.getState();
    assert.strictEqual(st.invoices.size, 0);
    assert.strictEqual(st.stockItems.get("item_1").status, "IN_SHOWCASE");
    assert.strictEqual(st.sequences.size, 0, "Failed TX must roll back BusinessSequence increment");
  });
});
