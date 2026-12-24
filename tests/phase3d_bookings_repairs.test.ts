import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { STANDARD_COA_ACCOUNTS } from "../src/lib/accounting/journalService";
import { signUserSession } from "../src/lib/authSessionHelper";
import { createRepairsRouteHandlers } from "../src/modules/repairs/apiHandlers";
import {
  assertBookingRedeemable,
  assertValidBookingTransition,
  assertValidRepairTransition,
  computeBookingGoldEstimate,
  DuplicateRedemptionError,
  RepairBookingValidationError,
  resolveBookingPricingPolicy,
  StateTransitionError,
} from "../src/modules/repairs/stateMachine";
import {
  buildConsentAwareWhatsAppUrl,
  buildRepairEmailReadinessAlert,
  evaluateNotificationConsent,
  getDaysOverdue,
  isOverdueDelivery,
} from "../src/modules/repairs/types";

function createInMemoryRepairsDb(businessId = "biz-3d-test") {
  let seqId = 1;
  const nextId = (prefix: string) => `${prefix}_${seqId++}`;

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
    customers: new Map<string, any>(),
    repairs: new Map<string, any>(),
    bookings: new Map<string, any>(),
    servicePayments: [] as any[],
    journalEntries: [] as any[],
    journalLines: [] as any[],
    stockItems: [] as any[],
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

  const tx: any = {
    $executeRaw: async () => 1,
    businessSequence: {
      upsert: async ({ where, create }: any) => {
        const key = `${where.businessId_sequenceKey.businessId}:${where.businessId_sequenceKey.sequenceKey}`;
        const val = (state.sequences.get(key) ?? 0) + 1;
        state.sequences.set(key, val);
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
        state.accounts.filter((a) => {
          if (where.businessId && a.businessId !== where.businessId) return false;
          if (where.code?.in && !where.code.in.includes(a.code)) return false;
          if (where.id?.in && !where.id.in.includes(a.id)) return false;
          return true;
        }),
      findUnique: async ({ where }: any) => {
        if (where.businessId_code) {
          return (
            state.accounts.find(
              (a) =>
                a.businessId === where.businessId_code.businessId &&
                a.code === where.businessId_code.code
            ) || null
          );
        }
        return state.accounts.find((a) => a.id === where.id) || null;
      },
      createMany: async () => ({ count: 0 }),
      update: async ({ where, data }: any) => {
        const acc = state.accounts.find((a) => a.id === where.id);
        if (!acc) throw new Error(`Account ${where.id} not found`);
        if (data.currentBalance !== undefined) {
          acc.currentBalance = applyDecimalOp(acc.currentBalance, data.currentBalance);
        }
        return acc;
      },
    },
    journalEntry: {
      findFirst: async ({ where }: any) =>
        state.journalEntries.find(
          (j) =>
            j.businessId === where.businessId &&
            (!where.idempotencyKey || j.idempotencyKey === where.idempotencyKey)
        ) || null,
      create: async ({ data }: any) => {
        const je = { id: nextId("je"), ...data };
        const lines = (data.lines?.create || []).map((ln: any) => ({
          ...ln,
          journalEntryId: je.id,
        }));
        je.lines = lines;
        state.journalEntries.push(je);
        state.journalLines.push(...lines);
        return je;
      },
    },
    customer: {
      findFirst: async ({ where }: any) => {
        for (const c of state.customers.values()) {
          if (c.businessId !== where.businessId) continue;
          if (where.id && c.id === where.id) return c;
          if (where.phone && c.phone === where.phone) return c;
        }
        return null;
      },
    },
    stockItem: {
      create: async () => {
        throw new Error("StockItem creation must NEVER be called by repairs/bookings!");
      },
    },
    servicePayment: {
      findFirst: async ({ where }: any) =>
        state.servicePayments.find(
          (sp) =>
            sp.businessId === where.businessId &&
            (!where.idempotencyKey || sp.idempotencyKey === where.idempotencyKey)
        ) || null,
      create: async ({ data }: any) => {
        const sp = { id: nextId("sp"), paidAt: new Date(), ...data };
        state.servicePayments.push(sp);
        return sp;
      },
    },
    repairJob: {
      findMany: async ({ where }: any) =>
        Array.from(state.repairs.values())
          .filter((r) => r.businessId === where.businessId)
          .map((r) => ({
            ...r,
            customer: r.customerId ? state.customers.get(r.customerId) || null : null,
            payments: state.servicePayments.filter((p) => p.repairJobId === r.id),
          })),
      findFirst: async ({ where }: any) => {
        const r = state.repairs.get(where.id);
        if (!r || r.businessId !== where.businessId) return null;
        return r;
      },
      create: async ({ data }: any) => {
        const r = { id: nextId("rep"), intakeDate: new Date(), ...data };
        state.repairs.set(r.id, r);
        return r;
      },
      update: async ({ where, data }: any) => {
        const r = state.repairs.get(where.id);
        if (!r) throw new Error("Repair not found");
        const next = { ...r, ...data };
        if (data.advancePaid && typeof data.advancePaid === "object" && "increment" in data.advancePaid) {
          next.advancePaid = applyDecimalOp(r.advancePaid, data.advancePaid);
        }
        state.repairs.set(r.id, next);
        return next;
      },
    },
    customBookingOrder: {
      findMany: async ({ where }: any) =>
        Array.from(state.bookings.values())
          .filter((b) => b.businessId === where.businessId)
          .map((b) => ({
            ...b,
            customer: b.customerId ? state.customers.get(b.customerId) || null : null,
            payments: state.servicePayments.filter((p) => p.bookingOrderId === b.id),
          })),
      findFirst: async ({ where }: any) => {
        const b = state.bookings.get(where.id);
        if (!b || b.businessId !== where.businessId) return null;
        return b;
      },
      create: async ({ data }: any) => {
        const b = { id: nextId("bk"), createdAt: new Date(), ...data };
        state.bookings.set(b.id, b);
        return b;
      },
      update: async ({ where, data }: any) => {
        const b = state.bookings.get(where.id);
        if (!b) throw new Error("Booking not found");
        const next = { ...b, ...data };
        if (
          data.advanceAmountPaid &&
          typeof data.advanceAmountPaid === "object" &&
          "increment" in data.advanceAmountPaid
        ) {
          next.advanceAmountPaid = applyDecimalOp(b.advanceAmountPaid, data.advanceAmountPaid);
        }
        state.bookings.set(b.id, next);
        return next;
      },
    },
  };

  const db = {
    ...tx,
    $transaction: async (fn: (t: any) => Promise<any>) => fn(tx),
  };

  const handlers = createRepairsRouteHandlers({
    db,
    ensureBusinessRecord: async () => ({ id: businessId }),
    checkFeatureAccess: async () => ({ allowed: true, featureKey: "module.pos" }),
  });

  return { state, db, handlers };
}

function makeAuthHeaders(params: {
  businessId: string;
  role: string;
  branchId?: string | null;
}) {
  const token = signUserSession({
    businessId: params.businessId,
    role: params.role,
    branchId: params.branchId ?? null,
    fullName: `Test ${params.role}`,
    email: `${params.role.toLowerCase()}@test.local`,
  });
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

describe("Phase 3D: Repairs & Custom Bookings Engine", () => {
  it("enforces valid & invalid state machine transitions and blocks terminal reopenings", () => {
    // Valid repair sequence
    assert.strictEqual(assertValidRepairTransition("received", "in_workshop").toStage, "in_workshop");
    assert.strictEqual(assertValidRepairTransition("received", "in_repair").toStage, "in_workshop");
    assert.strictEqual(assertValidRepairTransition("in_workshop", "ready").toStage, "ready");
    assert.strictEqual(assertValidRepairTransition("in_repair", "ready_for_delivery").toStage, "ready");
    assert.strictEqual(assertValidRepairTransition("ready", "delivered").toStage, "delivered");
    assert.strictEqual(assertValidRepairTransition("received", "cancelled").toStage, "cancelled");

    // Invalid repair transitions & terminal reopenings
    assert.throws(() => assertValidRepairTransition("received", "delivered"), StateTransitionError);
    assert.throws(() => assertValidRepairTransition("received", "ready"), StateTransitionError);
    assert.throws(() => assertValidRepairTransition("ready", "in_workshop"), StateTransitionError);
    assert.throws(() => assertValidRepairTransition("delivered", "ready"), StateTransitionError);
    assert.throws(() => assertValidRepairTransition("delivered", "cancelled"), StateTransitionError);
    assert.throws(() => assertValidRepairTransition("cancelled", "received"), StateTransitionError);

    // Valid booking sequence
    assert.strictEqual(assertValidBookingTransition("booked", "in_crafting").toStage, "in_crafting");
    assert.strictEqual(assertValidBookingTransition("in_crafting", "ready").toStage, "ready");
    assert.strictEqual(assertValidBookingTransition("ready", "delivered").toStage, "delivered");
    assert.strictEqual(assertValidBookingTransition("booked", "cancelled").toStage, "cancelled");

    // Invalid booking transitions & terminal reopenings
    assert.throws(() => assertValidBookingTransition("booked", "delivered"), StateTransitionError);
    assert.throws(() => assertValidBookingTransition("booked", "ready"), StateTransitionError);
    assert.throws(() => assertValidBookingTransition("ready", "booked"), StateTransitionError);
    assert.throws(() => assertValidBookingTransition("delivered", "in_crafting"), StateTransitionError);
    assert.throws(() => assertValidBookingTransition("cancelled", "booked"), StateTransitionError);
  });

  it("isolates customer-owned repairs from StockItem inventory and captures conditionNotes, agreedServices & intakePhotosJson", async () => {
    const bizId = "biz-custody-1";
    const { state, handlers } = createInMemoryRepairsDb(bizId);
    state.customers.set("cust_1", {
      id: "cust_1",
      businessId: bizId,
      name: "Meena Verma",
      phone: "9829011223",
      email: "meena@example.com",
    });

    const headers = makeAuthHeaders({ businessId: bizId, role: "MANAGER", branchId: "br-main" });

    // Reject attempts to put customer ornament into showcase StockItem inventory
    const rejectRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_repair",
          payload: {
            customerName: "Meena Verma",
            customerPhone: "9829011223",
            ornamentDescription: "22K Kundan Choker",
            intakeGrossWeight: 25.5,
            createStockItem: true,
          },
        }),
      })
    );
    assert.strictEqual(rejectRes.status, 400);

    // Valid repair intake with conditionNotes, agreedServices, intakePhotosJson, and advance
    const createRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_repair",
          payload: {
            customerName: "Meena Verma",
            customerPhone: "9829011223",
            ornamentDescription: "22K Kundan Choker",
            intakeGrossWeight: 25.5,
            conditionNotes: "Clasp broken, 2 kundan stones loose",
            agreedServices: "Micro-solder clasp + reset 2 kundan stones + shine polish",
            intakePhotos: [{ url: "https://cdn.local/repairs/choker-front.jpg", caption: "Front view" }],
            estimatedCharges: 1500,
            advancePaid: 500,
            paymentMode: "UPI",
          },
        }),
      })
    );
    assert.strictEqual(createRes.status, 201);
    const createdJson = await createRes.json();
    assert.strictEqual(createdJson.repair.custodyType, "CUSTOMER_OWNED");
    assert.strictEqual(createdJson.repair.isStoreInventory, false);
    assert.strictEqual(createdJson.repair.customerId, "cust_1");
    assert.strictEqual(createdJson.repair.conditionNotes, "Clasp broken, 2 kundan stones loose");
    assert.strictEqual(
      createdJson.repair.agreedServices,
      "Micro-solder clasp + reset 2 kundan stones + shine polish"
    );
    assert.strictEqual(createdJson.repair.intakePhotos.length, 1);
    assert.strictEqual(state.stockItems.length, 0);

    // Reject invalid jump received -> delivered via API (409)
    const badJumpRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "update_repair",
          id: createdJson.repair.id,
          status: "delivered",
        }),
      })
    );
    assert.strictEqual(badJumpRes.status, 409);
  });

  it("enforces LOCKED_RATE vs DELIVERY_DATE_RATE policies and tracks partial deposits", async () => {
    const bizId = "biz-booking-1";
    const { state, handlers } = createInMemoryRepairsDb(bizId);
    state.customers.set("cust_b1", {
      id: "cust_b1",
      businessId: bizId,
      name: "Rajeshwari Rathore",
      phone: "9414099887",
    });

    // Policy unit validation
    assert.throws(
      () => resolveBookingPricingPolicy({ pricingPolicy: "LOCKED_RATE" }),
      RepairBookingValidationError
    );
    assert.throws(
      () =>
        resolveBookingPricingPolicy({
          pricingPolicy: "DELIVERY_DATE_RATE",
          lockedGoldRatePer10g: 150000,
        }),
      RepairBookingValidationError
    );

    const lockedEstimate = computeBookingGoldEstimate({
      pricingPolicy: "LOCKED_RATE",
      lockedGoldRatePer10g: 150000,
      deliveryDateRatePer10g: 165000,
      targetGrossWeight: 20,
      makingCharges: 25000,
    });
    assert.strictEqual(lockedEstimate.effectiveRatePer10g, 150000);
    assert.strictEqual(lockedEstimate.estimatedTotal, 325000);

    const deliveryEstimate = computeBookingGoldEstimate({
      pricingPolicy: "DELIVERY_DATE_RATE",
      lockedGoldRatePer10g: null,
      deliveryDateRatePer10g: 165000,
      targetGrossWeight: 20,
      makingCharges: 25000,
    });
    assert.strictEqual(deliveryEstimate.effectiveRatePer10g, 165000);
    assert.strictEqual(deliveryEstimate.estimatedTotal, 355000);

    const headers = makeAuthHeaders({ businessId: bizId, role: "OWNER", branchId: "br-hq" });

    // Create LOCKED_RATE booking with initial ₹50,000 UPI advance
    const res1 = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_booking",
          payload: {
            customerName: "Rajeshwari Rathore",
            customerPhone: "9414099887",
            title: "22K Bridal Ranihaar",
            targetWeightGrams: 40,
            purity: "22K (916)",
            pricingPolicy: "LOCKED_RATE",
            lockedGoldRatePer10g: 150000,
            estimatedTotal: 640000,
            advanceReceivedAmount: 50000,
            advancePaymentMode: "UPI",
          },
        }),
      })
    );
    assert.strictEqual(res1.status, 201);
    const j1 = await res1.json();
    assert.strictEqual(j1.booking.pricingPolicy, "LOCKED_RATE");
    assert.strictEqual(j1.booking.fixedGoldRate, 150000);
    assert.strictEqual(j1.booking.customerId, "cust_b1");

    // Partial deposit ₹25,000 via Bank
    const depRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "record_booking_deposit",
          id: j1.booking.id,
          paymentAmount: 25000,
          paymentMode: "Bank",
        }),
      })
    );
    assert.strictEqual(depRes.status, 200);
    const depJson = await depRes.json();
    assert.strictEqual(depJson.booking.advanceReceivedAmount, 75000);

    // GL 2030 should now hold 75,000.00
    const acc2030 = state.accounts.find((a) => a.code === "2030")!;
    assert.strictEqual(new Decimal(acc2030.currentBalance.toString()).toFixed(2), "75000.00");
    assert.strictEqual(state.journalEntries[0].branchId, "br-hq");
    assert.strictEqual(state.journalEntries[0].transactionType, "BOOKING_ADVANCE");

    // Create DELIVERY_DATE_RATE booking (lockedGoldRatePer10g must be null)
    const res2 = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_booking",
          payload: {
            customerName: "Anil Joshi",
            customerPhone: "9829055555",
            title: "22K Chain",
            targetWeightGrams: 15,
            purity: "22K (916)",
            pricingPolicy: "DELIVERY_DATE_RATE",
            estimatedTotal: 240000,
            advanceReceivedAmount: 10000,
            advancePaymentMode: "Cash",
          },
        }),
      })
    );
    assert.strictEqual(res2.status, 201);
    const j2 = await res2.json();
    assert.strictEqual(j2.booking.pricingPolicy, "DELIVERY_DATE_RATE");
    assert.strictEqual(j2.booking.fixedGoldRate, undefined);
  });

  it("prevents duplicate booking advance redemption and rejects cancelled bookings", async () => {
    const bizId = "biz-redeem-1";
    const { state, handlers } = createInMemoryRepairsDb(bizId);
    const headers = makeAuthHeaders({ businessId: bizId, role: "MANAGER", branchId: "br-1" });

    // Pure guard assertions
    assert.throws(
      () => assertBookingRedeemable({ orderNumber: "ORD-1", status: "delivered" }),
      DuplicateRedemptionError
    );
    assert.throws(
      () => assertBookingRedeemable({ orderNumber: "ORD-2", status: "cancelled" }),
      DuplicateRedemptionError
    );
    assert.throws(
      () =>
        assertBookingRedeemable({
          orderNumber: "ORD-3",
          status: "ready",
          finalInvoiceId: "inv-99",
        }),
      DuplicateRedemptionError
    );

    const createRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_booking",
          payload: {
            customerName: "Priya Sen",
            customerPhone: "9988776655",
            title: "Gold Kada",
            targetWeightGrams: 30,
            pricingPolicy: "LOCKED_RATE",
            lockedGoldRatePer10g: 150000,
            estimatedTotal: 460000,
            advanceReceivedAmount: 100000,
            advancePaymentMode: "UPI",
          },
        }),
      })
    );
    const { booking } = await createRes.json();

    // Advance booked -> in_crafting -> ready -> delivered
    await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ action: "update_booking", id: booking.id, status: "in_crafting" }),
      })
    );
    await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ action: "update_booking", id: booking.id, status: "ready" }),
      })
    );
    const redeemRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "redeem_booking",
          id: booking.id,
          paymentAmount: 360000,
          paymentMode: "UPI",
          finalInvoiceId: "INV-2627-0101",
        }),
      })
    );
    assert.strictEqual(redeemRes.status, 200);
    const redeemedJson = await redeemRes.json();
    assert.strictEqual(redeemedJson.booking.status, "delivered");
    assert.strictEqual(redeemedJson.booking.finalInvoiceId, "INV-2627-0101");

    // Duplicate redemption must fail with 409
    const dupRedeemRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "redeem_booking",
          id: booking.id,
          paymentAmount: 1000,
        }),
      })
    );
    assert.strictEqual(dupRedeemRes.status, 409);

    // GL 2030 settled to 0, GL 3020 credited 460,000
    assert.strictEqual(
      new Decimal(state.accounts.find((a) => a.code === "2030")!.currentBalance.toString()).toFixed(2),
      "0.00"
    );
    assert.strictEqual(
      new Decimal(state.accounts.find((a) => a.code === "3020")!.currentBalance.toString()).toFixed(2),
      "460000.00"
    );
  });

  it("executes repair handover settlement settling GL 2030 advance plus balance to GL 3020", async () => {
    const bizId = "biz-repair-settle";
    const { state, handlers } = createInMemoryRepairsDb(bizId);
    const headers = makeAuthHeaders({
      businessId: bizId,
      role: "KARIGAR_MANAGER",
      branchId: "br-johari",
    });

    const createRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_repair",
          payload: {
            customerName: "Ramesh Jain",
            customerPhone: "9829077777",
            ornamentDescription: "22K Gold Chain",
            intakeGrossWeight: 18.2,
            conditionNotes: "Broken hook",
            agreedServices: "Solder hook + polish",
            estimatedCharges: 1200,
            advancePaid: 400,
            paymentMode: "Cash",
          },
        }),
      })
    );
    assert.strictEqual(createRes.status, 201);
    const { repair } = await createRes.json();

    // Advance received -> in_workshop -> ready
    const s1 = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ action: "update_repair", id: repair.id, status: "in_workshop" }),
      })
    );
    assert.strictEqual(s1.status, 200);

    const s2 = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ action: "update_repair", id: repair.id, status: "ready" }),
      })
    );
    assert.strictEqual(s2.status, 200);

    // Handover settlement: ₹800 collected via UPI + ₹400 advance settled from 2030 -> ₹1,200 to 3020
    const settleRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "settle_repair",
          id: repair.id,
          status: "delivered",
          finalCharges: 1200,
          paymentAmount: 800,
          paymentMode: "UPI",
        }),
      })
    );
    assert.strictEqual(settleRes.status, 200);
    const settled = await settleRes.json();
    assert.strictEqual(settled.repair.status, "delivered");
    assert.ok(settled.repair.deliveredAt);

    const acc2030 = state.accounts.find((a) => a.code === "2030")!;
    const acc3020 = state.accounts.find((a) => a.code === "3020")!;
    const acc1030 = state.accounts.find((a) => a.code === "1030")!;
    assert.strictEqual(new Decimal(acc2030.currentBalance.toString()).toFixed(2), "0.00");
    assert.strictEqual(new Decimal(acc3020.currentBalance.toString()).toFixed(2), "1200.00");
    assert.strictEqual(new Decimal(acc1030.currentBalance.toString()).toFixed(2), "800.00");

    const settleJe = state.journalEntries.find((j) => j.transactionType === "REPAIR_SETTLEMENT");
    assert.ok(settleJe);
    assert.strictEqual(settleJe.branchId, "br-johari");

    // Verify Dr === Cr across all lines
    const dr = state.journalLines.reduce(
      (s, l) => s.plus(l.debitAmount.toString()),
      new Decimal(0)
    );
    const cr = state.journalLines.reduce(
      (s, l) => s.plus(l.creditAmount.toString()),
      new Decimal(0)
    );
    assert.strictEqual(dr.toFixed(2), cr.toFixed(2));

    // Reopening after delivery must fail with 409
    const reopenRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ action: "update_repair", id: repair.id, status: "ready" }),
      })
    );
    assert.strictEqual(reopenRes.status, 409);
  });

  it("performs auditable booking & repair cancellation with REFUND ServicePayment and mirror GL reversal", async () => {
    const bizId = "biz-cancel-1";
    const { state, handlers } = createInMemoryRepairsDb(bizId);
    const headers = makeAuthHeaders({ businessId: bizId, role: "MANAGER", branchId: "br-south" });

    // Create booking with ₹20,000 UPI advance
    const bRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_booking",
          payload: {
            customerName: "Kavita Singh",
            customerPhone: "9829033333",
            title: "22K Bangle Pair",
            targetWeightGrams: 30,
            pricingPolicy: "LOCKED_RATE",
            lockedGoldRatePer10g: 150000,
            estimatedTotal: 450000,
            advanceReceivedAmount: 20000,
            advancePaymentMode: "UPI",
          },
        }),
      })
    );
    const { booking } = await bRes.json();

    // Reject refund exceeding advance
    const overRefundRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "cancel_booking",
          id: booking.id,
          cancelReason: "Over refund attempt",
          refundAmount: 25000,
          refundMode: "Bank",
        }),
      })
    );
    assert.strictEqual(overRefundRes.status, 400);

    // Valid full refund via Bank (GL 1020)
    const cancelRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "cancel_booking",
          id: booking.id,
          cancelReason: "Customer postponed wedding",
          refundAmount: 20000,
          refundMode: "Bank",
        }),
      })
    );
    assert.strictEqual(cancelRes.status, 200);
    const cancelledJson = await cancelRes.json();
    assert.strictEqual(cancelledJson.booking.status, "cancelled");
    assert.strictEqual(cancelledJson.booking.cancelReason, "Customer postponed wedding");
    assert.strictEqual(cancelledJson.booking.refundedAmount, 20000);
    assert.ok(cancelledJson.booking.cancelledAt);

    // Verify REFUND ServicePayment + mirror reversal journal Dr 2030 / Cr 1020
    const refundSp = state.servicePayments.find(
      (p) => p.bookingOrderId === booking.id && p.paymentType === "REFUND"
    );
    assert.ok(refundSp);
    assert.strictEqual(new Decimal(refundSp.amount.toString()).toFixed(2), "20000.00");
    assert.ok(refundSp.notes.includes("Customer postponed wedding"));

    const refundJe = state.journalEntries.find((j) => j.transactionType === "BOOKING_REFUND");
    assert.ok(refundJe);
    assert.strictEqual(refundJe.branchId, "br-south");

    const acc2030 = state.accounts.find((a) => a.code === "2030")!;
    const acc1020 = state.accounts.find((a) => a.code === "1020")!;
    assert.strictEqual(new Decimal(acc2030.currentBalance.toString()).toFixed(2), "0.00");
    // Bank started at 250,000 opening balance - 20,000 refund = 230,000
    assert.strictEqual(new Decimal(acc1020.currentBalance.toString()).toFixed(2), "230000.00");

    // Re-cancelling or redeeming cancelled booking must return 409
    const reCancelRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ action: "cancel_booking", id: booking.id }),
      })
    );
    assert.strictEqual(reCancelRes.status, 409);

    // Also verify cancel_repair with advance refund
    const rRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "create_repair",
          payload: {
            customerName: "Suresh",
            customerPhone: "9829044444",
            ornamentDescription: "Silver Anklet",
            intakeGrossWeight: 40,
            estimatedCharges: 600,
            advancePaid: 300,
            paymentMode: "Cash",
          },
        }),
      })
    );
    const { repair } = await rRes.json();
    const cancelRepRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          action: "cancel_repair",
          id: repair.id,
          cancelReason: "Customer withdrew ornament before work",
          refundMode: "Cash",
        }),
      })
    );
    assert.strictEqual(cancelRepRes.status, 200);
    const repRefundSp = state.servicePayments.find(
      (p) => p.repairJobId === repair.id && p.paymentType === "REFUND"
    );
    assert.ok(repRefundSp);
    assert.strictEqual(new Decimal(repRefundSp.amount.toString()).toFixed(2), "300.00");
  });

  it("rejects unauthorized roles and cross-tenant access attempts", async () => {
    const bizA = "biz-tenant-a";
    const bizB = "biz-tenant-b";
    const { handlers } = createInMemoryRepairsDb(bizA);

    // 1. Unauthenticated -> 401
    const unauthRes = await handlers.GET(new Request("http://localhost/api/repairs"));
    assert.strictEqual(unauthRes.status, 401);

    // 2. ACCOUNTANT cannot GET /api/repairs -> 403
    const accHeaders = makeAuthHeaders({ businessId: bizA, role: "ACCOUNTANT" });
    const accGetRes = await handlers.GET(
      new Request("http://localhost/api/repairs", { headers: accHeaders })
    );
    assert.strictEqual(accGetRes.status, 403);

    // 3. INVENTORY_CLERK cannot POST /api/repairs -> 403
    const clerkHeaders = makeAuthHeaders({ businessId: bizA, role: "INVENTORY_CLERK" });
    const clerkPostRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers: clerkHeaders,
        body: JSON.stringify({
          action: "create_repair",
          payload: {
            customerName: "Test",
            ornamentDescription: "Ring",
            intakeGrossWeight: 5,
          },
        }),
      })
    );
    assert.strictEqual(clerkPostRes.status, 403);

    // 4. SALESPERSON cannot PATCH /api/repairs -> 403
    const salesHeaders = makeAuthHeaders({ businessId: bizA, role: "SALESPERSON" });
    const salesPatchRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers: salesHeaders,
        body: JSON.stringify({ action: "update_repair", id: "rep_1", status: "in_workshop" }),
      })
    );
    assert.strictEqual(salesPatchRes.status, 403);

    // 5. Cross-tenant body businessId mismatch -> 403
    const ownerAHeaders = makeAuthHeaders({ businessId: bizA, role: "OWNER" });
    const crossBodyRes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers: ownerAHeaders,
        body: JSON.stringify({
          businessId: bizB,
          action: "create_repair",
          payload: {
            customerName: "Intruder",
            ornamentDescription: "Chain",
            intakeGrossWeight: 10,
          },
        }),
      })
    );
    assert.strictEqual(crossBodyRes.status, 403);

    // 6. Create record in Tenant A, verify Tenant B cannot mutate it by ID (404)
    const createARes = await handlers.POST(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers: ownerAHeaders,
        body: JSON.stringify({
          action: "create_repair",
          payload: {
            customerName: "Tenant A Customer",
            ornamentDescription: "Ring",
            intakeGrossWeight: 4,
          },
        }),
      })
    );
    const { repair: repairA } = await createARes.json();

    const ownerBHeaders = makeAuthHeaders({ businessId: bizB, role: "OWNER" });
    const crossPatchRes = await handlers.PATCH(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers: ownerBHeaders,
        body: JSON.stringify({
          action: "update_repair",
          id: repairA.id,
          status: "in_workshop",
        }),
      })
    );
    assert.strictEqual(crossPatchRes.status, 404);
  });

  it("identifies overdue deliveries and enforces consent-aware WhatsApp/Email readiness alerts", () => {
    const today = new Date("2026-12-23T10:00:00.000Z");
    assert.strictEqual(isOverdueDelivery("2026-12-20", "in_workshop", today), true);
    assert.strictEqual(getDaysOverdue("2026-12-20", "in_workshop", today), 3);
    assert.strictEqual(isOverdueDelivery("2026-12-20", "delivered", today), false);
    assert.strictEqual(isOverdueDelivery("2026-12-20", "cancelled", today), false);
    assert.strictEqual(isOverdueDelivery("2026-12-25", "booked", today), false);

    // Consent denied -> blocked
    const unconsented = {
      id: "rep-x",
      repairNumber: "REP-1",
      customerName: "Sita",
      customerPhone: "+91 98290 12345",
      customerEmail: "sita@example.com",
      ornamentDescription: "Ring",
      metal: "gold" as const,
      intakeGrossWeight: 5,
      intakeNetWeight: 5,
      conditionNotes: "Polish",
      repairType: "rhodium_polish" as const,
      estimatedCharges: 300,
      metalAddedGrams: 0,
      metalCost: 0,
      finalCharges: 300,
      expectedDeliveryDate: "2026-12-20",
      status: "ready" as const,
      createdAt: "2026-12-18T10:00:00.000Z",
      notificationConsent: { whatsapp: false, email: false },
    };

    assert.strictEqual(evaluateNotificationConsent(unconsented, "whatsapp").allowed, false);
    assert.strictEqual(evaluateNotificationConsent(unconsented, "email").allowed, false);
    assert.strictEqual(buildConsentAwareWhatsAppUrl(unconsented, "Hello"), null);
    assert.strictEqual(buildRepairEmailReadinessAlert(unconsented, "Sandhya Jewellers").mailtoUrl, null);

    // Consent granted -> URLs produced
    const consented = {
      ...unconsented,
      notificationConsent: { whatsapp: true, email: true },
    };
    assert.strictEqual(evaluateNotificationConsent(consented, "whatsapp").allowed, true);
    assert.ok(buildConsentAwareWhatsAppUrl(consented, "Ready!")?.includes("919829012345"));
    assert.ok(
      buildRepairEmailReadinessAlert(consented, "Sandhya Jewellers").mailtoUrl?.startsWith(
        "mailto:sita%40example.com"
      )
    );
  });
});
