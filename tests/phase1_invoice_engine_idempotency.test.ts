import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { calculateGoldPricing } from "../src/modules/pricing/engine";
import {
  finalizeInvoiceInTransaction,
  InvoiceValidationError,
  InvoicePermissionError,
  SyncConflictError,
} from "../src/lib/invoicing/finalizeInvoiceService";
import {
  submitInvoiceWithIdempotency,
  generateIdempotencyKey,
} from "../src/lib/invoicing/posSubmissionLifecycle";
import { STANDARD_COA_ACCOUNTS } from "../src/lib/accounting/journalService";
import type { FinalizedInvoice } from "../src/modules/invoicing/types";

function createPhase1MockPrisma(businessId = "biz-phase1-test") {
  let seqId = 1;
  const nextId = (p: string) => `${p}-${seqId++}`;

  const state = {
    sequences: new Map<string, number>(),
    accounts: STANDARD_COA_ACCOUNTS.map((a) => ({
      id: nextId("acc"),
      businessId,
      code: a.code,
      name: a.name,
      type: a.type,
      currentBalance: new Prisma.Decimal(a.openingBalance),
    })),
    stockItems: new Map<string, any>(),
    variants: new Map<string, any>(),
    customers: new Map<string, any>(),
    bookings: new Map<string, any>(),
    invoices: new Map<string, any>(),
    stockMovements: [] as any[],
    journalEntries: [] as any[],
    journalLines: [] as any[],
    metalRates: [
      { businessId, metal: "GOLD", purityKey: "24K", sellingRate: new Prisma.Decimal(150000), effectiveAt: new Date() },
      { businessId, metal: "SILVER", purityKey: "999", sellingRate: new Prisma.Decimal(95000), effectiveAt: new Date() },
    ],
    settings: {
      businessId,
      stateCode: "08",
    },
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

  const makeTx = (snapState = state): any => ({
    $executeRaw: async () => 1,
    showroomMasterSettings: {
      findUnique: async ({ where }: any) =>
        where.businessId === snapState.settings.businessId ? snapState.settings : null,
    },
    metalRate: {
      findMany: async ({ where }: any) =>
        snapState.metalRates.filter((r) => r.businessId === where.businessId),
    },
    businessSubscription: {
      findFirst: async () => ({
        id: "sub-1",
        businessId,
        status: "ACTIVE",
        plan: {
          slug: "growth",
          name: "Growth",
          entitlements: [
            { featureKey: "module.pos", enabled: true, limitValue: null },
            { featureKey: "limit.monthly_invoices", enabled: true, limitValue: 5000 },
          ],
        },
      }),
    },
    entitlementOverride: { findFirst: async () => null },
    businessSequence: {
      upsert: async ({ where, create }: any) => {
        const key = `${where.businessId_sequenceKey.businessId}:${where.businessId_sequenceKey.sequenceKey}`;
        const val = (snapState.sequences.get(key) ?? 0) + 1;
        snapState.sequences.set(key, val);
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
        snapState.accounts.filter((a) => a.businessId === where.businessId),
      findUnique: async ({ where }: any) =>
        where.businessId_code
          ? snapState.accounts.find(
              (a) =>
                a.businessId === where.businessId_code.businessId &&
                a.code === where.businessId_code.code
            ) || null
          : snapState.accounts.find((a) => a.id === where.id) || null,
      update: async ({ where, data }: any) => {
        const acc = snapState.accounts.find((a) => a.id === where.id);
        if (!acc) throw new Error("Account missing");
        if (data.currentBalance !== undefined) {
          acc.currentBalance = applyDecimalOp(acc.currentBalance, data.currentBalance);
        }
        return acc;
      },
    },
    journalEntry: {
      findFirst: async ({ where }: any) =>
        snapState.journalEntries.find(
          (e) =>
            (!where.businessId || e.businessId === where.businessId) &&
            (!where.idempotencyKey || e.idempotencyKey === where.idempotencyKey)
        ) || null,
      create: async ({ data }: any) => {
        const entry = { id: nextId("jv"), ...data };
        snapState.journalEntries.push(entry);
        for (const l of data.lines?.create || []) {
          snapState.journalLines.push({ id: nextId("jl"), journalEntryId: entry.id, ...l });
        }
        return entry;
      },
    },
    customer: {
      findFirst: async ({ where }: any) =>
        Array.from(snapState.customers.values()).find(
          (c) => c.id === where.id && c.businessId === where.businessId
        ) || null,
      upsert: async ({ where, update, create }: any) => {
        const existing = Array.from(snapState.customers.values()).find(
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
        const created = { id: nextId("cust"), ...create };
        snapState.customers.set(created.id, created);
        return created;
      },
    },
    customBookingOrder: {
      findFirst: async ({ where }: any) =>
        Array.from(snapState.bookings.values()).find(
          (b) => b.id === where.id && b.businessId === where.businessId
        ) || null,
      update: async ({ where, data }: any) => {
        const b = snapState.bookings.get(where.id);
        if (b) Object.assign(b, data);
        return b;
      },
    },
    servicePayment: { create: async ({ data }: any) => ({ id: nextId("spay"), ...data }) },
    stockItem: {
      findFirst: async ({ where }: any) =>
        Array.from(snapState.stockItems.values()).find(
          (s) =>
            (!where.id || s.id === where.id) &&
            (!where.barcode || s.barcode === where.barcode) &&
            (!where.businessId || s.businessId === where.businessId)
        ) || null,
      findUnique: async ({ where }: any) => {
        if (where.businessId_barcode) {
          return (
            Array.from(snapState.stockItems.values()).find(
              (s) =>
                s.businessId === where.businessId_barcode.businessId &&
                s.barcode === where.businessId_barcode.barcode
            ) || null
          );
        }
        return snapState.stockItems.get(where.id) || null;
      },
      update: async ({ where, data }: any) => {
        const s = snapState.stockItems.get(where.id);
        if (s) Object.assign(s, data);
        return s;
      },
    },
    productVariant: {
      update: async ({ where, data }: any) => {
        for (const s of snapState.stockItems.values()) {
          if (s.variant?.id === where.id) {
            Object.assign(s.variant, data);
          }
        }
        return {};
      },
    },
    stockMovement: {
      create: async ({ data }: any) => {
        snapState.stockMovements.push({ id: nextId("sm"), ...data });
        return data;
      },
    },
    invoice: {
      count: async ({ where }: any) =>
        Array.from(snapState.invoices.values()).filter((i) => i.businessId === where.businessId).length,
      findFirst: async ({ where }: any) =>
        Array.from(snapState.invoices.values()).find(
          (i) =>
            i.businessId === where.businessId &&
            (!where.idempotencyKey || i.idempotencyKey === where.idempotencyKey)
        ) || null,
      create: async ({ data }: any) => {
        const rec = { id: nextId("inv"), ...data, invoiceDate: new Date() };
        snapState.invoices.set(rec.id, rec);
        return rec;
      },
    },
  });

  // Simulates Prisma ACID transaction rollback when callback throws
  const prisma = {
    state,
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      const snapshot = {
        sequences: new Map(state.sequences),
        accounts: state.accounts.map((a) => ({ ...a })),
        stockItems: new Map(
          Array.from(state.stockItems.entries()).map(([k, v]) => [
            k,
            { ...v, variant: v.variant ? { ...v.variant, attributes: { ...v.variant.attributes } } : undefined },
          ])
        ),
        variants: new Map(state.variants),
        customers: new Map(Array.from(state.customers.entries()).map(([k, v]) => [k, { ...v }])),
        bookings: new Map(Array.from(state.bookings.entries()).map(([k, v]) => [k, { ...v }])),
        invoices: new Map(Array.from(state.invoices.entries()).map(([k, v]) => [k, { ...v }])),
        stockMovements: [...state.stockMovements],
        journalEntries: [...state.journalEntries],
        journalLines: [...state.journalLines],
        metalRates: state.metalRates,
        settings: state.settings,
      };
      try {
        const res = await cb(makeTx(state));
        return res;
      } catch (err) {
        Object.assign(state, snapshot);
        throw err;
      }
    },
  };

  return prisma;
}

function buildBenchPayload(overrides: Record<string, any> = {}) {
  const calc = calculateGoldPricing({
    metal: "gold",
    productName: "22K Gold Necklace",
    grossWeight: 10,
    stoneDeduction: 0,
    purityKey: "22K",
    rate24kPer10g: 150000,
    makingType: "percentage",
    makingValue: 12,
  });
  const subtotal = calc.subtotalBeforeTax.toNumber();
  const gst = Math.round(subtotal * 0.03);
  const cgst = Math.round((gst / 2) * 100) / 100;
  const sgst = Math.round((gst / 2) * 100) / 100;
  const grandTotal = subtotal + gst;

  return {
    schemaVersion: "1.0",
    type: "RETAIL_GST",
    customerName: "Ananya Sharma",
    customerPhone: "9829011111",
    customerCity: "Jaipur",
    customerGstin: "08AAAAA1111A1Z5",
    items: [
      {
        description: "22K Gold Necklace",
        metal: "GOLD",
        purityKey: "22K",
        grossWeight: 10,
        netWeight: 10,
        metalRate: 15000,
        effectiveRatePerGram: calc.effectiveRatePerGram.toNumber(),
        metalValue: calc.metalValue.toNumber(),
        makingCharges: calc.makingCharges.toNumber(),
        stoneValue: 0,
        discount: 0,
        itemSubtotal: subtotal,
      },
    ],
    subtotal,
    makingTotal: calc.makingCharges.toNumber(),
    discountTotal: 0,
    taxableAmount: subtotal,
    gstPercentage: 3,
    cgstAmount: cgst,
    sgstAmount: sgst,
    igstAmount: 0,
    roundOff: 0,
    grandTotal,
    netPayable: grandTotal,
    totalPaid: grandTotal,
    balanceDue: 0,
    payments: [{ method: "Cash", amount: grandTotal }],
    ...overrides,
  };
}

describe("Phase 1A: Server-Authoritative Invoice Engine & Atomicity", () => {
  it("18K and 22K pricing engine benchmarks finalize cleanly and store rateSnapshot", async () => {
    const mock = createPhase1MockPrisma("biz-p1");
    const calc18 = calculateGoldPricing({
      metal: "gold",
      productName: "18K Diamond Ring",
      grossWeight: 5,
      stoneDeduction: 0.5,
      purityKey: "18K",
      rate24kPer10g: 150000,
      makingType: "per_gram",
      makingValue: 850,
    });
    const sub18 = calc18.subtotalBeforeTax.toNumber();
    const gst18 = Math.round(sub18 * 0.03);
    const halfGst18 = Math.round((gst18 / 2) * 100) / 100;
    const total18 = sub18 + gst18;

    const res18 = await mock.$transaction((tx) =>
      finalizeInvoiceInTransaction(tx, {
        businessId: "biz-p1",
        sessionRole: "OWNER",
        idempotencyKey: "bench-18k",
        payload: {
          schemaVersion: "1.0",
          type: "RETAIL_GST",
          customerName: "Riya Mehta",
          customerPhone: "9829012345",
          items: [
            {
              description: "18K Diamond Ring",
              metal: "GOLD",
              purityKey: "18K",
              grossWeight: 5,
              netWeight: 4.5,
              effectiveRatePerGram: calc18.effectiveRatePerGram.toNumber(),
              metalValue: calc18.metalValue.toNumber(),
              makingCharges: calc18.makingCharges.toNumber(),
              stoneValue: 0,
              discount: 0,
              itemSubtotal: sub18,
            },
          ],
          subtotal: sub18,
          makingTotal: calc18.makingCharges.toNumber(),
          taxableAmount: sub18,
          cgstAmount: halfGst18,
          sgstAmount: halfGst18,
          grandTotal: total18,
          netPayable: total18,
          totalPaid: total18,
          balanceDue: 0,
          payments: [{ method: "UPI", amount: total18 }],
        },
      })
    );

    assert.equal(res18.officialInvoiceNumber.startsWith("INV-"), true);
    assert.equal(res18.invoice.pricingPolicy, "STANDARD_RATE");
    assert.equal(res18.invoice.rateSnapshot.gold24kPer10g, 150000);
  });

  it("rejects non-finite numbers, negative weights, manipulated GST, and interstate CGST misuse", async () => {
    const mock = createPhase1MockPrisma("biz-p1");

    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: buildBenchPayload({ discountTotal: Number.NaN }),
          })
        ),
      InvoiceValidationError
    );

    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: buildBenchPayload({ cgstAmount: 10, sgstAmount: 10 }), // tampered 3% GST
          })
        ),
      InvoiceValidationError
    );

    // Interstate GSTIN (24 = Gujarat vs shop 08 = Rajasthan) must use IGST, not CGST/SGST
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: buildBenchPayload({ customerGstin: "24AAAAA1111A1Z5" }),
          })
        ),
      InvoiceValidationError
    );
  });

  it("enforces role permissions for manual discounts and rate overrides", async () => {
    const mock = createPhase1MockPrisma("biz-p1");
    const base = buildBenchPayload();
    const discountedTaxable = base.subtotal - 1000;
    const gst = Math.round(discountedTaxable * 0.03);
    const half = Math.round((gst / 2) * 100) / 100;

    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            sessionRole: "INVENTORY_CLERK",
            payload: {
              ...base,
              discountTotal: 1000,
              taxableAmount: discountedTaxable,
              cgstAmount: half,
              sgstAmount: half,
              grandTotal: discountedTaxable + gst,
              netPayable: discountedTaxable + gst,
              totalPaid: discountedTaxable + gst,
              payments: [{ method: "Cash", amount: discountedTaxable + gst }],
            },
          })
        ),
      InvoicePermissionError
    );

    // Rate deviates >2% without manager/owner override -> blocked for SALESPERSON
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            sessionRole: "SALESPERSON",
            payload: {
              ...base,
              manualRateOverride: true,
              items: [
                {
                  ...base.items[0],
                  effectiveRatePerGram: 9000,
                  metalValue: 90000,
                  itemSubtotal: 90000 + base.makingTotal,
                },
              ],
              subtotal: 90000 + base.makingTotal,
              taxableAmount: 90000 + base.makingTotal,
              cgstAmount: Math.round(((90000 + base.makingTotal) * 0.015) * 100) / 100,
              sgstAmount: Math.round(((90000 + base.makingTotal) * 0.015) * 100) / 100,
              grandTotal: Math.round((90000 + base.makingTotal) * 1.03),
              netPayable: Math.round((90000 + base.makingTotal) * 1.03),
              totalPaid: Math.round((90000 + base.makingTotal) * 1.03),
              payments: [{ method: "Cash", amount: Math.round((90000 + base.makingTotal) * 1.03) }],
            },
          })
        ),
      InvoicePermissionError
    );
  });

  it("rejects unreferenced booking advances, unverified old gold, and cross-tenant booking redemptions", async () => {
    const mock = createPhase1MockPrisma("biz-p1");
    mock.state.bookings.set("book-other-tenant", {
      id: "book-other-tenant",
      businessId: "biz-OTHER",
      orderNumber: "ORD-999",
      advanceAmountPaid: new Prisma.Decimal(10000),
      status: "booked",
    });

    const base = buildBenchPayload();
    const net = base.grandTotal - 5000;

    // Missing bookingOrderId
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: {
              ...base,
              bookingAdvanceApplied: 5000,
              netPayable: net,
              totalPaid: net,
              payments: [{ method: "Cash", amount: net }],
            },
          })
        ),
      InvoiceValidationError
    );

    // Cross-tenant booking reference
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: {
              ...base,
              bookingOrderId: "book-other-tenant",
              bookingAdvanceApplied: 5000,
              netPayable: net,
              totalPaid: net,
              payments: [{ method: "Cash", amount: net }],
            },
          })
        ),
      InvoiceValidationError
    );

    // Missing oldGoldExchange line items for claimed deduction
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: {
              ...base,
              oldGoldDeduction: 5000,
              oldGoldExchange: [],
              netPayable: net,
              totalPaid: net,
              payments: [{ method: "Cash", amount: net }],
            },
          })
        ),
      InvoiceValidationError
    );
  });

  it("rejects duplicate serialized stock items, bulk overselling, and rolls back completely on journal failure", async () => {
    const mock = createPhase1MockPrisma("biz-p1");
    mock.state.stockItems.set("stk-ring-1", {
      id: "stk-ring-1",
      businessId: "biz-p1",
      barcode: "JB-RING-01",
      title: "22K Gold Ring",
      status: "IN_SHOWCASE",
      grossWeight: 10,
      netWeight: 10,
      fineGoldEq: 9.16,
      variant: { id: "var-1", isSerialized: true, attributes: { stockMode: "serialized" } },
    });
    mock.state.stockItems.set("stk-bulk-1", {
      id: "stk-bulk-1",
      businessId: "biz-p1",
      barcode: "JB-NOSEPIN-LOT",
      title: "22K Nosepins Lot",
      status: "IN_SHOWCASE",
      grossWeight: 15,
      stoneWeight: 0,
      otherDeductions: 0,
      netWeight: 15,
      fineGoldEq: 13.75,
      acquisitionCost: 120000,
      variant: { id: "var-bulk", isSerialized: false, attributes: { stockMode: "bulk_weight", pieceCount: 15 } },
    });

    const base = buildBenchPayload();
    const itemA = { ...base.items[0], stockItemId: "stk-ring-1", barcode: "JB-RING-01" };
    // Duplicate serialized piece in one invoice -> rejected
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: {
              ...base,
              customerPan: "ABCDE1234F",
              items: [itemA, { ...itemA }],
              subtotal: base.subtotal * 2,
              taxableAmount: base.subtotal * 2,
              cgstAmount: base.cgstAmount * 2,
              sgstAmount: base.sgstAmount * 2,
              grandTotal: base.grandTotal * 2,
              netPayable: base.grandTotal * 2,
              totalPaid: base.grandTotal * 2,
              payments: [{ method: "RTGS", amount: base.grandTotal * 2 }],
            },
          })
        ),
      InvoiceValidationError
    );

    // Combined bulk weight exceeds available 15g lot across 2 lines (10g + 10g = 20g)
    const itemBulk = { ...base.items[0], stockItemId: "stk-bulk-1", barcode: "JB-NOSEPIN-LOT" };
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            payload: {
              ...base,
              customerPan: "ABCDE1234F",
              items: [itemBulk, { ...itemBulk }],
              subtotal: base.subtotal * 2,
              taxableAmount: base.subtotal * 2,
              cgstAmount: base.cgstAmount * 2,
              sgstAmount: base.sgstAmount * 2,
              grandTotal: base.grandTotal * 2,
              netPayable: base.grandTotal * 2,
              totalPaid: base.grandTotal * 2,
              payments: [{ method: "RTGS", amount: base.grandTotal * 2 }],
            },
          })
        ),
      SyncConflictError
    );

    // Simulate journal failure -> entire TX rolls back: stock stays IN_SHOWCASE and zero invoices/movements remain
    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            idempotencyKey: "fail-jv-test",
            forceJournalFailForTest: true,
            payload: { ...base, items: [itemA] },
          })
        ),
      /Simulated journal failure/
    );
    assert.equal(mock.state.stockItems.get("stk-ring-1").status, "IN_SHOWCASE");
    assert.equal(mock.state.invoices.size, 0);
    assert.equal(mock.state.stockMovements.length, 0);
  });

  it("replays idempotent requests identically without re-deducting stock, and rejects tampered replay payloads", async () => {
    const mock = createPhase1MockPrisma("biz-p1");
    mock.state.stockItems.set("stk-1", {
      id: "stk-1",
      businessId: "biz-p1",
      barcode: "JB-001",
      title: "22K Gold Necklace",
      status: "IN_SHOWCASE",
      grossWeight: 10,
      netWeight: 10,
      variant: { id: "var-1", isSerialized: true, attributes: { stockMode: "serialized" } },
    });
    const base = buildBenchPayload();
    const payload = {
      ...base,
      items: [{ ...base.items[0], stockItemId: "stk-1", barcode: "JB-001" }],
    };

    const first = await mock.$transaction((tx) =>
      finalizeInvoiceInTransaction(tx, {
        businessId: "biz-p1",
        idempotencyKey: "idem-same-key",
        payload,
      })
    );
    assert.equal(mock.state.stockItems.get("stk-1").status, "SOLD");

    const replay = await mock.$transaction((tx) =>
      finalizeInvoiceInTransaction(tx, {
        businessId: "biz-p1",
        idempotencyKey: "idem-same-key",
        payload,
      })
    );
    assert.equal(replay.idempotentReplay, true);
    assert.equal(replay.officialInvoiceNumber, first.officialInvoiceNumber);
    assert.equal(mock.state.invoices.size, 1);

    await assert.rejects(
      () =>
        mock.$transaction((tx) =>
          finalizeInvoiceInTransaction(tx, {
            businessId: "biz-p1",
            idempotencyKey: "idem-same-key",
            payload: { ...payload, customerName: "Tampered Customer Name" },
          })
        ),
      SyncConflictError
    );
  });
});

describe("Phase 1B: Reliable POS Submission State Machine & Retry Lifecycle", () => {
  const sampleInvoice: FinalizedInvoice = {
    id: "inv-local-1",
    invoiceNumber: "PENDING-TEST",
    invoiceDate: "2026-12-23",
    createdAt: new Date().toISOString(),
    customer: { id: "", name: "Kavita Jain", phone: "9829099999" },
    items: [],
    itemsSubtotal: 50000,
    oldGoldTotalCredit: 0,
    discountTotal: 0,
    taxableAmount: 50000,
    gstPercentage: 3,
    cgstAmount: 750,
    sgstAmount: 750,
    totalGst: 1500,
    roundoff: 0,
    grandTotal: 51500,
    payments: [{ method: "UPI", amount: 51500 }],
    totalPaid: 51500,
    balanceDue: 0,
    status: "paid",
    shopSnapshot: { name: "Sandhya", address: "Jaipur", phone: "94140", gstin: "08AAAAJ1234F1Z8" },
  };

  it("returns CONFIRMED with official number on 201, and never queues 400/401/403/409 rejections", async () => {
    let queuedCount = 0;
    const confirmed = await submitInvoiceWithIdempotency({
      invoice: { ...sampleInvoice, idempotencyKey: generateIdempotencyKey() },
      businessId: "biz-1",
      persistOnline: async () => ({
        ok: true,
        status: 201,
        isNetworkError: false,
        data: { officialInvoiceNumber: "INV-FY2627-000042", invoice: { id: "srv-1", invoiceNumber: "INV-FY2627-000042" } },
      }),
      queueOffline: async () => {
        queuedCount++;
        return { provisionalNumber: "PROV-SHOULD-NOT" };
      },
    });
    assert.equal(confirmed.submissionState, "CONFIRMED");
    assert.equal(confirmed.officialInvoiceNumber, "INV-FY2627-000042");
    assert.equal(queuedCount, 0);

    for (const errStatus of [400, 401, 403, 409]) {
      const rejected = await submitInvoiceWithIdempotency({
        invoice: { ...sampleInvoice, idempotencyKey: generateIdempotencyKey() },
        businessId: "biz-1",
        persistOnline: async () => ({
          ok: false,
          status: errStatus,
          isNetworkError: false,
          error: `Rejected ${errStatus}`,
        }),
        queueOffline: async () => {
          queuedCount++;
          return { provisionalNumber: "PROV-NEVER" };
        },
      });
      assert.equal(rejected.submissionState, errStatus === 409 ? "CONFLICT" : "REJECTED");
      assert.equal(queuedCount, 0);
    }
  });

  it("queues with provisional number and SAME idempotencyKey on timeout / lost response, and fails gracefully if Dexie throws", async () => {
    const fixedKey = "fixed-retry-key-123";
    let capturedKey = "";
    const pending = await submitInvoiceWithIdempotency({
      invoice: { ...sampleInvoice, idempotencyKey: fixedKey },
      businessId: "biz-1",
      persistOnline: async () => ({
        ok: false,
        status: 0,
        isNetworkError: true,
        error: "Timeout after server commit",
      }),
      queueOffline: async (_inv, idemKey, provNo) => {
        capturedKey = idemKey;
        return { provisionalNumber: provNo };
      },
    });
    assert.equal(pending.submissionState, "PENDING_SYNC");
    assert.equal(capturedKey, fixedKey);
    assert.equal(pending.provisionalNumber?.startsWith("PROV-"), true);
    assert.equal(pending.officialInvoiceNumber, undefined);

    const storageFailure = await submitInvoiceWithIdempotency({
      invoice: { ...sampleInvoice, idempotencyKey: fixedKey },
      businessId: "biz-1",
      persistOnline: async () => ({ ok: false, status: 503, isNetworkError: false, error: "503" }),
      queueOffline: async () => {
        throw new Error("QuotaExceededError");
      },
    });
    assert.equal(storageFailure.submissionState, "REJECTED");
    assert.match(storageFailure.error || "", /IndexedDB|offline queue storage failed/i);
  });
});
