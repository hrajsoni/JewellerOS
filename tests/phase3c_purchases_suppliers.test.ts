import { describe, test } from "node:test";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import { AccountType, Prisma } from "@prisma/client";
import { STANDARD_COA_ACCOUNTS } from "../src/lib/accounting/journalService";
import {
  validateSafeDocumentUrl,
  validateAndNormalizePurchasePayload,
  PurchaseValidationError,
} from "../src/modules/suppliers/schemas";
import {
  createPurchaseInTransaction,
  processPurchaseReturnInTransaction,
  recordSupplierPaymentInTransaction,
  reverseSupplierPaymentInTransaction,
  buildSupplierStatement,
} from "../src/modules/suppliers/service";

interface MockDbState {
  accounts: any[];
  suppliers: any[];
  products: any[];
  productVariants: any[];
  stockItems: any[];
  stockMovements: any[];
  purchaseInvoices: any[];
  purchaseItems: any[];
  supplierPayments: any[];
  journalEntries: any[];
  journalLines: any[];
  sequences: Record<string, number>;
}

function createMockSupplierPurchaseEnv(
  businessId = "biz-3c",
  opts: { includeAccount1080?: boolean; failOnJournalCreate?: boolean } = {}
) {
  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}_${idSeq++}`;

  const state: MockDbState = {
    accounts: [
      ...STANDARD_COA_ACCOUNTS.map((a) => ({
        id: nextId("acc"),
        businessId,
        code: a.code,
        name: a.name,
        type: a.type,
        currentBalance: new Prisma.Decimal(a.openingBalance),
      })),
      ...(opts.includeAccount1080
        ? [
            {
              id: nextId("acc"),
              businessId,
              code: "1080",
              name: "GST Input Tax Credit Receivable",
              type: AccountType.ASSET,
              currentBalance: new Prisma.Decimal("0.00"),
            },
          ]
        : []),
    ],
    suppliers: [
      {
        id: "sup-1",
        businessId,
        name: "Zaveri Bullion & Ornaments",
        contactPerson: "Dhirubhai Shah",
        phone: "9820011223",
        city: "Mumbai",
        gstin: "27AAACZ1234F1Z1",
        metalSupplied: "GOLD",
        outstandingDue: new Prisma.Decimal("0.00"),
        fineGoldBalance: new Prisma.Decimal("0.000"),
        fineSilverBalance: new Prisma.Decimal("0.000"),
      },
    ],
    products: [],
    productVariants: [],
    stockItems: [],
    stockMovements: [],
    purchaseInvoices: [],
    purchaseItems: [],
    supplierPayments: [],
    journalEntries: [],
    journalLines: [],
    sequences: {},
  };

  const applyDecimalOp = (cur: any, op: any, dp = 2) => {
    const c = new Decimal((cur ?? 0).toString());
    if (op && typeof op === "object" && "increment" in op) {
      return new Prisma.Decimal(c.plus(new Decimal(op.increment.toString())).toFixed(dp));
    }
    if (op && typeof op === "object" && "decrement" in op) {
      return new Prisma.Decimal(c.minus(new Decimal(op.decrement.toString())).toFixed(dp));
    }
    return op !== undefined ? new Prisma.Decimal(new Decimal(op.toString()).toFixed(dp)) : cur;
  };

  const buildTxForState = (s: MockDbState, failJv = false): any => ({
    $executeRaw: async () => 1,
    entitlementOverride: { findFirst: async () => null },
    businessSubscription: {
      findFirst: async () => ({
        id: "sub-1",
        status: "ACTIVE",
        trialEndsAt: null,
        plan: {
          name: "Enterprise",
          entitlements: [{ featureKey: "limit.stock_items", limitValue: 5000, unit: "items" }],
        },
        addons: [],
      }),
    },
    businessSequence: {
      upsert: async ({ where, create }: any) => {
        const key = `${where.businessId_sequenceKey.businessId}:${where.businessId_sequenceKey.sequenceKey}`;
        const val = (s.sequences[key] ?? 0) + 1;
        s.sequences[key] = val;
        return {
          id: nextId("seq"),
          businessId: create.businessId,
          sequenceKey: create.sequenceKey,
          lastValue: val,
        };
      },
    },
    supplier: {
      findFirst: async ({ where }: any) =>
        s.suppliers.find((sup) => sup.id === where.id && sup.businessId === where.businessId) || null,
      update: async ({ where, data }: any) => {
        const sup = s.suppliers.find((x) => x.id === where.id);
        if (!sup) throw new Error("Supplier not found");
        if (data.outstandingDue !== undefined) {
          sup.outstandingDue = applyDecimalOp(sup.outstandingDue, data.outstandingDue, 2);
        }
        if (data.fineGoldBalance !== undefined) {
          sup.fineGoldBalance = applyDecimalOp(sup.fineGoldBalance, data.fineGoldBalance, 3);
        }
        if (data.fineSilverBalance !== undefined) {
          sup.fineSilverBalance = applyDecimalOp(sup.fineSilverBalance, data.fineSilverBalance, 3);
        }
        return { ...sup };
      },
    },
    product: {
      findFirst: async ({ where }: any) =>
        s.products.find((p) => p.businessId === where.businessId && p.name === where.name) || null,
      create: async ({ data }: any) => {
        const prod = { id: nextId("prod"), ...data };
        s.products.push(prod);
        return prod;
      },
    },
    productVariant: {
      upsert: async ({ where, update, create }: any) => {
        const existing = s.productVariants.find(
          (v) =>
            v.productId === where.productId_sku.productId &&
            v.sku === where.productId_sku.sku
        );
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const created = { id: nextId("var"), ...create };
        s.productVariants.push(created);
        return created;
      },
      update: async ({ where, data }: any) => {
        const v = s.productVariants.find((x) => x.id === where.id);
        if (!v) throw new Error("Variant not found");
        Object.assign(v, data);
        return v;
      },
    },
    stockItem: {
      count: async ({ where }: any) =>
        s.stockItems.filter(
          (it) =>
            it.businessId === where.businessId &&
            (!where.status?.not || it.status !== where.status.not)
        ).length,
      findFirst: async ({ where }: any) => {
        const match =
          s.stockItems.find(
            (it) => it.businessId === where.businessId && it.barcode === where.barcode
          ) || null;
        if (!match) return null;
        return {
          ...match,
          variant: match.variantId
            ? s.productVariants.find((v) => v.id === match.variantId) || null
            : null,
        };
      },
      findMany: async ({ where }: any) =>
        s.stockItems
          .filter((it) => {
            if (where.businessId && it.businessId !== where.businessId) return false;
            if (where.supplierId && it.supplierId !== where.supplierId) return false;
            if (where.id?.in && !where.id.in.includes(it.id)) return false;
            return true;
          })
          .map((it) => ({
            ...it,
            variant: it.variantId
              ? s.productVariants.find((v) => v.id === it.variantId) || null
              : null,
          })),
      create: async ({ data }: any) => {
        const row = { id: nextId("stk"), ...data };
        s.stockItems.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = s.stockItems.find((x) => x.id === where.id);
        if (!row) throw new Error("StockItem not found");
        Object.assign(row, data);
        return row;
      },
    },
    stockMovement: {
      create: async ({ data }: any) => {
        const mv = { id: nextId("mv"), ...data };
        s.stockMovements.push(mv);
        return mv;
      },
    },
    purchaseInvoice: {
      findFirst: async ({ where }: any) => {
        const inv =
          s.purchaseInvoices.find((p) => {
            if (where.businessId && p.businessId !== where.businessId) return false;
            if (where.id && p.id !== where.id) return false;
            if (where.invoiceNumber && p.invoiceNumber !== where.invoiceNumber) return false;
            if (where.idempotencyKey && p.idempotencyKey !== where.idempotencyKey) return false;
            if (where.supplierId && p.supplierId !== where.supplierId) return false;
            return true;
          }) || null;
        if (!inv) return null;
        return {
          ...inv,
          items: s.purchaseItems.filter((it) => it.purchaseInvoiceId === inv.id),
        };
      },
      create: async ({ data }: any) => {
        const { items: nestedItems, ...invFields } = data;
        const inv = {
          id: nextId("pur"),
          createdAt: new Date(),
          ...invFields,
        };
        s.purchaseInvoices.push(inv);
        const createdItems: any[] = [];
        for (const it of nestedItems?.create || []) {
          const itemRow = { id: nextId("pitem"), purchaseInvoiceId: inv.id, ...it };
          s.purchaseItems.push(itemRow);
          createdItems.push(itemRow);
        }
        return { ...inv, items: createdItems };
      },
      update: async ({ where, data }: any) => {
        const inv = s.purchaseInvoices.find((x) => x.id === where.id);
        if (!inv) throw new Error("PurchaseInvoice not found");
        Object.assign(inv, data);
        return {
          ...inv,
          items: s.purchaseItems.filter((it) => it.purchaseInvoiceId === inv.id),
        };
      },
    },
    supplierPayment: {
      findFirst: async ({ where }: any) => {
        const pay =
          s.supplierPayments.find((p) => {
            if (where.businessId && p.businessId !== where.businessId) return false;
            if (where.id && p.id !== where.id) return false;
            if (where.idempotencyKey && p.idempotencyKey !== where.idempotencyKey) return false;
            return true;
          }) || null;
        if (!pay) return null;
        return {
          ...pay,
          supplier: s.suppliers.find((sup) => sup.id === pay.supplierId) || null,
        };
      },
      create: async ({ data }: any) => {
        const pay = { id: nextId("spay"), status: "POSTED", ...data };
        s.supplierPayments.push(pay);
        return {
          ...pay,
          supplier: s.suppliers.find((sup) => sup.id === pay.supplierId) || null,
        };
      },
      update: async ({ where, data }: any) => {
        const pay = s.supplierPayments.find((x) => x.id === where.id);
        if (!pay) throw new Error("SupplierPayment not found");
        Object.assign(pay, data);
        return {
          ...pay,
          supplier: s.suppliers.find((sup) => sup.id === pay.supplierId) || null,
        };
      },
    },
    account: {
      findMany: async ({ where }: any) =>
        s.accounts.filter((a) => {
          if (where.businessId && a.businessId !== where.businessId) return false;
          if (where.code?.in && !where.code.in.includes(a.code)) return false;
          return true;
        }),
      findUnique: async ({ where }: any) =>
        where.businessId_code
          ? s.accounts.find(
              (a) =>
                a.businessId === where.businessId_code.businessId &&
                a.code === where.businessId_code.code
            ) || null
          : s.accounts.find((a) => a.id === where.id) || null,
      findFirst: async ({ where }: any) =>
        s.accounts.find(
          (a) =>
            (!where.businessId || a.businessId === where.businessId) &&
            (!where.code || a.code === where.code) &&
            (!where.id || a.id === where.id)
        ) || null,
      create: async ({ data }: any) => {
        const acc = { id: nextId("acc"), ...data };
        s.accounts.push(acc);
        return acc;
      },
      update: async ({ where, data }: any) => {
        const acc = s.accounts.find((x) => x.id === where.id);
        if (!acc) throw new Error("Account missing");
        if (data.currentBalance !== undefined) {
          acc.currentBalance = applyDecimalOp(acc.currentBalance, data.currentBalance, 2);
        }
        return acc;
      },
    },
    journalEntry: {
      findFirst: async ({ where }: any) => {
        const entry =
          s.journalEntries.find((j) => {
            if (where.businessId && j.businessId !== where.businessId) return false;
            if (where.id && j.id !== where.id) return false;
            if (where.voucherNumber && j.voucherNumber !== where.voucherNumber) return false;
            if (where.idempotencyKey && j.idempotencyKey !== where.idempotencyKey) return false;
            return true;
          }) || null;
        if (!entry) return null;
        return {
          ...entry,
          lines: s.journalLines.filter((l) => l.journalEntryId === entry.id),
        };
      },
      findMany: async ({ where }: any) =>
        s.journalEntries
          .filter((j) => {
            if (where.businessId && j.businessId !== where.businessId) return false;
            if (where.transactionType && j.transactionType !== where.transactionType) return false;
            if (where.status && j.status !== where.status) return false;
            return true;
          })
          .map((j) => ({
            ...j,
            lines: s.journalLines.filter((l) => l.journalEntryId === j.id),
          })),
      create: async ({ data }: any) => {
        if (failJv) {
          throw new Error("SIMULATED_ACCOUNTING_DB_FAILURE: Journal write aborted.");
        }
        const { lines: nestedLines, ...entryFields } = data;
        const je = {
          id: nextId("je"),
          status: "POSTED",
          reversedEntryId: null,
          ...entryFields,
        };
        s.journalEntries.push(je);
        const createdLines: any[] = [];
        for (const ln of nestedLines?.create || []) {
          const lnRow = { id: nextId("jl"), journalEntryId: je.id, ...ln };
          s.journalLines.push(lnRow);
          createdLines.push(lnRow);
        }
        return { ...je, lines: createdLines };
      },
      update: async ({ where, data }: any) => {
        const je = s.journalEntries.find((x) => x.id === where.id);
        if (!je) throw new Error("JournalEntry not found");
        Object.assign(je, data);
        return je;
      },
    },
  });

  const cloneState = (src: MockDbState): MockDbState => ({
    accounts: src.accounts.map((a) => ({ ...a, currentBalance: new Prisma.Decimal(a.currentBalance.toString()) })),
    suppliers: src.suppliers.map((sup) => ({
      ...sup,
      outstandingDue: new Prisma.Decimal(sup.outstandingDue.toString()),
      fineGoldBalance: new Prisma.Decimal(sup.fineGoldBalance.toString()),
      fineSilverBalance: new Prisma.Decimal(sup.fineSilverBalance.toString()),
    })),
    products: src.products.map((p) => ({ ...p })),
    productVariants: src.productVariants.map((v) => ({ ...v })),
    stockItems: src.stockItems.map((it) => ({ ...it })),
    stockMovements: src.stockMovements.map((m) => ({ ...m })),
    purchaseInvoices: src.purchaseInvoices.map((p) => ({ ...p })),
    purchaseItems: src.purchaseItems.map((it) => ({ ...it })),
    supplierPayments: src.supplierPayments.map((p) => ({ ...p })),
    journalEntries: src.journalEntries.map((j) => ({ ...j })),
    journalLines: src.journalLines.map((l) => ({ ...l })),
    sequences: { ...src.sequences },
  });

  const runAtomicTx = async <T>(
    fn: (tx: any) => Promise<T>,
    txOpts: { failOnJournalCreate?: boolean } = {}
  ): Promise<T> => {
    const working = cloneState(state);
    const tx = buildTxForState(working, txOpts.failOnJournalCreate ?? opts.failOnJournalCreate);
    const result = await fn(tx);
    // Commit working state back only if callback succeeded without throwing
    Object.assign(state, working);
    return result;
  };

  const getAccountBalance = (code: string) => {
    const acc = state.accounts.find((a) => a.code === code);
    return acc ? new Decimal(acc.currentBalance.toString()).toFixed(2) : null;
  };

  return { state, runAtomicTx, getAccountBalance };
}

describe("Phase 3C: Purchases, Suppliers, Tax Treatment, Returns & Reversals", () => {
  test("1. Multi-item serialized purchase allocates acquisition cost, weights, and fine metal accurately", async () => {
    const env = createMockSupplierPurchaseEnv("biz-3c");

    const res = await env.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-3c",
        branchId: "branch-jaipur-1",
        createdById: "owner-1",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "ZAV-2026-001",
          invoiceDate: "2026-12-20",
          itemsSubtotal: 300001,
          totalMaking: 5000, // Invoice-level making charge allocated across items
          totalGst: 9150.03, // 3% of 305001
          grandTotal: 314151.03,
          amountPaid: 0,
          balanceDue: 314151.03,
          paymentMethod: "Credit",
          inputTaxEligible: true,
          documentUrl: "/api/media/invoices/zav-2026-001.pdf",
          items: [
            {
              description: "22K Kundan Choker",
              category: "Necklaces",
              metal: "GOLD",
              purity: "22K",
              grossWeight: 18.5,
              stoneWeight: 2.5,
              otherDeductions: 0.5,
              // netWeight = 15.500, fineWeight = 15.5 * 22/24 = 14.208
              metalRate: 145000,
              subtotal: 200001,
              trayLocation: "Vault Safe #A",
            },
            {
              description: "18K Diamond Studs Pair",
              category: "Earrings",
              metal: "GOLD",
              purity: "18K",
              grossWeight: 12.0,
              stoneWeight: 1.5,
              // netWeight = 10.500, fineWeight = 10.5 * 0.75 = 7.875
              metalRate: 120000,
              subtotal: 100000,
              stockMode: "single",
              quantity: 3, // Splits evenly into 3 serialized StockItems
              trayLocation: "Tray #1 · Diamond Rings",
            },
          ],
        },
      })
    );

    assert.equal(res.stockItems.length, 4); // 1 choker + 3 serialized studs
    assert.equal(env.state.stockMovements.length, 4);
    assert.equal(res.journalEntry.branchId, "branch-jaipur-1");
    assert.equal(res.journalEntry.transactionType, "PURCHASE");
    assert.equal(res.purchase.documentUrl, "/api/media/invoices/zav-2026-001.pdf");

    // Check weight accuracy on item 1 (choker)
    const choker = res.stockItems[0];
    assert.equal(new Decimal(choker.grossWeight.toString()).toFixed(3), "18.500");
    assert.equal(new Decimal(choker.stoneWeight.toString()).toFixed(3), "2.500");
    assert.equal(new Decimal(choker.otherDeductions.toString()).toFixed(3), "0.500");
    assert.equal(new Decimal(choker.netWeight.toString()).toFixed(3), "15.500");
    assert.equal(new Decimal(choker.fineGoldEq.toString()).toFixed(3), "14.208");

    // Check split weights on the 3 serialized studs sum back to exact line totals
    const studs = res.stockItems.slice(1);
    const studsGrossSum = studs.reduce((s, it) => s.plus(it.grossWeight.toString()), new Decimal(0));
    const studsStoneSum = studs.reduce((s, it) => s.plus(it.stoneWeight.toString()), new Decimal(0));
    const studsNetSum = studs.reduce((s, it) => s.plus(it.netWeight.toString()), new Decimal(0));
    const studsFineSum = studs.reduce((s, it) => s.plus(it.fineGoldEq.toString()), new Decimal(0));
    assert.equal(studsGrossSum.toFixed(3), "12.000");
    assert.equal(studsStoneSum.toFixed(3), "1.500");
    assert.equal(studsNetSum.toFixed(3), "10.500");
    assert.equal(studsFineSum.toFixed(3), "7.875");

    // Total acquisitionCost across all 4 StockItems MUST equal ex-GST Inventory debit (1040) = 305001.00
    const totalAcq = res.stockItems.reduce(
      (s, it) => s.plus(it.acquisitionCost.toString()),
      new Decimal(0)
    );
    assert.equal(totalAcq.toFixed(2), "305001.00");
    assert.equal(env.getAccountBalance("1040"), "305001.00");
    assert.equal(env.getAccountBalance("2040"), "-9150.03"); // Liability debited by ITC
    assert.equal(env.getAccountBalance("2010"), "314151.03");
    assert.equal(new Decimal(env.state.suppliers[0].outstandingDue.toString()).toFixed(2), "314151.03");
  });

  test("2. Partial credit purchase & split Cash / Bank / UPI settlement posts balanced atomic GL", async () => {
    const env = createMockSupplierPurchaseEnv("biz-3c");
    const initCash = new Decimal(env.getAccountBalance("1010")!);
    const initBank = new Decimal(env.getAccountBalance("1020")!);
    const initUpi = new Decimal(env.getAccountBalance("1030")!);

    const res = await env.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-3c",
        branchId: null,
        createdById: "manager-1",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "ZAV-SPLIT-100",
          itemsSubtotal: 200000,
          totalGst: 6000,
          grandTotal: 206000,
          payments: [
            { method: "Cash", amount: 25000 },
            { method: "Bank Transfer", amount: 80000, referenceNo: "NEFT-1122" },
            { method: "UPI", amount: 21000, referenceNo: "UPI-9988" },
            { method: "Credit", amount: 80000 },
          ],
          amountPaid: 126000,
          balanceDue: 80000,
          items: [
            {
              description: "24K 10g Mint Bar",
              metal: "GOLD",
              purity: "24K",
              grossWeight: 10,
              stoneWeight: 0,
              metalRate: 200000,
              subtotal: 200000,
            },
          ],
        },
      })
    );

    assert.equal(res.purchase.paymentMethod, "SPLIT");
    assert.equal(res.purchase.status, "partial");
    assert.equal(res.journalEntry.branchId, null);
    assert.equal(res.journalEntry.transactionType, "PURCHASE");
    assert.equal(env.getAccountBalance("1010"), initCash.minus(25000).toFixed(2));
    assert.equal(env.getAccountBalance("1020"), initBank.minus(80000).toFixed(2));
    assert.equal(env.getAccountBalance("1030"), initUpi.minus(21000).toFixed(2));
    assert.equal(env.getAccountBalance("2010"), "80000.00");
    assert.equal(env.getAccountBalance("1040"), "200000.00");
    assert.equal(env.getAccountBalance("2040"), "-6000.00");
    assert.equal(new Decimal(env.state.suppliers[0].outstandingDue.toString()).toFixed(2), "80000.00");

    // Reject split mismatch
    assert.throws(
      () =>
        validateAndNormalizePurchasePayload({
          supplierId: "sup-1",
          invoiceNumber: "ZAV-BAD-SPLIT",
          itemsSubtotal: 100000,
          totalGst: 3000,
          grandTotal: 103000,
          amountPaid: 50000,
          balanceDue: 53000,
          payments: [{ method: "Cash", amount: 40000 }],
          items: [{ description: "Gold", grossWeight: 10, subtotal: 100000 }],
        }),
      PurchaseValidationError
    );
  });

  test("3. Bulk-weight stock inward & replenishment + ITC (1080) vs Non-ITC (capitalized 1040) tax treatment", async () => {
    // 3A. Business configured with 1080 ITC Receivable + bulk-weight lot
    const envItc = createMockSupplierPurchaseEnv("biz-itc", { includeAccount1080: true });

    const bulk1 = await envItc.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-itc",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "BULK-ITC-01",
          itemsSubtotal: 100000,
          totalGst: 3000,
          grandTotal: 103000,
          amountPaid: 103000,
          balanceDue: 0,
          paymentMethod: "Bank Transfer",
          inputTaxEligible: true,
          items: [
            {
              description: "925 Silver Payal Bulk Lot",
              category: "Anklets",
              metal: "SILVER",
              purity: "925",
              grossWeight: 1000,
              stoneWeight: 20,
              stockMode: "bulk_weight",
              pieceCount: 25,
              barcode: "BLK-PAYAL-925",
              sku: "SKU-PAYAL-925",
              subtotal: 100000,
            },
          ],
        },
      })
    );

    assert.equal(bulk1.stockItems.length, 1);
    assert.equal(envItc.state.productVariants.length, 1);
    assert.equal(envItc.state.productVariants[0].isSerialized, false);
    assert.equal(envItc.state.productVariants[0].attributes.stockMode, "bulk_weight");
    assert.equal(envItc.state.productVariants[0].attributes.pieceCount, 25);
    assert.equal(new Decimal(bulk1.stockItems[0].netWeight.toString()).toFixed(3), "980.000");
    assert.equal(new Decimal(bulk1.stockItems[0].fineGoldEq.toString()).toFixed(3), "906.500"); // 980 * 0.925
    assert.equal(new Decimal(bulk1.stockItems[0].acquisitionCost.toString()).toFixed(2), "100000.00");
    assert.equal(envItc.getAccountBalance("1040"), "100000.00");
    assert.equal(envItc.getAccountBalance("1080"), "3000.00"); // Posted to 1080 ITC Receivable
    assert.equal(envItc.getAccountBalance("2040"), "0.00");

    // Replenish same bulk-weight barcode with second purchase
    await envItc.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-itc",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "BULK-ITC-02",
          itemsSubtotal: 50000,
          totalGst: 1500,
          grandTotal: 51500,
          amountPaid: 0,
          balanceDue: 51500,
          paymentMethod: "Credit",
          inputTaxEligible: true,
          items: [
            {
              description: "925 Silver Payal Bulk Lot",
              category: "Anklets",
              metal: "SILVER",
              purity: "925",
              grossWeight: 500,
              stoneWeight: 0,
              stockMode: "bulk_weight",
              pieceCount: 12,
              barcode: "BLK-PAYAL-925",
              subtotal: 50000,
            },
          ],
        },
      })
    );

    assert.equal(envItc.state.stockItems.length, 1); // Replenished existing bulk item!
    assert.equal(new Decimal(envItc.state.stockItems[0].netWeight.toString()).toFixed(3), "1480.000");
    assert.equal(new Decimal(envItc.state.stockItems[0].acquisitionCost.toString()).toFixed(2), "150000.00");
    assert.equal(envItc.state.productVariants[0].attributes.pieceCount, 37);

    // 3B. Non-ITC purchase (inputTaxEligible: false) capitalizes GST into 1040 & StockItems
    const envNonItc = createMockSupplierPurchaseEnv("biz-nonitc", { includeAccount1080: true });
    const nonItc = await envNonItc.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-nonitc",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "PUR-NONITC-01",
          itemsSubtotal: 100000,
          totalGst: 3000,
          grandTotal: 103000,
          amountPaid: 0,
          balanceDue: 103000,
          paymentMethod: "Credit",
          inputTaxEligible: false,
          items: [
            {
              description: "22K Chain",
              metal: "GOLD",
              purity: "22K",
              grossWeight: 8,
              stoneWeight: 0,
              subtotal: 60000,
            },
            {
              description: "22K Ring",
              metal: "GOLD",
              purity: "22K",
              grossWeight: 5,
              stoneWeight: 0,
              subtotal: 40000,
            },
          ],
        },
      })
    );

    assert.equal(nonItc.purchase.inputTaxEligible, false);
    assert.equal(envNonItc.getAccountBalance("1040"), "103000.00"); // Capitalized!
    assert.equal(envNonItc.getAccountBalance("1080"), "0.00"); // Zero ITC posted
    assert.equal(envNonItc.getAccountBalance("2040"), "0.00");
    const nonItcStockSum = nonItc.stockItems.reduce(
      (s, it) => s.plus(it.acquisitionCost.toString()),
      new Decimal(0)
    );
    assert.equal(nonItcStockSum.toFixed(2), "103000.00"); // 61800 + 41200
  });

  test("4. Supplier overpayment policy, partial payments & payment reversal (reverse_payment)", async () => {
    const env = createMockSupplierPurchaseEnv("biz-3c");
    await env.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-3c",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "PUR-PAY-01",
          itemsSubtotal: 100000,
          totalGst: 3000,
          grandTotal: 103000,
          amountPaid: 0,
          balanceDue: 103000,
          paymentMethod: "Credit",
          items: [{ description: "22K Gold Set", grossWeight: 10, subtotal: 100000 }],
        },
      })
    );

    // Overpayment without allowAdvance must fail
    await assert.rejects(
      () =>
        env.runAtomicTx((tx) =>
          recordSupplierPaymentInTransaction(tx, {
            businessId: "biz-3c",
            payload: {
              supplierId: "sup-1",
              amount: 150000,
              method: "Bank Transfer",
              allowAdvance: false,
            },
          })
        ),
      /VALIDATION_ERROR:/
    );

    // Partial payment of ₹40,000 succeeds
    const partialPay = await env.runAtomicTx((tx) =>
      recordSupplierPaymentInTransaction(tx, {
        businessId: "biz-3c",
        branchId: "branch-1",
        createdById: "acct-1",
        payload: {
          supplierId: "sup-1",
          amount: 40000,
          method: "UPI",
          referenceNo: "UPI-40K-REF",
          idempotencyKey: "pay-40k",
        },
      })
    );

    assert.equal(new Decimal(partialPay.supplier.outstandingDue.toString()).toFixed(2), "63000.00");
    assert.equal(env.getAccountBalance("2010"), "63000.00");
    assert.equal(partialPay.journalEntry.branchId, "branch-1");
    assert.equal(partialPay.journalEntry.transactionType, "SUPPLIER_PAYMENT");

    // Reverse that ₹40,000 payment
    const reversed = await env.runAtomicTx((tx) =>
      reverseSupplierPaymentInTransaction(tx, {
        businessId: "biz-3c",
        createdById: "owner-99",
        payload: {
          action: "reverse_payment",
          paymentId: partialPay.payment.id,
          reason: "UPI settlement failed at clearing bank",
        },
      })
    );

    assert.equal(reversed.payment.status, "REVERSED");
    assert.equal(reversed.payment.reversedById, "owner-99");
    assert.ok(reversed.payment.reversedAt);
    assert.equal(new Decimal(reversed.supplier.outstandingDue.toString()).toFixed(2), "103000.00");
    assert.equal(env.getAccountBalance("2010"), "103000.00");
    assert.equal(env.getAccountBalance("1030"), "0.00"); // UPI cashpool restored
    assert.equal(reversed.reversalJournalEntry.reversesEntryId, partialPay.journalEntry.id);

    // Double reversal must be blocked
    await assert.rejects(
      () =>
        env.runAtomicTx((tx) =>
          reverseSupplierPaymentInTransaction(tx, {
            businessId: "biz-3c",
            payload: {
              action: "reverse_payment",
              paymentId: partialPay.payment.id,
              reason: "Attempt duplicate reversal",
            },
          })
        ),
      /REVERSAL_CONFLICT:/
    );

    // Overpayment with allowAdvance: true succeeds
    const advPay = await env.runAtomicTx((tx) =>
      recordSupplierPaymentInTransaction(tx, {
        businessId: "biz-3c",
        payload: {
          supplierId: "sup-1",
          amount: 120000,
          method: "Bank Transfer",
          allowAdvance: true,
        },
      })
    );
    assert.equal(new Decimal(advPay.supplier.outstandingDue.toString()).toFixed(2), "-17000.00");
  });

  test("5. Duplicate invoiceNumber / idempotencyKey rejection + SSRF-safe documentUrl validation", async () => {
    // URL safety checks
    assert.equal(validateSafeDocumentUrl("https://cdn.jewelbox.in/bills/bill-1.pdf"), "https://cdn.jewelbox.in/bills/bill-1.pdf");
    assert.equal(validateSafeDocumentUrl("/api/media/invoices/inv-99.jpg"), "/api/media/invoices/inv-99.jpg");
    assert.equal(validateSafeDocumentUrl(""), null);

    const badUrls = [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "http://cdn.jewelbox.in/bill.pdf",
      "https://user:pass@cdn.jewelbox.in/bill.pdf",
      "https://localhost/secret",
      "https://127.0.0.1:8080/admin",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.5/internal.pdf",
      "https://192.168.1.10/assay.pdf",
      "https://172.16.5.4/doc.pdf",
      "https://[::1]/loopback",
      "https://[::ffff:169.254.169.254]/meta",
      "/api/media/../../etc/passwd",
      "/other/route/file.pdf",
    ];
    for (const bad of badUrls) {
      assert.throws(
        () => validateSafeDocumentUrl(bad),
        PurchaseValidationError,
        `Expected documentUrl '${bad}' to be rejected`
      );
    }

    const env = createMockSupplierPurchaseEnv("biz-3c");
    await env.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-3c",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "DUP-INV-001",
          idempotencyKey: "idem-dup-001",
          itemsSubtotal: 50000,
          totalGst: 1500,
          grandTotal: 51500,
          amountPaid: 51500,
          balanceDue: 0,
          paymentMethod: "Cash",
          items: [{ description: "22K Ring", grossWeight: 5, subtotal: 50000 }],
        },
      })
    );

    // Same invoiceNumber, different idempotencyKey -> 409 DUPLICATE_SUBMISSION
    await assert.rejects(
      () =>
        env.runAtomicTx((tx) =>
          createPurchaseInTransaction(tx, {
            businessId: "biz-3c",
            payload: {
              supplierId: "sup-1",
              invoiceNumber: "DUP-INV-001",
              idempotencyKey: "idem-dup-002",
              itemsSubtotal: 50000,
              totalGst: 1500,
              grandTotal: 51500,
              amountPaid: 51500,
              balanceDue: 0,
              paymentMethod: "Cash",
              items: [{ description: "22K Ring", grossWeight: 5, subtotal: 50000 }],
            },
          })
        ),
      /DUPLICATE_SUBMISSION:/
    );

    // Different invoiceNumber, same idempotencyKey -> 409 DUPLICATE_SUBMISSION
    await assert.rejects(
      () =>
        env.runAtomicTx((tx) =>
          createPurchaseInTransaction(tx, {
            businessId: "biz-3c",
            payload: {
              supplierId: "sup-1",
              invoiceNumber: "DUP-INV-002",
              idempotencyKey: "idem-dup-001",
              itemsSubtotal: 50000,
              totalGst: 1500,
              grandTotal: 51500,
              amountPaid: 51500,
              balanceDue: 0,
              paymentMethod: "Cash",
              items: [{ description: "22K Ring", grossWeight: 5, subtotal: 50000 }],
            },
          })
        ),
      /DUPLICATE_SUBMISSION:/
    );
  });

  test("6. Purchase return hardening (excessive/duplicate guard) & atomic rollback on accounting failure", async () => {
    const env = createMockSupplierPurchaseEnv("biz-3c");
    const created = await env.runAtomicTx((tx) =>
      createPurchaseInTransaction(tx, {
        businessId: "biz-3c",
        payload: {
          supplierId: "sup-1",
          invoiceNumber: "RET-INV-001",
          itemsSubtotal: 100000,
          totalGst: 3000,
          grandTotal: 103000,
          amountPaid: 0,
          balanceDue: 103000,
          paymentMethod: "Credit",
          items: [
            { description: "22K Item A", grossWeight: 6, subtotal: 60000 },
            { description: "22K Item B", grossWeight: 4, subtotal: 40000 },
          ],
        },
      })
    );

    const itemA = created.stockItems[0];
    const itemB = created.stockItems[1];

    // 6A. Atomic rollback when accounting posting throws during purchase return
    await assert.rejects(
      () =>
        env.runAtomicTx(
          (tx) =>
            processPurchaseReturnInTransaction(tx, {
              businessId: "biz-3c",
              payload: {
                action: "purchase_return",
                purchaseId: created.purchase.id,
                stockItemIds: [itemA.id],
                returnAmount: 61800,
                gstReversed: 1800,
                refundMode: "PAYABLE_CREDIT",
                reason: "Hallmark weight short",
                idempotencyKey: "ret-atomic-1",
              },
            }),
          { failOnJournalCreate: true }
        ),
      /SIMULATED_ACCOUNTING_DB_FAILURE/
    );

    // Verify zero partial state mutation after rollback!
    assert.equal(env.state.stockItems[0].status, "IN_SHOWCASE");
    assert.equal(env.state.stockMovements.length, 2); // Only the 2 initial inward movements
    assert.equal(new Decimal(env.state.suppliers[0].outstandingDue.toString()).toFixed(2), "103000.00");
    assert.equal(env.getAccountBalance("1040"), "100000.00");

    // 6B. Valid partial return of Item A succeeds
    const ret1 = await env.runAtomicTx((tx) =>
      processPurchaseReturnInTransaction(tx, {
        businessId: "biz-3c",
        branchId: "branch-1",
        payload: {
          action: "purchase_return",
          purchaseId: created.purchase.id,
          stockItemIds: [itemA.id],
          returnAmount: 61800,
          gstReversed: 1800,
          refundMode: "PAYABLE_CREDIT",
          reason: "Hallmark weight short",
          idempotencyKey: "ret-1",
        },
      })
    );

    assert.equal(env.state.stockItems[0].status, "RETURNED_TO_SUPPLIER");
    assert.equal(env.state.stockItems[1].status, "IN_SHOWCASE");
    assert.equal(new Decimal(ret1.purchase.balanceDue.toString()).toFixed(2), "41200.00");
    assert.equal(new Decimal(env.state.suppliers[0].outstandingDue.toString()).toFixed(2), "41200.00");
    assert.equal(env.getAccountBalance("1040"), "40000.00");
    assert.equal(env.getAccountBalance("2040"), "-1200.00");

    // 6C. Duplicate idempotencyKey return rejected
    await assert.rejects(
      () =>
        env.runAtomicTx((tx) =>
          processPurchaseReturnInTransaction(tx, {
            businessId: "biz-3c",
            payload: {
              action: "purchase_return",
              purchaseId: created.purchase.id,
              stockItemIds: [itemB.id],
              returnAmount: 41200,
              gstReversed: 1200,
              idempotencyKey: "ret-1",
            },
          })
        ),
      /DUPLICATE_SUBMISSION:/
    );

    // 6D. Returning already-returned stock item rejected
    await assert.rejects(
      () =>
        env.runAtomicTx((tx) =>
          processPurchaseReturnInTransaction(tx, {
            businessId: "biz-3c",
            payload: {
              action: "purchase_return",
              purchaseId: created.purchase.id,
              stockItemIds: [itemA.id],
              returnAmount: 10000,
              gstReversed: 0,
              idempotencyKey: "ret-dup-stock",
            },
          })
        ),
      /CONFLICT_STOCK_STATUS:/
    );

    // 6E. Excessive cumulative return (> remaining 41200) rejected
    await assert.rejects(
      () =>
        env.runAtomicTx((tx) =>
          processPurchaseReturnInTransaction(tx, {
            businessId: "biz-3c",
            payload: {
              action: "purchase_return",
              purchaseId: created.purchase.id,
              stockItemIds: [itemB.id],
              returnAmount: 50000,
              gstReversed: 1000,
              idempotencyKey: "ret-excessive",
            },
          })
        ),
      /VALIDATION_ERROR: Excessive purchase return/
    );
  });

  test("7. Supplier statement builds chronological running ledger across purchases, payments, and reversals", () => {
    const stmt = buildSupplierStatement(
      {
        id: "sup-1",
        name: "Zaveri Bullion",
        outstandingBalanceINR: 80000,
        fineGoldBalanceGrams: 12.5,
        fineSilverBalanceGrams: 0,
      },
      [
        {
          id: "p1",
          supplierId: "sup-1",
          invoiceNumber: "INV-01",
          invoiceDate: "2026-12-01",
          createdAt: "2026-12-01T10:00:00Z",
          grandTotal: 100000,
          amountPaid: 20000,
          balanceDue: 80000,
          status: "partial",
        },
      ],
      [
        {
          id: "pay1",
          supplierId: "sup-1",
          amount: 30000,
          method: "Bank Transfer",
          voucherNumber: "SPAY-001",
          date: "2026-12-02T10:00:00Z",
          status: "REVERSED",
          reversedAt: "2026-12-03T10:00:00Z",
        },
      ]
    );

    assert.equal(stmt.entries.length, 3);
    assert.equal(stmt.entries[0].runningBalanceINR, 80000);
    assert.equal(stmt.entries[1].runningBalanceINR, 50000);
    assert.equal(stmt.entries[2].runningBalanceINR, 80000);
    assert.equal(stmt.totalPaymentsPostedINR, 30000);
    assert.equal(stmt.totalPaymentsReversedINR, 30000);
  });
});
