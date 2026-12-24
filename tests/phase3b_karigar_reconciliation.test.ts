import { test, describe } from "node:test";
import assert from "node:assert";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { STANDARD_COA_ACCOUNTS } from "../src/lib/accounting/journalService";
import {
  buildKarigarReconciliationStatement,
  computeAllowedWastageGrams,
  computeFineWeight,
  computeJobCardOverdueStatus,
  computeLabourValuation,
  computePhysicalToFine,
  resolveMetalFineness,
} from "../src/modules/karigar/reconciliation";
import {
  adjustWastageInTransaction,
  createJobCardInTransaction,
  issueMetalInTransaction,
  payLabourInTransaction,
  receiveOrnamentInTransaction,
  returnScrapInTransaction,
  type KarigarServiceContext,
} from "../src/modules/karigar/service";
import type { JobCard, Karigar, KarigarTransaction } from "../src/modules/karigar/types";

/**
 * In-memory mock Prisma transaction client with row-level lock serialization
 * (simulating PostgreSQL SELECT ... FOR UPDATE behavior) and zero DB dependency.
 */
function createMockKarigarDb(businessId: string) {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const karigars: any[] = [];
  const karigarTxns: any[] = [];
  const jobCards: any[] = [];
  const products: any[] = [];
  const stockItems: any[] = [];
  const stockMovements: any[] = [];
  const journalEntries: any[] = [];
  const journalLines: any[] = [];
  const accounts = STANDARD_COA_ACCOUNTS.map((a) => ({
    id: nextId("acc"),
    businessId,
    code: a.code,
    name: a.name,
    type: a.type,
    currentBalance: new Prisma.Decimal(a.openingBalance),
  }));

  // Per-karigar async mutex to test concurrent row locks realistically
  const locks = new Map<string, Promise<void>>();
  async function acquireLock(key: string, fn: () => Promise<any>) {
    const prev = locks.get(key) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((r) => {
      release = r;
    });
    locks.set(key, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  function buildTx(activeLockKeys: Set<string>) {
    let seqNum = 100;
    const tx: any = {
      $executeRaw: async (strings: TemplateStringsArray, ...values: any[]) => {
        const sql = strings.join("?");
        if (sql.includes("FOR UPDATE") && values[0]) {
          const lockId = String(values[0]);
          activeLockKeys.add(lockId);
        }
        return 1;
      },
      businessSequence: {
        upsert: async () => ({ lastValue: ++seqNum }),
      },
      karigar: {
        findFirst: async ({ where }: any) => {
          const found = karigars.find(
            (k) => k.id === where.id && (!where.businessId || k.businessId === where.businessId)
          );
          return found ? { ...found } : null;
        },
        update: async ({ where, data }: any) => {
          const k = karigars.find((x) => x.id === where.id)!;
          if (data.pureGoldBalanceGrams?.increment !== undefined) {
            k.pureGoldBalanceGrams = new Prisma.Decimal(
              new Decimal(k.pureGoldBalanceGrams.toString())
                .plus(data.pureGoldBalanceGrams.increment.toString())
                .toFixed(3)
            );
          }
          if (data.pureGoldBalanceGrams?.decrement !== undefined) {
            k.pureGoldBalanceGrams = new Prisma.Decimal(
              new Decimal(k.pureGoldBalanceGrams.toString())
                .minus(data.pureGoldBalanceGrams.decrement.toString())
                .toFixed(3)
            );
          }
          if (data.pureSilverBalance?.increment !== undefined) {
            k.pureSilverBalance = new Prisma.Decimal(
              new Decimal(k.pureSilverBalance.toString())
                .plus(data.pureSilverBalance.increment.toString())
                .toFixed(3)
            );
          }
          if (data.pureSilverBalance?.decrement !== undefined) {
            k.pureSilverBalance = new Prisma.Decimal(
              new Decimal(k.pureSilverBalance.toString())
                .minus(data.pureSilverBalance.decrement.toString())
                .toFixed(3)
            );
          }
          if (data.labourBalanceDue?.increment !== undefined) {
            k.labourBalanceDue = new Prisma.Decimal(
              new Decimal(k.labourBalanceDue.toString())
                .plus(data.labourBalanceDue.increment.toString())
                .toFixed(2)
            );
          }
          if (data.labourBalanceDue?.decrement !== undefined) {
            k.labourBalanceDue = new Prisma.Decimal(
              new Decimal(k.labourBalanceDue.toString())
                .minus(data.labourBalanceDue.decrement.toString())
                .toFixed(2)
            );
          }
          return { ...k };
        },
      },
      karigarTransaction: {
        findFirst: async ({ where }: any) => {
          return (
            karigarTxns.find((t) => {
              if (where.karigarId && t.karigarId !== where.karigarId) return false;
              if (where.idempotencyKey && t.idempotencyKey !== where.idempotencyKey) return false;
              if (where.huid && t.huid !== where.huid) return false;
              if (where.karigar?.businessId) {
                const owner = karigars.find((k) => k.id === t.karigarId);
                if (!owner || owner.businessId !== where.karigar.businessId) return false;
              }
              return true;
            }) || null
          );
        },
        findMany: async ({ where }: any) => {
          return karigarTxns.filter((t) => {
            if (where.karigarId && t.karigarId !== where.karigarId) return false;
            if (where.jobCardId && t.jobCardId !== where.jobCardId) return false;
            return true;
          });
        },
        create: async ({ data }: any) => {
          const owner = karigars.find((k) => k.id === data.karigarId);
          const txn = {
            id: nextId("ktx"),
            date: new Date(),
            ...data,
            karigar: owner ? { name: owner.name } : undefined,
          };
          karigarTxns.push(txn);
          return txn;
        },
      },
      jobCard: {
        findFirst: async ({ where }: any) => {
          const found = jobCards.find(
            (jc) => jc.id === where.id && (!where.businessId || jc.businessId === where.businessId)
          );
          return found ? { ...found } : null;
        },
        create: async ({ data }: any) => {
          const jc = {
            id: nextId("jc"),
            createdAt: new Date(),
            status: "created",
            returnedFineWeightGrams: new Prisma.Decimal("0.000"),
            ...data,
          };
          jobCards.push(jc);
          return { ...jc };
        },
        update: async ({ where, data }: any) => {
          const jc = jobCards.find((x) => x.id === where.id)!;
          if (data.issuedFineWeightGrams?.increment !== undefined) {
            jc.issuedFineWeightGrams = new Prisma.Decimal(
              new Decimal(jc.issuedFineWeightGrams.toString())
                .plus(data.issuedFineWeightGrams.increment.toString())
                .toFixed(3)
            );
          }
          for (const [k, v] of Object.entries(data)) {
            if (k !== "issuedFineWeightGrams") {
              jc[k] = v;
            }
          }
          return { ...jc };
        },
      },
      product: {
        findFirst: async ({ where }: any) =>
          products.find((p) => p.businessId === where.businessId && p.name === where.name) || null,
        create: async ({ data }: any) => {
          const p = { id: nextId("prod"), ...data };
          products.push(p);
          return p;
        },
      },
      stockItem: {
        findFirst: async ({ where }: any) =>
          stockItems.find((s) => {
            if (where.id && s.id !== where.id) return false;
            if (where.businessId && s.businessId !== where.businessId) return false;
            if (where.barcode && s.barcode !== where.barcode) return false;
            if (where.huid && s.huid !== where.huid) return false;
            return true;
          }) || null,
        create: async ({ data }: any) => {
          const s = { id: nextId("stk"), ...data };
          stockItems.push(s);
          return s;
        },
        update: async ({ where, data }: any) => {
          const s = stockItems.find((x) => x.id === where.id)!;
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === "object" && "increment" in (v as any)) {
              s[k] = new Prisma.Decimal(
                new Decimal(s[k].toString()).plus((v as any).increment.toString()).toFixed(3)
              );
            } else {
              s[k] = v;
            }
          }
          return { ...s };
        },
      },
      stockMovement: {
        create: async ({ data }: any) => {
          const m = { id: nextId("mov"), timestamp: new Date(), ...data };
          stockMovements.push(m);
          return m;
        },
      },
      account: {
        findMany: async ({ where }: any) => {
          const codes: string[] | undefined = where?.code?.in;
          return accounts.filter(
            (a) => a.businessId === where.businessId && (!codes || codes.includes(a.code))
          );
        },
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
        createMany: async () => ({ count: 0 }),
        update: async ({ where, data }: any) => {
          const a = accounts.find((x) => x.id === where.id)!;
          if (data.currentBalance?.increment !== undefined) {
            a.currentBalance = new Prisma.Decimal(
              new Decimal(a.currentBalance.toString())
                .plus(data.currentBalance.increment.toString())
                .toFixed(2)
            );
          }
          return a;
        },
      },
      journalEntry: {
        findFirst: async ({ where }: any) =>
          journalEntries.find(
            (je) =>
              je.businessId === where.businessId &&
              where.idempotencyKey &&
              je.idempotencyKey === where.idempotencyKey
          ) || null,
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
    };
    return tx;
  }

  return {
    seedKarigar(overrides: Partial<any> = {}) {
      const k = {
        id: nextId("kar"),
        businessId,
        name: "Gopal Babu",
        phone: "+91 9828011223",
        workshopCity: "Jaipur",
        specialty: "Kundan & Bangles",
        pureGoldBalanceGrams: new Prisma.Decimal("0.000"),
        pureSilverBalance: new Prisma.Decimal("0.000"),
        labourBalanceDue: new Prisma.Decimal("0.00"),
        status: "active",
        ...overrides,
      };
      karigars.push(k);
      return k;
    },
    seedVaultStock(overrides: Partial<any> = {}) {
      const s = {
        id: nextId("stk"),
        businessId,
        barcode: `VLT-${seq}`,
        sku: `VLT-${seq}`,
        title: "24K Bullion Bar",
        metal: "GOLD",
        purityKey: "24K",
        grossWeight: new Prisma.Decimal("200.000"),
        stoneWeight: new Prisma.Decimal("0.000"),
        otherDeductions: new Prisma.Decimal("0.000"),
        netWeight: new Prisma.Decimal("200.000"),
        fineGoldEq: new Prisma.Decimal("200.000"),
        acquisitionCost: new Prisma.Decimal("1500000.00"),
        trayLocation: "Main Vault",
        status: "IN_VAULT",
        variant: { isSerialized: false, attributes: { stockMode: "bulk_weight" } },
        ...overrides,
      };
      stockItems.push(s);
      return s;
    },
    async runTx<T>(lockKey: string, fn: (tx: any) => Promise<T>): Promise<T> {
      return acquireLock(lockKey, async () => {
        const activeLocks = new Set<string>();
        const tx = buildTx(activeLocks);
        return fn(tx);
      });
    },
    txDirect() {
      return buildTx(new Set());
    },
    inspect() {
      return {
        karigars,
        karigarTxns,
        jobCards,
        stockItems,
        stockMovements,
        journalEntries,
        journalLines,
        accounts,
      };
    },
  };
}

describe("Phase 3B: Karigar Metal Custody, Wastage Approval & Labour Reconciliation", () => {
  const businessId = "biz-jaipur-01";
  const ownerCtx: KarigarServiceContext = {
    businessId,
    userId: "user-owner-1",
    branchId: "branch-johari",
    role: "OWNER",
  };
  const managerCtx: KarigarServiceContext = {
    businessId,
    userId: "user-mgr-1",
    branchId: "branch-johari",
    role: "MANAGER",
  };
  const karigarMgrCtx: KarigarServiceContext = {
    businessId,
    userId: "user-kmgr-1",
    branchId: "branch-johari",
    role: "KARIGAR_MANAGER",
  };

  test("1. Gold, silver, and mixed purity conversions via Decimal.js (physical vs fine vs labour)", async () => {
    // Pure calculation checks
    assert.strictEqual(resolveMetalFineness({ metal: "gold", purity: "24K" }).toString(), "1");
    assert.strictEqual(resolveMetalFineness({ metal: "gold", purity: "22K (916)" }).toString(), "0.9167");
    assert.strictEqual(resolveMetalFineness({ metal: "gold", purity: "18K (750)" }).toString(), "0.75");
    assert.strictEqual(resolveMetalFineness({ metal: "gold", purity: "14K (585)" }).toString(), "0.5833");
    assert.strictEqual(resolveMetalFineness({ metal: "silver", purity: "999" }).toString(), "0.999");
    assert.strictEqual(resolveMetalFineness({ metal: "silver", purity: "925 Sterling" }).toString(), "0.925");
    assert.strictEqual(resolveMetalFineness({ metal: "gold", fineness: 995 }).toString(), "0.995");
    assert.strictEqual(resolveMetalFineness({ metal: "gold", fineness: "91.6" }).toString(), "0.916");

    const conv22k = computePhysicalToFine({
      metal: "gold",
      grossWeight: 52.5,
      stoneWeight: 2.0,
      otherDeductions: 0.5,
      purity: "22K (916)",
    });
    assert.strictEqual(conv22k.netWeight.toFixed(3), "50.000");
    assert.strictEqual(conv22k.fineWeight.toFixed(3), "45.835");

    const convSilver = computeFineWeight(100, resolveMetalFineness({ metal: "silver", purity: "925" }));
    assert.strictEqual(convSilver.toFixed(3), "92.500");

    // Labour valuation remains strictly monetary (INR, 2 decimals)
    assert.strictEqual(
      computeLabourValuation({ netWeight: 48.125, labourRate: 450, labourType: "per_gram" }).toFixed(2),
      "21656.25"
    );
    assert.strictEqual(
      computeLabourValuation({ netWeight: 48.125, labourRate: 25000, labourType: "fixed" }).toFixed(2),
      "25000.00"
    );

    // Transactional isolation of Gold & Silver on same karigar
    const db = createMockKarigarDb(businessId);
    const karigar = db.seedKarigar({ name: "Mixed Metal Master" });
    const tx = db.txDirect();

    // Issue 50g of 22K gold (auto-converted to 45.835g pure fine) + 200g of 999 silver (199.800g fine)
    await issueMetalInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      metal: "gold",
      grossWeight: 50,
      purity: "22K (916)",
      fineWeight: 0,
      ornamentOrderName: "22K Gold Ring",
    });
    await issueMetalInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      metal: "silver",
      grossWeight: 200,
      purity: "999 Fine Silver",
      fineWeight: 0,
      ornamentOrderName: "925 Silver Payal",
    });

    // Receive 40g 18K gold ornament (30.000g fine) & 100g 925 silver ornament (92.500g fine)
    await receiveOrnamentInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      metal: "gold",
      ornamentName: "18K Diamond Ring",
      grossWeight: 42,
      stoneWeight: 2,
      netWeight: 40,
      purity: "18K (750)",
      labourCharges: 4000,
      huid: "HUID18K1",
    });
    await receiveOrnamentInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      metal: "silver",
      ornamentName: "925 Sterling Payal",
      grossWeight: 100,
      netWeight: 100,
      purity: "925 Sterling",
      labourCharges: 1500,
      huid: "SILV925A",
    });

    const snap = db.inspect();
    const updated = snap.karigars[0];
    assert.strictEqual(new Decimal(updated.pureGoldBalanceGrams.toString()).toFixed(3), "15.835");
    assert.strictEqual(new Decimal(updated.pureSilverBalance.toString()).toFixed(3), "107.300");
    assert.strictEqual(new Decimal(updated.labourBalanceDue.toString()).toFixed(2), "5500.00");
  });

  test("2. Partial batch returns, JobCard custody balance tracking & negative balance prevention", async () => {
    const db = createMockKarigarDb(businessId);
    const karigar = db.seedKarigar({ name: "Bangle Karigar" });
    const tx = db.txDirect();

    const jc = await createJobCardInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      karigarName: karigar.name,
      category: "Bangles",
      title: "4pc 22K Bridal Bangles",
      description: "2 batches of 2 bangles",
      metal: "gold",
      targetGrossWeight: 109,
      targetNetWeight: 109,
      purity: "22K (916)",
      issuedFineWeightGrams: 100,
      expectedDeliveryDate: "2026-12-30",
      labourRate: 500,
      labourType: "per_gram",
      allowedWastagePercent: 1.5,
    });

    assert.strictEqual(new Decimal(jc.issuedFineWeightGrams.toString()).toFixed(3), "100.000");

    // Batch 1: 50g 22K net -> 45.835g fine
    const b1 = await receiveOrnamentInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      jobCardId: jc.id,
      metal: "gold",
      ornamentName: "22K Bridal Bangles Batch 1 (2 pcs)",
      grossWeight: 50,
      netWeight: 50,
      purity: "22K (916)",
      labourCharges: 25000,
      huid: "BANGLE01",
      barcode: "KAR-B1-001",
    });
    assert.strictEqual(b1.jobCard.status, "in_production");
    assert.strictEqual(new Decimal(b1.jobCard.returnedFineWeightGrams.toString()).toFixed(3), "45.835");

    // Batch 2: 50g 22K net -> 45.835g fine (total returned = 91.670g, remaining = 8.330g)
    const b2 = await receiveOrnamentInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      jobCardId: jc.id,
      metal: "gold",
      ornamentName: "22K Bridal Bangles Batch 2 (2 pcs)",
      grossWeight: 50,
      netWeight: 50,
      purity: "22K (916)",
      labourCharges: 25000,
      huid: "BANGLE02",
      barcode: "KAR-B2-002",
    });
    assert.strictEqual(b2.jobCard.status, "in_production");
    assert.strictEqual(new Decimal(b2.jobCard.returnedFineWeightGrams.toString()).toFixed(3), "91.670");

    // Negative balance guard: attempting to receive 10g fine when only 8.330g remains must reject
    await assert.rejects(
      () =>
        receiveOrnamentInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          jobCardId: jc.id,
          metal: "gold",
          ornamentName: "Over-return ornament",
          grossWeight: 10,
          netWeight: 10,
          purity: "24K",
          labourCharges: 0,
          huid: "OVER001",
        }),
      /CONFLICT_CUSTODY_BALANCE/
    );

    // Metal mismatch guard: cannot receive silver against a gold JobCard
    await assert.rejects(
      () =>
        receiveOrnamentInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          jobCardId: jc.id,
          metal: "silver",
          ornamentName: "Silver test",
          grossWeight: 5,
          netWeight: 5,
          purity: "925",
          labourCharges: 0,
        }),
      /VALIDATION_ERROR: Metal mismatch/
    );

    // Karigar custody balance must remain exact 8.330g
    const snap = db.inspect();
    assert.strictEqual(
      new Decimal(snap.karigars[0].pureGoldBalanceGrams.toString()).toFixed(3),
      "8.330"
    );
  });

  test("3. Scrap recovery (RETURN_SCRAP) settles custody and optionally restores vault stock", async () => {
    const db = createMockKarigarDb(businessId);
    const karigar = db.seedKarigar({ name: "Chain Maker" });
    const vaultBar = db.seedVaultStock({
      grossWeight: new Prisma.Decimal("100.000"),
      netWeight: new Prisma.Decimal("100.000"),
      fineGoldEq: new Prisma.Decimal("100.000"),
    });
    const tx = db.txDirect();

    const jc = await createJobCardInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      karigarName: karigar.name,
      category: "Chains",
      title: "22K Rope Chain",
      description: "Chain work",
      metal: "gold",
      targetGrossWeight: 50,
      targetNetWeight: 50,
      purity: "22K (916)",
      issuedFineWeightGrams: 50,
      expectedDeliveryDate: "2026-12-30",
      labourRate: 400,
      labourType: "per_gram",
      allowedWastagePercent: 1.0,
      sourceStockItemId: vaultBar.id,
    });

    await receiveOrnamentInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      jobCardId: jc.id,
      metal: "gold",
      ornamentName: "22K Rope Chain",
      grossWeight: 48,
      netWeight: 48,
      purity: "22K (916)",
      labourCharges: 19200,
      huid: "CHAIN916",
    });
    // 48 * 0.9167 = 44.002g fine returned; remaining = 5.998g

    // Return 6.000g of 22K scrap (5.500g fine) back to vault lot
    const scrapRes = await returnScrapInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      jobCardId: jc.id,
      metal: "gold",
      grossWeight: 6.0,
      netWeight: 6.0,
      purity: "22K (916)",
      targetStockItemId: vaultBar.id,
      notes: "22K filings recovered",
    });

    assert.strictEqual(scrapRes.txn.type, "RETURN_SCRAP");
    assert.strictEqual(new Decimal(scrapRes.txn.fineWeightDelta.toString()).toFixed(3), "-5.500");
    assert.strictEqual(new Decimal(scrapRes.karigar.pureGoldBalanceGrams.toString()).toFixed(3), "0.498");
    assert.strictEqual(
      new Decimal(scrapRes.jobCard.returnedFineWeightGrams.toString()).toFixed(3),
      "49.502"
    );

    // Excess scrap return beyond 0.498g remaining is rejected
    await assert.rejects(
      () =>
        returnScrapInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          jobCardId: jc.id,
          metal: "gold",
          grossWeight: 1.0,
          netWeight: 1.0,
          purity: "24K",
        }),
      /CONFLICT_CUSTODY_BALANCE/
    );
  });

  test("4. Excess wastage rejected without supervisor approval & allowed when approved", async () => {
    const db = createMockKarigarDb(businessId);
    const karigar = db.seedKarigar({ name: "Jadau Artisan" });
    const tx = db.txDirect();

    const jc = await createJobCardInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      karigarName: karigar.name,
      category: "Necklace",
      title: "22K Jadau Choker",
      description: "Intricate setting",
      metal: "gold",
      targetGrossWeight: 100,
      targetNetWeight: 100,
      purity: "22K (916)",
      issuedFineWeightGrams: 100,
      expectedDeliveryDate: "2026-12-30",
      labourRate: 30000,
      labourType: "fixed",
      allowedWastagePercent: 1.2, // Max 1.200g allowed without override
    });

    assert.strictEqual(computeAllowedWastageGrams(100, 1.2).toFixed(3), "1.200");

    // Receive finished ornament (98.000g fine) leaving 2.000g remaining
    await receiveOrnamentInTransaction(tx, karigarMgrCtx, {
      karigarId: karigar.id,
      jobCardId: jc.id,
      metal: "gold",
      ornamentName: "22K Jadau Choker",
      grossWeight: 98,
      netWeight: 98,
      purity: "24K",
      labourCharges: 30000,
      huid: "JADAU916",
    });

    // 1. Within allowance (1.000g <= 1.200g): KARIGAR_MANAGER succeeds
    const within = await adjustWastageInTransaction(tx, karigarMgrCtx, {
      karigarId: karigar.id,
      jobCardId: jc.id,
      metal: "gold",
      wastageGrams: 1.0,
      notes: "Standard filing loss",
    });
    assert.strictEqual(within.txn.type, "WASTAGE_ADJUSTMENT");

    // 2. Cumulative wastage now 1.000 + 0.500 = 1.500g > 1.200g!
    // KARIGAR_MANAGER lacks OVERRIDE_MAKING_CHARGES / MANAGE_EMPLOYEES -> REJECTED even with ID
    await assert.rejects(
      () =>
        adjustWastageInTransaction(tx, karigarMgrCtx, {
          karigarId: karigar.id,
          jobCardId: jc.id,
          metal: "gold",
          wastageGrams: 0.5,
          wastageApprovedById: "user-kmgr-1",
        }),
      /Security Exception:/
    );

    // 3. MANAGER has OVERRIDE_MAKING_CHARGES, but missing wastageApprovedById -> REJECTED
    await assert.rejects(
      () =>
        adjustWastageInTransaction(tx, managerCtx, {
          karigarId: karigar.id,
          jobCardId: jc.id,
          metal: "gold",
          wastageGrams: 0.5,
        }),
      /VALIDATION_ERROR: Excess wastage/
    );

    // 4. MANAGER WITH wastageApprovedById -> ALLOWED and settles custody!
    const approved = await adjustWastageInTransaction(tx, managerCtx, {
      karigarId: karigar.id,
      jobCardId: jc.id,
      metal: "gold",
      wastageGrams: 0.5,
      wastageApprovedById: managerCtx.userId,
      notes: "Manager approved extra polish loss",
    });
    assert.strictEqual(approved.txn.wastageApprovedById, managerCtx.userId);
    assert.strictEqual(new Decimal(approved.karigar.pureGoldBalanceGrams.toString()).toFixed(3), "0.500");
  });

  test("5. Duplicate finished-goods intake rejected (idempotencyKey, barcode, and HUID)", async () => {
    const db = createMockKarigarDb(businessId);
    const karigar = db.seedKarigar({
      name: "Ring Specialist",
      pureGoldBalanceGrams: new Prisma.Decimal("50.000"),
    });
    const tx = db.txDirect();

    const first = await receiveOrnamentInTransaction(tx, ownerCtx, {
      karigarId: karigar.id,
      metal: "gold",
      ornamentName: "22K Engagement Ring",
      grossWeight: 10,
      netWeight: 10,
      purity: "22K (916)",
      labourCharges: 3500,
      barcode: "KRG-RING-101",
      huid: "ab12cd",
      idempotencyKey: "rcv-idem-001",
    });

    assert.strictEqual(first.stockItem.barcode, "KRG-RING-101");
    assert.strictEqual(first.stockItem.huid, "AB12CD");
    assert.strictEqual(db.inspect().stockMovements.length, 1);

    // Replay same idempotencyKey -> rejected
    await assert.rejects(
      () =>
        receiveOrnamentInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          metal: "gold",
          ornamentName: "22K Engagement Ring",
          grossWeight: 10,
          netWeight: 10,
          purity: "22K (916)",
          labourCharges: 3500,
          barcode: "KRG-RING-999",
          huid: "ZZ99ZZ",
          idempotencyKey: "rcv-idem-001",
        }),
      /DUPLICATE_SUBMISSION/
    );

    // New idempotencyKey, duplicate barcode -> rejected
    await assert.rejects(
      () =>
        receiveOrnamentInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          metal: "gold",
          ornamentName: "22K Engagement Ring Copy",
          grossWeight: 10,
          netWeight: 10,
          purity: "22K (916)",
          labourCharges: 3500,
          barcode: "KRG-RING-101",
          huid: "UNIQUE02",
          idempotencyKey: "rcv-idem-002",
        }),
      /DUPLICATE_SUBMISSION:.*barcode/
    );

    // New idempotencyKey & barcode, duplicate HUID (case-insensitive) -> rejected
    await assert.rejects(
      () =>
        receiveOrnamentInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          metal: "gold",
          ornamentName: "22K Engagement Ring Copy 2",
          grossWeight: 10,
          netWeight: 10,
          purity: "22K (916)",
          labourCharges: 3500,
          barcode: "KRG-RING-102",
          huid: "AB12CD",
          idempotencyKey: "rcv-idem-003",
        }),
      /DUPLICATE_SUBMISSION:.*HUID/
    );

    assert.strictEqual(db.inspect().stockItems.length, 1);
  });

  test("6. Labour part-payment without double expense, journal metadata & concurrent settlement guard", async () => {
    const db = createMockKarigarDb(businessId);
    const karigar = db.seedKarigar({
      name: "Kundan Master",
      pureGoldBalanceGrams: new Prisma.Decimal("50.000"),
    });

    // Accrue ₹10,000 labour on finished ornament inwarded to stock (Dr 1040, Cr 2020)
    await db.runTx(karigar.id, (tx) =>
      receiveOrnamentInTransaction(tx, ownerCtx, {
        karigarId: karigar.id,
        metal: "gold",
        ornamentName: "22K Kundan Pendant",
        grossWeight: 20,
        netWeight: 20,
        purity: "22K (916)",
        labourCharges: 10000,
        huid: "KND100",
        idempotencyKey: "accrual-1",
      })
    );

    // Partial settlement ₹4,000 via UPI -> Dr 2020, Cr 1030 (must NOT touch expense 4060!)
    await db.runTx(karigar.id, (tx) =>
      payLabourInTransaction(tx, ownerCtx, {
        karigarId: karigar.id,
        amount: 4000,
        paymentMethod: "UPI",
        paymentType: "LABOUR_SETTLEMENT",
        idempotencyKey: "pay-1",
      })
    );

    const snapAfterPart = db.inspect();
    const acc4060 = snapAfterPart.accounts.find((a) => a.code === "4060")!;
    const acc2020 = snapAfterPart.accounts.find((a) => a.code === "2020")!;
    const acc1030 = snapAfterPart.accounts.find((a) => a.code === "1030")!;
    assert.strictEqual(new Decimal(acc4060.currentBalance.toString()).toFixed(2), "0.00");
    assert.strictEqual(new Decimal(acc2020.currentBalance.toString()).toFixed(2), "6000.00");
    assert.strictEqual(new Decimal(acc1030.currentBalance.toString()).toFixed(2), "-4000.00");

    // Verify branchId & transactionType on journal entries
    assert.strictEqual(snapAfterPart.journalEntries[0].branchId, "branch-johari");
    assert.strictEqual(snapAfterPart.journalEntries[0].transactionType, "KARIGAR_ACCRUAL");
    assert.strictEqual(snapAfterPart.journalEntries[1].branchId, "branch-johari");
    assert.strictEqual(snapAfterPart.journalEntries[1].transactionType, "KARIGAR_PAYMENT");

    // Concurrent settlement guard: remaining due is ₹6,000; fire two ₹5,000 settlements concurrently
    const results = await Promise.allSettled([
      db.runTx(karigar.id, (tx) =>
        payLabourInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          amount: 5000,
          paymentMethod: "Cash",
          paymentType: "LABOUR_SETTLEMENT",
          idempotencyKey: "pay-concurrent-a",
        })
      ),
      db.runTx(karigar.id, (tx) =>
        payLabourInTransaction(tx, ownerCtx, {
          karigarId: karigar.id,
          amount: 5000,
          paymentMethod: "Cash",
          paymentType: "LABOUR_SETTLEMENT",
          idempotencyKey: "pay-concurrent-b",
        })
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.strictEqual(fulfilled.length, 1);
    assert.strictEqual(rejected.length, 1);
    assert.match(String((rejected[0] as PromiseRejectedResult).reason), /exceeds balance due/);

    // Remaining due is ₹1,000; CASH_ADVANCE of ₹3,500 is allowed & posts KARIGAR_ADVANCE
    await db.runTx(karigar.id, (tx) =>
      payLabourInTransaction(tx, ownerCtx, {
        karigarId: karigar.id,
        amount: 3500,
        paymentMethod: "Bank",
        paymentType: "CASH_ADVANCE",
        idempotencyKey: "pay-adv-1",
      })
    );

    const finalSnap = db.inspect();
    assert.strictEqual(new Decimal(finalSnap.karigars[0].labourBalanceDue.toString()).toFixed(2), "-2500.00");
    assert.strictEqual(finalSnap.journalEntries[finalSnap.journalEntries.length - 1].transactionType, "KARIGAR_ADVANCE");
  });

  test("7. Artisan reconciliation statement & overdue work-order indicators", () => {
    const karigar: Karigar = {
      id: "k-rec-1",
      name: "Shyamal Da",
      phone: "+91 9829000000",
      workshopCity: "Jaipur",
      specialty: "Filigree",
      pureGoldBalanceGrams: 5.5,
      pureSilverBalanceGrams: 0,
      labourBalanceDue: 6000,
      status: "active",
    };

    const jobCards: JobCard[] = [
      {
        id: "jc-rec-1",
        jobCardNumber: "JC-2026-101",
        karigarId: karigar.id,
        karigarName: karigar.name,
        category: "Necklace",
        title: "Filigree Necklace",
        description: "Work order 1",
        metal: "gold",
        targetGrossWeight: 50,
        targetNetWeight: 50,
        purity: "22K (916)",
        issuedFineWeightGrams: 50,
        returnedFineWeightGrams: 44.5,
        expectedDeliveryDate: "2026-12-01",
        status: "in_production",
        labourRate: 12000,
        labourType: "fixed",
        allowedWastagePercent: 1.5,
        createdAt: "2026-11-20T00:00:00.000Z",
      },
      {
        id: "jc-rec-2",
        jobCardNumber: "JC-2026-102",
        karigarId: karigar.id,
        karigarName: karigar.name,
        category: "Rings",
        title: "Done Ring",
        description: "Completed order",
        metal: "gold",
        targetGrossWeight: 10,
        targetNetWeight: 10,
        purity: "22K (916)",
        issuedFineWeightGrams: 10,
        returnedFineWeightGrams: 10,
        expectedDeliveryDate: "2026-11-15",
        status: "completed",
        labourRate: 2000,
        labourType: "fixed",
        allowedWastagePercent: 1.0,
        createdAt: "2026-11-01T00:00:00.000Z",
      },
    ];

    const txns: KarigarTransaction[] = [
      {
        id: "t1",
        karigarId: karigar.id,
        karigarName: karigar.name,
        date: "2026-11-20T10:00:00.000Z",
        type: "issue_metal",
        metal: "gold",
        jobCardId: "jc-rec-1",
        fineWeightDelta: 50,
      },
      {
        id: "t2",
        karigarId: karigar.id,
        karigarName: karigar.name,
        date: "2026-11-25T10:00:00.000Z",
        type: "receive_ornament",
        metal: "gold",
        jobCardId: "jc-rec-1",
        fineWeightDelta: -40.0,
        labourAmount: 10000,
      },
      {
        id: "t3",
        karigarId: karigar.id,
        karigarName: karigar.name,
        date: "2026-11-26T10:00:00.000Z",
        type: "return_scrap",
        metal: "gold",
        jobCardId: "jc-rec-1",
        fineWeightDelta: -3.75,
      },
      {
        id: "t4",
        karigarId: karigar.id,
        karigarName: karigar.name,
        date: "2026-11-26T11:00:00.000Z",
        type: "wastage_adjustment",
        metal: "gold",
        jobCardId: "jc-rec-1",
        fineWeightDelta: -0.75,
        wastageGrams: 0.75,
        wastageApprovedById: "mgr-1",
      },
      {
        id: "t5",
        karigarId: karigar.id,
        karigarName: karigar.name,
        date: "2026-11-27T10:00:00.000Z",
        type: "labour_payment",
        metal: "gold",
        fineWeightDelta: 0,
        paymentAmount: 4000,
      },
    ];

    const asOf = new Date("2026-12-10T12:00:00.000Z");
    const stmt = buildKarigarReconciliationStatement(karigar, txns, jobCards, asOf);

    // 50 issued - (40 finished + 3.75 scrap + 0.75 wastage = 44.50) = 5.50 remaining custody
    assert.strictEqual(stmt.gold.issuedFineGrams, 50);
    assert.strictEqual(stmt.gold.finishedOrnamentFineGrams, 40);
    assert.strictEqual(stmt.gold.scrapReturnedFineGrams, 3.75);
    assert.strictEqual(stmt.gold.approvedWastageGrams, 0.75);
    assert.strictEqual(stmt.gold.totalSettledFineGrams, 44.5);
    assert.strictEqual(stmt.gold.computedRemainingCustodyGrams, 5.5);
    assert.strictEqual(stmt.gold.unreconciledVarianceGrams, 0);

    assert.strictEqual(stmt.totalLabourAccruedINR, 10000);
    assert.strictEqual(stmt.totalLabourSettledINR, 4000);
    assert.strictEqual(stmt.labourBalanceDueINR, 6000);

    // Overdue indicators: jc-rec-1 due 2026-12-01 vs 2026-12-10 -> 9 days overdue (critical)
    // jc-rec-2 is completed -> not overdue
    assert.strictEqual(stmt.overdueJobCardsCount, 1);
    assert.strictEqual(stmt.activeJobCardsCount, 1);
    const jc1Overdue = computeJobCardOverdueStatus(jobCards[0], asOf);
    assert.strictEqual(jc1Overdue.isOverdue, true);
    assert.strictEqual(jc1Overdue.daysOverdue, 9);
    assert.strictEqual(jc1Overdue.severity, "critical");

    const jc2Overdue = computeJobCardOverdueStatus(jobCards[1], asOf);
    assert.strictEqual(jc2Overdue.isOverdue, false);
  });
});
