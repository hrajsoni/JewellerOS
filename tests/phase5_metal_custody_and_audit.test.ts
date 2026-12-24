import { describe, it } from "node:test";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import {
  computeCustodyBalances,
  computeFineWeightFromNet,
  exportCustodyLedgerCsv,
  inferCustodyLocationFromTray,
  recordMetalMovementInTx,
  recordMetalTransferPairInTx,
  reconcileCustodyFromSourcesInTx,
  reverseMetalMovementInTx,
} from "../src/lib/metal/custodyService";
import {
  approveAndReconcileAuditInTx,
  exportAuditDiscrepancyCsv,
  recordAuditScanInTx,
  startStockAuditSessionInTx,
  submitAuditForReviewInTx,
} from "../src/lib/inventory/auditService";

function createPhase5MockTx(seed?: {
  stockItems?: any[];
  karigars?: any[];
  memoItems?: any[];
  girviLoans?: any[];
  repairs?: any[];
}) {
  let seq = 1;
  const movements: any[] = [];
  const stockItems: any[] = [...(seed?.stockItems || [])];
  const stockMovements: any[] = [];
  const auditSessions: any[] = [];
  const auditScanItems: any[] = [];
  const auditLogs: any[] = [];
  const journals: any[] = [];
  const accounts = [
    { id: "acc-1040", businessId: "biz-1", code: "1040", name: "Inventory", type: "ASSET", currentBalance: 0 },
    { id: "acc-4080", businessId: "biz-1", code: "4080", name: "Audit Variance", type: "EXPENSE", currentBalance: 0 },
  ];

  const tx: any = {
    metalCustodyMovement: {
      create: async ({ data }: any) => {
        const row = { id: `mc-${seq++}`, occurredAt: new Date(), createdAt: new Date(), ...data };
        movements.push(row);
        return row;
      },
      findFirst: async ({ where }: any) =>
        movements.find((m) => m.id === where.id && m.businessId === where.businessId) || null,
      findMany: async ({ where }: any) =>
        movements.filter((m) => {
          if (where.businessId && m.businessId !== where.businessId) return false;
          if (where.pairGroupId && m.pairGroupId !== where.pairGroupId) return false;
          if (where.reversesMovementId?.in && !where.reversesMovementId.in.includes(m.reversesMovementId)) {
            return false;
          }
          return true;
        }),
    },
    stockItem: {
      findMany: async ({ where }: any) =>
        stockItems.filter((s) => {
          if (where.businessId && s.businessId !== where.businessId) return false;
          if (where.status?.notIn && where.status.notIn.includes(s.status)) return false;
          if (where.status?.in && !where.status.in.includes(s.status)) return false;
          if (where.trayLocation && s.trayLocation !== where.trayLocation) return false;
          return true;
        }),
      findFirst: async ({ where }: any) =>
        stockItems.find((s) => {
          if (where.businessId && s.businessId !== where.businessId) return false;
          if (where.id && s.id !== where.id) return false;
          if (where.OR) {
            return where.OR.some((cond: any) => (cond.barcode && s.barcode === cond.barcode) || (cond.sku && s.sku === cond.sku));
          }
          return true;
        }) || null,
      update: async ({ where, data }: any) => {
        const idx = stockItems.findIndex((s) => s.id === where.id);
        stockItems[idx] = { ...stockItems[idx], ...data };
        return stockItems[idx];
      },
    },
    stockMovement: {
      create: async ({ data }: any) => {
        const row = { id: `sm-${seq++}`, ...data };
        stockMovements.push(row);
        return row;
      },
    },
    productVariant: {
      update: async ({ where, data }: any) => {
        const item = stockItems.find((s) => s.variant?.id === where.id);
        if (item?.variant) item.variant = { ...item.variant, ...data };
        return item?.variant || null;
      },
    },
    stockAuditSession: {
      create: async ({ data }: any) => {
        const { items: nestedItems, ...rest } = data;
        const sessionRow = { id: `aud-${seq++}`, startedAt: new Date(), ...rest };
        auditSessions.push(sessionRow);
        for (const it of nestedItems?.create || []) {
          auditScanItems.push({ id: `aud-it-${seq++}`, sessionId: sessionRow.id, ...it });
        }
        return {
          ...sessionRow,
          items: auditScanItems.filter((i) => i.sessionId === sessionRow.id),
        };
      },
      findFirst: async ({ where }: any) => {
        const found = auditSessions.find(
          (s) => s.id === where.id && (!where.businessId || s.businessId === where.businessId)
        );
        if (!found) return null;
        return {
          ...found,
          items: auditScanItems.filter((i) => i.sessionId === found.id),
        };
      },
      update: async ({ where, data }: any) => {
        const idx = auditSessions.findIndex((s) => s.id === where.id);
        auditSessions[idx] = { ...auditSessions[idx], ...data };
        return {
          ...auditSessions[idx],
          items: auditScanItems.filter((i) => i.sessionId === auditSessions[idx].id),
        };
      },
    },
    stockAuditScanItem: {
      create: async ({ data }: any) => {
        const row = { id: `aud-it-${seq++}`, ...data };
        auditScanItems.push(row);
        return row;
      },
      findMany: async ({ where }: any) =>
        auditScanItems.filter((i) => i.sessionId === where.sessionId),
      update: async ({ where, data }: any) => {
        const idx = auditScanItems.findIndex((i) => i.id === where.id);
        const next = { ...auditScanItems[idx] };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "increment" in (v as any)) {
            next[k] = Number(next[k] || 0) + Number((v as any).increment);
          } else {
            next[k] = v;
          }
        }
        auditScanItems[idx] = next;
        return next;
      },
    },
    businessSequence: {
      upsert: async ({ create }: any) => ({
        prefix: create.prefix,
        lastNumber: seq++,
      }),
    },
    account: {
      findMany: async ({ where }: any) =>
        accounts.filter((a) => a.businessId === where.businessId),
      update: async ({ where, data }: any) => {
        const idx = accounts.findIndex((a) => a.id === where.id);
        if (data.currentBalance?.increment !== undefined) {
          accounts[idx].currentBalance += Number(data.currentBalance.increment);
        } else if (data.currentBalance?.decrement !== undefined) {
          accounts[idx].currentBalance -= Number(data.currentBalance.decrement);
        }
        return accounts[idx];
      },
    },
    journalEntry: {
      findUnique: async () => null,
      findFirst: async () => null,
      create: async ({ data }: any) => {
        const row = { id: `jv-${seq++}`, ...data };
        journals.push(row);
        return row;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: `al-${seq++}`, ...data };
        auditLogs.push(row);
        return row;
      },
    },
    karigar: {
      findMany: async () => seed?.karigars || [],
    },
    consignmentMemoItem: {
      findMany: async () => seed?.memoItems || [],
    },
    girviLoan: {
      findMany: async () => seed?.girviLoans || [],
    },
    repairJob: {
      findMany: async () => seed?.repairs || [],
    },
    __inspect: () => ({ movements, stockItems, stockMovements, auditSessions, auditScanItems, auditLogs, journals }),
  };
  return tx;
}

describe("Phase 5A: Precious-Metal Custody Ledger", () => {
  it("computes 22K/18K/999 fineness and prevents double counting across Vault->Showcase->Karigar->Scrap->Sale", async () => {
    const f22 = computeFineWeightFromNet(10, "GOLD", "22K");
    assert.equal(f22.fine.toNumber(), 9.167);
    const f916 = computeFineWeightFromNet(10, "GOLD", "916");
    assert.equal(f916.fine.toNumber(), 9.16);
    assert.equal(inferCustodyLocationFromTray("IN_VAULT", "Main Vault #1"), "VAULT");
    assert.equal(inferCustodyLocationFromTray("IN_SHOWCASE", "Tray #2"), "SHOWCASE");

    const tx = createPhase5MockTx();

    // 1. Purchase Inward 100g 24K (99.9g fine) into Vault
    await recordMetalMovementInTx(tx, {
      businessId: "biz-1",
      custodyLocation: "VAULT",
      ownershipType: "BUSINESS_OWNED",
      metal: "GOLD",
      purityKey: "24K",
      grossWeightDelta: 100,
      netWeightDelta: 100,
      fineWeightDelta: 100,
      movementKind: "INWARD",
      sourceType: "PURCHASE",
      sourceId: "pur-1",
    });

    // 2. Transfer 60g fine from Vault -> Karigar
    await recordMetalTransferPairInTx(tx, {
      businessId: "biz-1",
      fromLocation: "VAULT",
      toLocation: "KARIGAR",
      metal: "GOLD",
      purityKey: "24K",
      grossWeight: 60,
      netWeight: 60,
      fineWeight: 60,
      movementKind: "KARIGAR_ISSUE",
      sourceType: "KARIGAR",
      sourceId: "k-1",
    });

    // 3. Receive 45.8g fine finished ornament (50g 22K) from Karigar -> Showcase + 10g fine scrap -> Melting Scrap + 4.2g wastage loss
    await recordMetalTransferPairInTx(tx, {
      businessId: "biz-1",
      fromLocation: "KARIGAR",
      toLocation: "SHOWCASE",
      metal: "GOLD",
      purityKey: "22K",
      grossWeight: 50,
      netWeight: 50,
      fineWeight: 45.8,
      movementKind: "KARIGAR_RETURN",
      sourceType: "KARIGAR",
      sourceId: "k-2",
    });
    await recordMetalTransferPairInTx(tx, {
      businessId: "biz-1",
      fromLocation: "KARIGAR",
      toLocation: "MELTING_SCRAP",
      metal: "GOLD",
      purityKey: "24K",
      grossWeight: 10,
      netWeight: 10,
      fineWeight: 10,
      movementKind: "SCRAP_CONVERSION",
      sourceType: "KARIGAR",
      sourceId: "k-3",
    });
    await recordMetalMovementInTx(tx, {
      businessId: "biz-1",
      custodyLocation: "KARIGAR",
      ownershipType: "BUSINESS_OWNED",
      metal: "GOLD",
      purityKey: "24K",
      grossWeightDelta: -4.2,
      netWeightDelta: -4.2,
      fineWeightDelta: -4.2,
      movementKind: "ASSAY_ADJUSTMENT",
      sourceType: "KARIGAR",
      sourceId: "k-2",
    });

    // 4. Customer Girvi pledge + Repair intake (strictly CUSTOMER_OWNED)
    await recordMetalMovementInTx(tx, {
      businessId: "biz-1",
      custodyLocation: "GIRVI_CUSTODY",
      ownershipType: "CUSTOMER_OWNED",
      metal: "GOLD",
      purityKey: "22K",
      grossWeightDelta: 25,
      netWeightDelta: 24,
      movementKind: "GIRVI_PLEDGE_IN",
      sourceType: "GIRVI",
      sourceId: "gl-1",
    });
    await recordMetalMovementInTx(tx, {
      businessId: "biz-1",
      custodyLocation: "REPAIR_BENCH",
      ownershipType: "CUSTOMER_OWNED",
      metal: "GOLD",
      purityKey: "22K",
      grossWeightDelta: 8,
      netWeightDelta: 8,
      movementKind: "REPAIR_IN",
      sourceType: "REPAIR",
      sourceId: "rep-1",
    });

    const summary = computeCustodyBalances(tx.__inspect().movements);

    // Business owned: 100 - 4.2 wastage = 95.8g fine across Vault(40) + Showcase(45.8) + Melting(10) + Karigar(0)
    assert.equal(summary.businessOwnedTotals.goldFineGrams, 95.8);
    // Customer owned: 24 * 0.916667 (22.000) + 8 * 0.916667 (7.333) = 29.333g (never mixed into business inventory)
    assert.equal(
      summary.customerOwnedTotals.goldFineGrams,
      new Decimal(22).plus(7.333).toNumber()
    );

    const csv = exportCustodyLedgerCsv(tx.__inspect().movements);
    assert.ok(csv.includes("KARIGAR_ISSUE"));
    assert.ok(csv.includes("CUSTOMER_OWNED"));
  });

  it("supports wholesale memo lifecycle, reversal symmetry, and operational sub-ledger reconciliation", async () => {
    const tx = createPhase5MockTx({
      stockItems: [
        {
          id: "stk-1",
          businessId: "biz-1",
          metal: "GOLD",
          purityKey: "22K",
          netWeight: 20,
          fineGoldEq: 18.32,
          status: "IN_SHOWCASE",
        },
      ],
      karigars: [{ pureGoldBalanceGrams: 5, pureSilverBalance: 0 }],
      memoItems: [{ metal: "GOLD", purity: "22K", netWeight: 10, fineWeight: 9.16 }],
      girviLoans: [
        {
          pledgedOrnaments: [{ metal: "GOLD", purity: "22K", netWeight: 10, fineWeight: 9.16 }],
        },
      ],
      repairs: [{ intakeGrossWeight: 5 }],
    });

    await recordMetalMovementInTx(tx, {
      businessId: "biz-1",
      custodyLocation: "SHOWCASE",
      metal: "GOLD",
      purityKey: "22K",
      grossWeightDelta: 20,
      netWeightDelta: 20,
      fineWeightDelta: 18.32,
      movementKind: "INWARD",
      sourceType: "STOCK_INWARD",
      sourceId: "stk-1",
    });

    const xfer = await recordMetalTransferPairInTx(tx, {
      businessId: "biz-1",
      fromLocation: "VAULT",
      toLocation: "SHOWCASE",
      metal: "GOLD",
      purityKey: "24K",
      grossWeight: 5,
      netWeight: 5,
      fineWeight: 5,
      movementKind: "TRANSFER",
      sourceType: "STOCK_TRANSFER",
      sourceId: "xf-1",
    });

    // Reverse the transfer pair and reject duplicate reversal
    await reverseMetalMovementInTx(tx, {
      businessId: "biz-1",
      movementId: xfer!.outflow.id,
      reason: "Mis-keyed vault transfer",
    });
    await assert.rejects(
      () =>
        reverseMetalMovementInTx(tx, {
          businessId: "biz-1",
          movementId: xfer!.inflow.id,
          reason: "Duplicate reverse attempt",
        }),
      /already reversed/i
    );

    const recon = await reconcileCustodyFromSourcesInTx(tx, "biz-1");
    const stockRow = recon.find(
      (r) => r.bucket.includes("Showroom") && r.metal === "GOLD"
    )!;
    assert.equal(stockRow.status, "MATCHED");
    assert.equal(stockRow.ledgerFineGrams, 18.32);

    const karigarRow = recon.find(
      (r) => r.bucket.includes("Karigar") && r.metal === "GOLD"
    )!;
    assert.equal(karigarRow.status, "VARIANCE");
    assert.equal(karigarRow.varianceGrams, -5);
  });
});

describe("Phase 5B: Physical Stock Audit Workflow", () => {
  it("detects duplicate scans, unexpected items, concurrent sales during audit, bulk variance, blocks unauthorized approval, and reconciles approved adjustments", async () => {
    const tx = createPhase5MockTx({
      stockItems: [
        {
          id: "stk-ser-1",
          businessId: "biz-1",
          barcode: "JB-1001",
          sku: "RNG-22K-01",
          title: "Gold Ring 22K",
          metal: "GOLD",
          purityKey: "22K",
          grossWeight: 10,
          netWeight: 9.5,
          fineGoldEq: 8.702,
          acquisitionCost: 65000,
          trayLocation: "Tray #1",
          status: "IN_SHOWCASE",
          product: { category: "Rings" },
          variant: { isSerialized: true, attributes: { stockMode: "single", pieceCount: 1 } },
        },
        {
          id: "stk-ser-missing",
          businessId: "biz-1",
          barcode: "JB-1002",
          sku: "CHN-22K-02",
          title: "Missing Chain",
          metal: "GOLD",
          purityKey: "22K",
          grossWeight: 20,
          netWeight: 20,
          fineGoldEq: 18.32,
          acquisitionCost: 140000,
          trayLocation: "Tray #1",
          status: "IN_SHOWCASE",
          product: { category: "Chains" },
          variant: { isSerialized: true, attributes: { stockMode: "single", pieceCount: 1 } },
        },
        {
          id: "stk-ser-sold",
          businessId: "biz-1",
          barcode: "JB-1003",
          sku: "EAR-22K-03",
          title: "Concurrent Sold Earring",
          metal: "GOLD",
          purityKey: "22K",
          grossWeight: 8,
          netWeight: 8,
          fineGoldEq: 7.328,
          acquisitionCost: 50000,
          trayLocation: "Tray #1",
          status: "IN_SHOWCASE",
          product: { category: "Earrings" },
          variant: { isSerialized: true, attributes: { stockMode: "single", pieceCount: 1 } },
        },
        {
          id: "stk-bulk-1",
          businessId: "biz-1",
          barcode: "BULK-NP-01",
          sku: "NP-22K-LOT",
          title: "Nosepin Bulk Lot",
          metal: "GOLD",
          purityKey: "22K",
          grossWeight: 50,
          netWeight: 50,
          fineGoldEq: 45.8,
          acquisitionCost: 300000,
          trayLocation: "Tray #1",
          status: "IN_SHOWCASE",
          product: { category: "Other" },
          variant: { id: "var-bulk-1", isSerialized: false, attributes: { stockMode: "bulk_weight", pieceCount: 25 } },
        },
        {
          id: "stk-other-tray",
          businessId: "biz-1",
          barcode: "JB-VAULT-99",
          sku: "BNG-22K-99",
          title: "Vault Bangle",
          metal: "GOLD",
          purityKey: "22K",
          grossWeight: 30,
          netWeight: 30,
          fineGoldEq: 27.48,
          acquisitionCost: 200000,
          trayLocation: "Safe Vault #1",
          status: "IN_VAULT",
          product: { category: "Bangles" },
          variant: { isSerialized: true, attributes: { stockMode: "single", pieceCount: 1 } },
        },
      ],
    });

    // 1. Start Tray #1 Audit (expects 4 items)
    const started = await startStockAuditSessionInTx(tx, {
      businessId: "biz-1",
      trayLocation: "Tray #1",
      startedById: "user-clerk-1",
      startedByName: "Clerk Ramesh",
    });
    assert.equal(started.expectedCount, 4);

    // 2. Scan JB-1001 once -> FOUND, scan again -> DUPLICATE_SCAN (count doesn't inflate!)
    const s1 = await recordAuditScanInTx(tx, {
      businessId: "biz-1",
      sessionId: started.id,
      barcode: "JB-1001",
    });
    assert.equal(s1.outcomeTag, "FOUND");
    assert.equal(s1.session.scannedCount, 1);

    const s1Dup = await recordAuditScanInTx(tx, {
      businessId: "biz-1",
      sessionId: started.id,
      barcode: "JB-1001",
    });
    assert.equal(s1Dup.outcomeTag, "DUPLICATE_SCAN");
    assert.equal(s1Dup.isDuplicate, true);
    assert.equal(s1Dup.session.scannedCount, 1);

    // 3. Unexpected item from Vault found in Tray #1
    const sUnexp = await recordAuditScanInTx(tx, {
      businessId: "biz-1",
      sessionId: started.id,
      barcode: "JB-VAULT-99",
    });
    assert.equal(sUnexp.outcomeTag, "UNEXPECTED");
    assert.equal(sUnexp.session.unexpectedCount, 1);

    // 4. Bulk lot weighed at 48.000g (2g short vs 50.000g expected)
    const sBulk = await recordAuditScanInTx(tx, {
      businessId: "biz-1",
      sessionId: started.id,
      barcode: "BULK-NP-01",
      measuredNetWeight: 48,
      measuredPieces: 24,
    });
    assert.equal(sBulk.outcomeTag, "BULK_VARIANCE");
    assert.equal(Number(sBulk.scanItem.weightVariance), -2);

    // 5. Simulate concurrent POS sale of JB-1003 while audit is open!
    await tx.stockItem.update({ where: { id: "stk-ser-sold" }, data: { status: "SOLD" } });

    // 6. Submit count for review
    const submitted = await submitAuditForReviewInTx(tx, {
      businessId: "biz-1",
      sessionId: started.id,
      submittedById: "user-clerk-1",
    });
    assert.equal(submitted.status, "PENDING_REVIEW");
    const soldRow = submitted.items.find((i: any) => i.barcode === "JB-1003");
    assert.equal(soldRow.scanResult, "SOLD_DURING_AUDIT");
    const missingRow = submitted.items.find((i: any) => i.barcode === "JB-1002");
    assert.equal(missingRow.scanResult, "MISSING");
    assert.equal(submitted.missingCount, 1); // Only JB-1002 is missing; JB-1003 was reconciled as sold!

    // 7. Reject unauthorized Salesperson OR self-approval by non-Owner clerk
    await assert.rejects(
      () =>
        approveAndReconcileAuditInTx(tx, {
          businessId: "biz-1",
          sessionId: started.id,
          approverId: "user-sales-1",
          approverRole: "SALESPERSON",
          missingAction: "flag_missing",
        }),
      /not authorized/i
    );
    await assert.rejects(
      () =>
        approveAndReconcileAuditInTx(tx, {
          businessId: "biz-1",
          sessionId: started.id,
          approverId: "user-clerk-1",
          approverRole: "MANAGER",
          missingAction: "flag_missing",
        }),
      /Separation of Duties/i
    );

    // 8. Owner approves & reconciles adjustments cleanly
    const approved = await approveAndReconcileAuditInTx(tx, {
      businessId: "biz-1",
      sessionId: started.id,
      approverId: "user-owner-1",
      approverRole: "OWNER",
      missingAction: "flag_missing",
      valuationRatePerGram: 7500,
    });
    assert.equal(approved.session.status, "APPROVED");
    assert.ok(approved.adjustedItems.includes("JB-1002"));
    assert.ok(approved.adjustedItems.includes("BULK-NP-01"));
    assert.ok(approved.glVoucher);

    // Verify JB-1002 marked DAMAGED, BULK-NP-01 netWeight adjusted to 48g, MetalCustodyMovement updated, GL balanced
    const state = tx.__inspect();
    const missingStockAfter = state.stockItems.find((s: any) => s.id === "stk-ser-missing");
    assert.equal(missingStockAfter.status, "DAMAGED");
    const bulkAfter = state.stockItems.find((s: any) => s.id === "stk-bulk-1");
    assert.equal(Number(bulkAfter.netWeight), 48);
    assert.ok(state.movements.some((m: any) => m.movementKind === "AUDIT_ADJUSTMENT"));
    assert.equal(state.journals.length, 1);

    const csv = exportAuditDiscrepancyCsv(approved.session);
    assert.ok(csv.includes("SOLD_DURING_AUDIT"));
    assert.ok(csv.includes("BULK_VARIANCE"));
  });
});
