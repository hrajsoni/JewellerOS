import { test, describe } from "node:test";
import assert from "node:assert";
import Decimal from "decimal.js";
import { AccountType, Prisma } from "@prisma/client";
import { mapDbGirviLoan } from "../src/lib/prismaMappers";
import { STANDARD_COA_ACCOUNTS } from "../src/lib/accounting/journalService";
import {
  validateAndNormalizeInvoicePayload,
  finalizeInvoiceInTransaction,
  SyncConflictError,
  InvoiceValidationError,
} from "../src/lib/invoicing/finalizeInvoiceService";

function createBookingRedemptionTx(businessId: string, existingBooking: any) {
  let idSeq = 1;
  const nextId = (p: string) => `${p}_${idSeq++}`;

  const accounts = STANDARD_COA_ACCOUNTS.map((a) => ({
    id: nextId("acc"),
    businessId,
    code: a.code,
    name: a.name,
    type: a.type,
    currentBalance: new Prisma.Decimal(a.code === "2030" ? "50000.00" : a.openingBalance),
  }));

  const journalEntries: any[] = [];
  const journalLines: any[] = [];
  const servicePayments: any[] = [];
  const invoices: any[] = [];
  let booking = { ...existingBooking };

  const tx: any = {
    $executeRaw: async () => 1,
    entitlementOverride: { findFirst: async () => null },
    businessSubscription: {
      findFirst: async () => ({
        id: "sub-1",
        status: "ACTIVE",
        trialEndsAt: null,
        plan: {
          name: "Enterprise",
          entitlements: [{ featureKey: "limit.monthly_invoices", limitValue: 1000, unit: "invoices" }],
        },
        addons: [],
      }),
    },
    businessSequence: {
      upsert: async () => ({ lastValue: 42 }),
    },
    customBookingOrder: {
      findFirst: async ({ where }: any) => (booking.id === where.id && booking.businessId === where.businessId ? booking : null),
      update: async ({ data }: any) => {
        booking = { ...booking, ...data };
        return booking;
      },
    },
    servicePayment: {
      create: async ({ data }: any) => {
        const sp = { id: nextId("svc"), ...data };
        servicePayments.push(sp);
        return sp;
      },
    },
    customer: {
      findFirst: async () => null,
      upsert: async () => ({ id: "cust_1" }),
      update: async () => ({ id: "cust_1" }),
    },
    invoice: {
      count: async () => invoices.length,
      findFirst: async () => null,
      create: async ({ data }: any) => {
        const inv = { id: nextId("inv"), ...data, invoiceDate: data.invoiceDate || new Date() };
        invoices.push(inv);
        return inv;
      },
    },
    account: {
      findMany: async () => accounts,
      findUnique: async ({ where }: any) => {
        if (where.businessId_code) {
          return (
            accounts.find(
              (a) => a.businessId === where.businessId_code.businessId && a.code === where.businessId_code.code
            ) || null
          );
        }
        return accounts.find((a) => a.id === where.id) || null;
      },
      create: async ({ data }: any) => {
        const a = { id: nextId("acc"), ...data };
        accounts.push(a);
        return a;
      },
      update: async ({ where, data }: any) => {
        const a = accounts.find((x) => x.id === where.id)!;
        if (data.currentBalance?.increment !== undefined) {
          a.currentBalance = new Prisma.Decimal(
            new Decimal(a.currentBalance.toString()).plus(data.currentBalance.increment.toString()).toFixed(2)
          );
        }
        return a;
      },
    },
    journalEntry: {
      findFirst: async () => null,
      create: async ({ data }: any) => {
        const je = { id: nextId("je"), ...data };
        journalEntries.push(je);
        if (data.lines?.create) {
          for (const ln of data.lines.create) {
            journalLines.push({ ...ln, journalEntryId: je.id });
          }
        }
        return je;
      },
    },
    _inspect: () => ({ accounts, journalEntries, journalLines, servicePayments, booking, invoices }),
  };
  return tx;
}

describe("Milestone C - Girvi Payments, Karigar Valuation & POS Booking Redemption", () => {
  test("mapDbGirviLoan maps multi-ornament packets and GirviPayment receipt history cleanly", () => {
    const mapped = mapDbGirviLoan({
      id: "grv-1",
      loanNumber: "GL-2627-0010",
      packetNumber: "PKT-801",
      safeLocation: "Tijori #2",
      customerName: "Mohan",
      customerPhone: "9829001122",
      principalAmount: new Prisma.Decimal("100000.00"),
      monthlyInterestRate: new Prisma.Decimal("1.50"),
      principalRepaid: new Prisma.Decimal("20000.00"),
      totalInterestPaid: new Prisma.Decimal("3000.00"),
      status: "ACTIVE",
      pledgedOrnaments: [
        { id: "o1", name: "Gold Haar", metal: "GOLD", purity: "22K", grossWeight: new Prisma.Decimal("20.000"), netWeight: new Prisma.Decimal("19.500") },
        { id: "o2", name: "Gold Bangles", metal: "GOLD", purity: "22K", grossWeight: new Prisma.Decimal("15.000"), netWeight: new Prisma.Decimal("15.000") },
      ],
      payments: [
        {
          id: "gp-1",
          girviLoanId: "grv-1",
          action: "repay",
          principalPaid: new Prisma.Decimal("20000.00"),
          interestPaid: new Prisma.Decimal("3000.00"),
          paymentMode: "UPI",
          voucherNumber: "GRV-2627-0005",
          paidAt: new Date("2026-12-10T10:00:00.000Z"),
        },
      ],
    });

    assert.strictEqual(mapped.ornaments.length, 2);
    assert.strictEqual(mapped.payments?.length, 1);
    assert.strictEqual(mapped.payments?.[0].paymentMethod, "UPI");
    assert.strictEqual(mapped.payments?.[0].amount, 23000);
    assert.strictEqual(mapped.payments?.[0].receiptNumber, "GRV-2627-0005");
  });

  test("validateAndNormalizeInvoicePayload deducts bookingAdvanceApplied cleanly without triggering overpayment", () => {
    const res = validateAndNormalizeInvoicePayload({
      customerName: "Anjali Sharma",
      items: [
        {
          description: "22K Bridal Necklace",
          metal: "GOLD",
          purityKey: "22K",
          grossWeight: 10,
          netWeight: 10,
          metalRate: 14000,
          metalValue: 140000,
          makingCharges: 20000,
          stoneValue: 0,
          discount: 0,
          itemSubtotal: 160000,
        },
      ],
      makingTotal: 20000,
      taxableAmount: 160000,
      cgstAmount: 2400,
      sgstAmount: 2400,
      grandTotal: 164800,
      oldGoldDeduction: 0,
      bookingAdvanceApplied: 50000,
      netPayable: 114800,
      payments: [{ method: "UPI", amount: 114800 }],
      totalPaid: 114800,
      balanceDue: 0,
    });

    assert.strictEqual(res.bookingAdvanceApplied, 50000);
    assert.strictEqual(res.netPayable, 114800);
    assert.strictEqual(res.balanceDue, 0);
  });

  test("finalizeInvoiceInTransaction redeems booking advance (Dr GL 2030), closes booking, and balances GL", async () => {
    const tx = createBookingRedemptionTx("biz-1", {
      id: "bk-1",
      businessId: "biz-1",
      orderNumber: "ORD-2627-0001",
      advanceAmountPaid: new Prisma.Decimal("50000.00"),
      status: "ready",
    });

    await finalizeInvoiceInTransaction(tx, {
      businessId: "biz-1",
      payload: {
        customerName: "Anjali Sharma",
        customerPhone: "9829009999",
        invoiceNumber: "INV-2627-0042",
        bookingOrderId: "bk-1",
        bookingAdvanceApplied: 50000,
        items: [
          {
            description: "22K Bridal Necklace",
            metal: "GOLD",
            purityKey: "22K",
            grossWeight: 10,
            netWeight: 10,
            metalRate: 14000,
            metalValue: 140000,
            makingCharges: 20000,
            stoneValue: 0,
            discount: 0,
            itemSubtotal: 160000,
          },
        ],
        makingTotal: 20000,
        taxableAmount: 160000,
        cgstAmount: 2400,
        sgstAmount: 2400,
        grandTotal: 164800,
        netPayable: 114800,
        payments: [{ method: "UPI", amount: 114800 }],
        totalPaid: 114800,
        balanceDue: 0,
      },
    });

    const snap = tx._inspect();
    assert.strictEqual(snap.booking.status, "delivered");
    assert.strictEqual(snap.servicePayments.length, 1);

    // GL 2030 liability starts at 50000 and must settle down to 0
    const acc2030 = snap.accounts.find((a: any) => a.code === "2030");
    assert.strictEqual(new Decimal(acc2030.currentBalance.toString()).toFixed(2), "0.00");

    // Verify Dr === Cr
    const dr = snap.journalLines.reduce((s: Decimal, l: any) => s.plus(l.debitAmount.toString()), new Decimal(0));
    const cr = snap.journalLines.reduce((s: Decimal, l: any) => s.plus(l.creditAmount.toString()), new Decimal(0));
    assert.strictEqual(dr.toFixed(2), cr.toFixed(2));
    assert.strictEqual(dr.toFixed(2), "164800.00");

    // Re-redeeming the already-delivered booking must raise SyncConflictError
    await assert.rejects(
      () =>
        finalizeInvoiceInTransaction(tx, {
          businessId: "biz-1",
          payload: {
            customerName: "Anjali Sharma",
            bookingOrderId: "bk-1",
            bookingAdvanceApplied: 50000,
            items: [{ description: "22K Item", grossWeight: 10, netWeight: 10, metalValue: 100000, itemSubtotal: 100000 }],
            grandTotal: 100000,
            netPayable: 50000,
            payments: [{ method: "Cash", amount: 50000 }],
          },
        }),
      SyncConflictError
    );

    // Applying more advance than deposited must throw InvoiceValidationError
    const tx2 = createBookingRedemptionTx("biz-1", {
      id: "bk-2",
      businessId: "biz-1",
      orderNumber: "ORD-2627-0002",
      advanceAmountPaid: new Prisma.Decimal("10000.00"),
      status: "booked",
    });
    await assert.rejects(
      () =>
        finalizeInvoiceInTransaction(tx2, {
          businessId: "biz-1",
          payload: {
            customerName: "Test",
            bookingOrderId: "bk-2",
            bookingAdvanceApplied: 25000,
            items: [{ description: "22K Item", grossWeight: 10, netWeight: 10, metalValue: 100000, itemSubtotal: 100000 }],
            grandTotal: 100000,
            netPayable: 75000,
            payments: [{ method: "Cash", amount: 75000 }],
          },
        }),
      InvoiceValidationError
    );
  });
});
