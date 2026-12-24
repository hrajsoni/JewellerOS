import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildModuleCacheKey,
  invalidateCacheKeys,
  mergeCursorPageItems,
  createAsyncRequestState,
  reduceAsyncRequestState,
  executeWithRetryState,
} from "../src/lib/neonApi";
import { signUserSession } from "../src/lib/authSessionHelper";
import { GET as bootstrapGet } from "../src/app/api/bootstrap/route";
import { GET as dashboardGet } from "../src/app/api/dashboard/route";
import prisma from "../src/lib/prisma";

function withMockedPrisma(patchMap: Record<string, any>, fn: () => Promise<void>) {
  const backups: Array<{ obj: any; key: string; orig: any }> = [];
  for (const [modelKey, methods] of Object.entries(patchMap)) {
    const modelObj = (prisma as any)[modelKey];
    for (const [methodName, mockFn] of Object.entries(methods)) {
      backups.push({ obj: modelObj, key: methodName, orig: modelObj[methodName] });
      modelObj[methodName] = mockFn;
    }
  }
  return fn().finally(() => {
    for (const b of backups.reverse()) {
      b.obj[b.key] = b.orig;
    }
  });
}

describe("Phase 4A: Modular Data Loading, Cursor Pagination & Server Aggregates", () => {
  it("essential bootstrap skips heavy module tables and shrinks query count cleanly", async () => {
    const token = signUserSession({
      id: "usr-4a-owner",
      businessId: "biz-4a-test",
      fullName: "Owner 4A",
      email: "owner@4a.local",
      role: "OWNER",
    });

    let heavyTableTouched = false;
    await withMockedPrisma(
      {
        business: {
          findUnique: async () => ({
            id: "biz-4a-test",
            name: "4A Gold House",
            city: "Jaipur",
            phone: "9414012345",
            address: "Johari Bazar",
            gstin: "08AAAAJ1234F1Z8",
          }),
        },
        metalRate: { findMany: async () => [] },
        showroomMasterSettings: { findUnique: async () => null },
        invoice: {
          count: async () => 1240,
          findMany: async () => {
            heavyTableTouched = true;
            return [];
          },
        },
        stockItem: {
          count: async () => 860,
          findMany: async () => {
            heavyTableTouched = true;
            return [];
          },
        },
        customer: {
          count: async () => 430,
          findMany: async () => {
            heavyTableTouched = true;
            return [];
          },
        },
      },
      async () => {
        const res = await bootstrapGet(
          new Request("http://localhost/api/bootstrap?mode=essential", {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.mode, "essential");
        assert.equal(heavyTableTouched, false, "Essential mode must not scan full invoice/stock/customer rows");
        assert.equal(data.essentialMetrics.invoiceCount, 1240);
        assert.equal(data.essentialMetrics.activeStockCount, 860);
        assert.equal(data.meta.queryCount, 6);
        assert.ok(data.meta.payloadBytes > 0);
      }
    );
  });

  it("dashboard GET computes server aggregates across 1000+ records without truncation", async () => {
    const token = signUserSession({
      id: "usr-4a-owner",
      businessId: "biz-4a-dash",
      fullName: "Owner Dash",
      email: "owner@dash.local",
      role: "OWNER",
    });

    await withMockedPrisma(
      {
        business: {
          findUnique: async () => ({
            id: "biz-4a-dash",
            name: "Dash Jewellers",
            city: "Jaipur",
            phone: "9414012345",
            address: "MI Road",
            gstin: "08AAAAJ1234F1Z8",
          }),
        },
        metalRate: { findMany: async () => [] },
        invoice: {
          aggregate: async () => ({
            _count: { _all: 1450 },
            _sum: { grandTotal: 45800000, totalPaid: 43000000, balanceDue: 2800000 },
          }),
          findMany: async () => [],
        },
        invoiceItem: {
          aggregate: async () => ({ _sum: { grossWeight: 3250.5, netWeight: 3100.25 } }),
        },
        stockItem: {
          groupBy: async ({ by }: any) =>
            by[0] === "metal"
              ? [
                  {
                    metal: "GOLD",
                    _count: { _all: 640 },
                    _sum: { grossWeight: 2200, netWeight: 2100, fineGoldEq: 1925, acquisitionCost: 11000000 },
                  },
                ]
              : [],
        },
        product: { findMany: async () => [] },
        account: { findMany: async () => [] },
        customer: {
          count: async () => 920,
          aggregate: async () => ({ _sum: { outstandingDue: 2800000 } }),
        },
        supplier: {
          aggregate: async () => ({ _count: { _all: 18 }, _sum: { outstandingDue: 420000 } }),
        },
        karigar: {
          aggregate: async () => ({ _sum: { pureGoldBalanceGrams: 112.5, labourBalanceDue: 65000 } }),
        },
        girviLoan: {
          aggregate: async () => ({ _count: { _all: 44 }, _sum: { principalAmount: 1950000 } }),
        },
        consignmentMemoItem: {
          aggregate: async () => ({ _sum: { totalValue: 750000 } }),
        },
        consignmentMemo: { count: async () => 5 },
        customBookingOrder: {
          count: async () => 2,
          findMany: async () => [],
        },
        repairJob: {
          count: async () => 3,
          findMany: async () => [],
        },
      },
      async () => {
        const res = await dashboardGet(
          new Request("http://localhost/api/dashboard", {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.aggregates.sales.invoiceCount, 1450);
        assert.equal(json.aggregates.sales.totalSalesVolume, 45800000);
        assert.equal(json.aggregates.inventory.activeStockCount, 640);
        assert.equal(json.aggregates.workingCapital.customerCount, 920);
        assert.equal(json.aggregates.workingCapital.girviCapitalDeployed, 1950000);
      }
    );
  });

  it("enforces tenant/branch cache key isolation, targeted invalidation, cursor dedupe, and slow/retry states", async () => {
    const cache = new Map<string, any>();
    const kA = buildModuleCacheKey("biz-A", "br-1", "invoices");
    const kB = buildModuleCacheKey("biz-B", "br-1", "invoices");
    const kAAll = buildModuleCacheKey("biz-A", null, "invoices");
    cache.set(kA, { loadedAt: 1 });
    cache.set(kAAll, { loadedAt: 1 });
    cache.set(kB, { loadedAt: 1 });

    invalidateCacheKeys(cache, "biz-A", "br-1", ["invoices"]);
    assert.equal(cache.has(kA), false);
    assert.equal(cache.has(kAAll), false);
    assert.equal(cache.has(kB), true, "Invalidating tenant A must not evict tenant B");

    const merged = mergeCursorPageItems(
      [{ id: "inv-1" }, { id: "inv-2" }],
      [{ id: "inv-2" }, { id: "inv-3" }],
      false
    );
    assert.deepEqual(
      merged.map((m) => m.id),
      ["inv-1", "inv-2", "inv-3"]
    );

    // State reducer & retry transition verification
    let state = createAsyncRequestState<{ total: number }>(null);
    state = reduceAsyncRequestState(state, { type: "START" });
    assert.equal(state.loading, true);
    state = reduceAsyncRequestState(state, { type: "SLOW" });
    assert.equal(state.slow, true);
    state = reduceAsyncRequestState(state, { type: "ERROR", error: "Network timeout" });
    assert.equal(state.loading, false);
    assert.equal(state.error, "Network timeout");

    const actions: string[] = [];
    const firstAttempt = await executeWithRetryState({
      fetcher: async () => ({ ok: false, error: "Temporary outage" }),
      onStateChange: (a) => actions.push(a.type),
      slowThresholdMs: 5000,
    });
    assert.deepEqual(firstAttempt, { ok: false, error: "Temporary outage" });
    assert.deepEqual(actions, ["START", "ERROR"]);

    const retryAttempt = await executeWithRetryState({
      fetcher: async () => ({ ok: true, data: { total: 42 } }),
      onStateChange: (a) => actions.push(a.type),
      isRetry: true,
      slowThresholdMs: 5000,
    });
    assert.deepEqual(retryAttempt, { ok: true, data: { total: 42 } });
    assert.deepEqual(actions, ["START", "ERROR", "START", "SUCCESS"]);
  });
});
