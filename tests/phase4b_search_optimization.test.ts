import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Prisma, MetalType, StockStatus } from "@prisma/client";
import {
  parseFacetedSearchParams,
  buildFacetedSearchWhereClause,
  buildStockOrderBy,
  buildFacets,
  buildFacetsFromGroupBy,
  executeFacetedStockSearch,
  type SearchDbClient,
} from "../src/lib/search/facetedSearch";
import { ROLE_PERMISSIONS } from "../src/modules/auth/permissions";

interface SyntheticProduct {
  id: string;
  businessId: string;
  name: string;
  category: string;
  metal: MetalType;
  defaultPurity: string;
  hsnCode: string;
}

interface SyntheticStockRow {
  id: string;
  businessId: string;
  branchId: string | null;
  productId: string;
  variantId: string | null;
  barcode: string;
  sku: string;
  title: string;
  metal: MetalType;
  purityKey: string;
  grossWeight: Prisma.Decimal;
  stoneWeight: Prisma.Decimal;
  otherDeductions: Prisma.Decimal;
  netWeight: Prisma.Decimal;
  fineGoldEq: Prisma.Decimal;
  makingType: string;
  makingValue: Prisma.Decimal;
  acquisitionCost: Prisma.Decimal;
  trayLocation: string | null;
  status: StockStatus;
  supplierId: string | null;
  supplier: { id: string; name: string } | null;
  huid: string | null;
  dateAcquired: Date;
  product: SyntheticProduct;
  variant: null;
  movements: [];
}

function matchesWhere(row: SyntheticStockRow, where: any): boolean {
  if (!where) return true;
  if (where.businessId && row.businessId !== where.businessId) return false;
  if (where.branchId !== undefined && row.branchId !== where.branchId) return false;
  if (where.metal && row.metal !== where.metal) return false;

  if (where.status) {
    if (typeof where.status === "string" && row.status !== where.status) return false;
    if (typeof where.status === "object" && where.status.not && row.status === where.status.not) {
      return false;
    }
  }

  if (where.barcode) {
    const eq = typeof where.barcode === "string" ? where.barcode : where.barcode.equals;
    if (eq !== undefined && row.barcode !== eq) return false;
  }

  if (where.purityKey) {
    const eq = typeof where.purityKey === "string" ? where.purityKey : where.purityKey.equals;
    if (eq !== undefined && row.purityKey.toLowerCase() !== String(eq).toLowerCase()) {
      return false;
    }
  }

  if (where.product?.category?.equals) {
    if (row.product.category.toLowerCase() !== String(where.product.category.equals).toLowerCase()) {
      return false;
    }
  }

  if (where.trayLocation?.contains) {
    const needle = String(where.trayLocation.contains).toLowerCase();
    if (!String(row.trayLocation || "").toLowerCase().includes(needle)) return false;
  }

  if (where.netWeight) {
    const nw = Number(row.netWeight);
    if (where.netWeight.gte !== undefined && nw < Number(where.netWeight.gte)) return false;
    if (where.netWeight.lte !== undefined && nw > Number(where.netWeight.lte)) return false;
  }

  if (Array.isArray(where.OR)) {
    const anyMatch = where.OR.some((clause: any) => {
      if (clause.barcode?.equals !== undefined) {
        return row.barcode === clause.barcode.equals;
      }
      if (clause.huid?.equals !== undefined) {
        return (
          row.huid !== null &&
          row.huid.toLowerCase() === String(clause.huid.equals).toLowerCase()
        );
      }
      if (clause.sku?.contains !== undefined) {
        return row.sku.toLowerCase().includes(String(clause.sku.contains).toLowerCase());
      }
      if (clause.product?.name?.contains !== undefined) {
        return row.product.name
          .toLowerCase()
          .includes(String(clause.product.name.contains).toLowerCase());
      }
      if (clause.title?.contains !== undefined) {
        return row.title.toLowerCase().includes(String(clause.title.contains).toLowerCase());
      }
      return false;
    });
    if (!anyMatch) return false;
  }

  return true;
}

function compareField(a: any, b: any, field: string, dir: "asc" | "desc"): number {
  const mult = dir === "asc" ? 1 : -1;
  let va = a[field];
  let vb = b[field];
  if (va instanceof Date) va = va.getTime();
  if (vb instanceof Date) vb = vb.getTime();
  if (va instanceof Prisma.Decimal) va = va.toNumber();
  if (vb instanceof Prisma.Decimal) vb = vb.toNumber();

  if (va < vb) return -1 * mult;
  if (va > vb) return 1 * mult;
  return 0;
}

function createSyntheticDb(rows: SyntheticStockRow[], products: SyntheticProduct[]) {
  const stats = {
    findManyCalls: [] as Array<{ take?: number; skip?: number; cursor?: any }>,
    findUniqueCalls: [] as Array<{ barcode?: string; businessId?: string }>,
    countCalls: 0,
    groupByCalls: [] as string[],
    aggregateCalls: 0,
    productFindManyCalls: [] as number[],
  };

  const db: SearchDbClient = {
    stockItem: {
      async findMany(args: any) {
        stats.findManyCalls.push({
          take: args?.take,
          skip: args?.skip,
          cursor: args?.cursor,
        });
        let filtered = rows.filter((r) => matchesWhere(r, args?.where));

        const orderByList: Array<Record<string, "asc" | "desc">> = Array.isArray(args?.orderBy)
          ? args.orderBy
          : args?.orderBy
          ? [args.orderBy]
          : [{ id: "asc" }];

        filtered = [...filtered].sort((a, b) => {
          for (const clause of orderByList) {
            const [field, dir] = Object.entries(clause)[0];
            const cmp = compareField(a, b, field, dir);
            if (cmp !== 0) return cmp;
          }
          return 0;
        });

        if (args?.cursor?.id) {
          const idx = filtered.findIndex((r) => r.id === args.cursor.id);
          if (idx === -1) return [];
          filtered = filtered.slice(idx);
        }

        const skip = typeof args?.skip === "number" ? args.skip : 0;
        const take = typeof args?.take === "number" ? args.take : filtered.length;
        return filtered.slice(skip, skip + take);
      },

      async findUnique(args: any) {
        const key = args?.where?.businessId_barcode;
        stats.findUniqueCalls.push({
          businessId: key?.businessId,
          barcode: key?.barcode,
        });
        if (!key) return null;
        return (
          rows.find(
            (r) => r.businessId === key.businessId && r.barcode === key.barcode
          ) ?? null
        );
      },

      async count(args: any) {
        stats.countCalls += 1;
        return rows.filter((r) => matchesWhere(r, args?.where)).length;
      },

      async groupBy(args: any) {
        const byField = Array.isArray(args?.by) ? args.by.join(",") : String(args?.by);
        stats.groupByCalls.push(byField);
        const filtered = rows.filter((r) => matchesWhere(r, args?.where));
        const buckets = new Map<string, SyntheticStockRow[]>();

        for (const r of filtered) {
          const key = String((r as any)[args.by[0]] ?? "__NULL__");
          const arr = buckets.get(key) || [];
          arr.push(r);
          buckets.set(key, arr);
        }

        return Array.from(buckets.entries()).map(([, groupRows]) => {
          const sample = groupRows[0];
          const out: any = {
            [args.by[0]]: (sample as any)[args.by[0]],
            _count: { _all: groupRows.length },
          };
          if (args?._sum) {
            out._sum = {};
            if (args._sum.netWeight) {
              out._sum.netWeight = new Prisma.Decimal(
                groupRows.reduce((s, x) => s + Number(x.netWeight), 0).toFixed(3)
              );
            }
            if (args._sum.acquisitionCost) {
              out._sum.acquisitionCost = new Prisma.Decimal(
                groupRows.reduce((s, x) => s + Number(x.acquisitionCost), 0).toFixed(2)
              );
            }
          }
          return out;
        });
      },

      async aggregate(args: any) {
        stats.aggregateCalls += 1;
        const filtered = rows.filter((r) => matchesWhere(r, args?.where));
        const res: any = {
          _count: { _all: filtered.length },
          _sum: {},
        };
        if (args?._sum?.netWeight) {
          res._sum.netWeight = new Prisma.Decimal(
            filtered.reduce((s, x) => s + Number(x.netWeight), 0).toFixed(3)
          );
        }
        if (args?._sum?.grossWeight) {
          res._sum.grossWeight = new Prisma.Decimal(
            filtered.reduce((s, x) => s + Number(x.grossWeight), 0).toFixed(3)
          );
        }
        if (args?._sum?.fineGoldEq) {
          res._sum.fineGoldEq = new Prisma.Decimal(
            filtered.reduce((s, x) => s + Number(x.fineGoldEq), 0).toFixed(3)
          );
        }
        if (args?._sum?.acquisitionCost) {
          res._sum.acquisitionCost = new Prisma.Decimal(
            filtered.reduce((s, x) => s + Number(x.acquisitionCost), 0).toFixed(2)
          );
        }
        return res;
      },
    },

    product: {
      async findMany(args: any) {
        const ids: string[] = args?.where?.id?.in || [];
        stats.productFindManyCalls.push(ids.length);
        return products
          .filter(
            (p) =>
              (!args?.where?.businessId || p.businessId === args.where.businessId) &&
              (ids.length === 0 || ids.includes(p.id))
          )
          .map((p) => ({ id: p.id, category: p.category }));
      },
    },
  };

  return { db, stats };
}

function buildLargeSyntheticDataset() {
  const tenantA = "tenant-sandhya-jaipur";
  const tenantB = "tenant-other-mumbai";

  const products: SyntheticProduct[] = [
    { id: "prod-ring", businessId: tenantA, name: "Royal Kundan Ring", category: "Rings", metal: MetalType.GOLD, defaultPurity: "22K", hsnCode: "7113" },
    { id: "prod-bangle", businessId: tenantA, name: "Jaipuri Kada Bangle", category: "Bangles & Kadas", metal: MetalType.GOLD, defaultPurity: "22K", hsnCode: "7113" },
    { id: "prod-chain", businessId: tenantA, name: "Italian Hollow Chain", category: "Chains", metal: MetalType.GOLD, defaultPurity: "18K", hsnCode: "7113" },
    { id: "prod-payal", businessId: tenantA, name: "Silver Payal", category: "Silver Articles & Payal", metal: MetalType.SILVER, defaultPurity: "925", hsnCode: "7114" },
    { id: "prod-plat", businessId: tenantA, name: "Platinum Solitaire Band", category: "Rings", metal: MetalType.PLATINUM, defaultPurity: "950", hsnCode: "7113" },
    { id: "prod-b-other", businessId: tenantB, name: "Mumbai Gold Necklace", category: "Necklaces & Sets", metal: MetalType.GOLD, defaultPurity: "22K", hsnCode: "7113" },
  ];

  const rows: SyntheticStockRow[] = [];
  const tiedTimestamp = new Date("2026-12-01T10:00:00.000Z");

  // 2,000 items for Tenant A across 2 branches
  for (let i = 1; i <= 2000; i++) {
    const prod = products[(i - 1) % 5];
    const branchId = i % 3 === 0 ? "branch-johari" : "branch-main";
    const status =
      i % 10 === 0
        ? StockStatus.SOLD
        : i % 4 === 0
        ? StockStatus.IN_VAULT
        : StockStatus.IN_SHOWCASE;
    const purityKey =
      prod.metal === MetalType.SILVER
        ? i % 2 === 0
          ? "925"
          : "999"
        : prod.metal === MetalType.PLATINUM
        ? "950"
        : i % 3 === 0
        ? "18K"
        : "22K";
    const netWt = Number((5 + (i % 50) * 0.75).toFixed(3));
    const trayLocation =
      prod.category === "Bangles & Kadas"
        ? `Tray #3 · Bangles ${i % 5}`
        : `Tray #${(i % 4) + 1} · Main`;

    rows.push({
      id: `stk-${String(i).padStart(5, "0")}`,
      businessId: tenantA,
      branchId,
      productId: prod.id,
      variantId: null,
      barcode: `890${String(1000000 + i)}`,
      sku: `${prod.category.slice(0, 3).toUpperCase()}-${purityKey}-${String(i).padStart(4, "0")}`,
      title: `${prod.name} #${i}`,
      metal: prod.metal,
      purityKey,
      grossWeight: new Prisma.Decimal((netWt + 0.5).toFixed(3)),
      stoneWeight: new Prisma.Decimal("0.500"),
      otherDeductions: new Prisma.Decimal("0.000"),
      netWeight: new Prisma.Decimal(netWt.toFixed(3)),
      fineGoldEq: new Prisma.Decimal((netWt * 0.9167).toFixed(3)),
      makingType: "PERCENTAGE",
      makingValue: new Prisma.Decimal("14.00"),
      acquisitionCost: new Prisma.Decimal((netWt * 7500).toFixed(2)),
      trayLocation,
      status,
      supplierId: `sup-${(i % 3) + 1}`,
      supplier: { id: `sup-${(i % 3) + 1}`, name: `Supplier ${(i % 3) + 1}` },
      huid: `AB${String(i).padStart(4, "0")}`,
      // Deliberately create tied timestamps in groups of 25 to test stable id tie-breaking
      dateAcquired: i <= 150 ? tiedTimestamp : new Date(tiedTimestamp.getTime() - i * 60000),
      product: prod,
      variant: null,
      movements: [],
    });
  }

  // 500 competing Tenant B items
  const prodB = products[5];
  for (let i = 1; i <= 500; i++) {
    rows.push({
      id: `stk-b-${String(i).padStart(5, "0")}`,
      businessId: tenantB,
      branchId: "branch-mumbai-1",
      productId: prodB.id,
      variantId: null,
      barcode: `899${String(1000000 + i)}`,
      sku: `MUM-22K-${String(i).padStart(4, "0")}`,
      title: `Mumbai Necklace #${i}`,
      metal: MetalType.GOLD,
      purityKey: "22K",
      grossWeight: new Prisma.Decimal("45.000"),
      stoneWeight: new Prisma.Decimal("1.000"),
      otherDeductions: new Prisma.Decimal("0.000"),
      netWeight: new Prisma.Decimal("44.000"),
      fineGoldEq: new Prisma.Decimal("40.335"),
      makingType: "PERCENTAGE",
      makingValue: new Prisma.Decimal("18.00"),
      acquisitionCost: new Prisma.Decimal("325000.00"),
      trayLocation: "Mumbai Safe",
      status: StockStatus.IN_SHOWCASE,
      supplierId: "sup-mumbai",
      supplier: { id: "sup-mumbai", name: "Mumbai Bullion" },
      huid: `MB${String(i).padStart(4, "0")}`,
      dateAcquired: new Date(tiedTimestamp.getTime() - i * 60000),
      product: prodB,
      variant: null,
      movements: [],
    });
  }

  return { tenantA, tenantB, products, rows };
}

describe("Phase 4B Inventory Search & DB Optimization Tests", () => {
  test("Large Synthetic Inventory (2,500 rows): Computes facets via DB groupBy/aggregate with zero full-table scan", async () => {
    const { tenantA, products, rows } = buildLargeSyntheticDataset();
    const { db, stats } = createSyntheticDb(rows, products);

    const result = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: parseFacetedSearchParams("page=1&limit=25"),
      perms: ROLE_PERMISSIONS.OWNER,
    });

    // Only 1 paginated findMany call for 25 rows (never fetching 2,000 rows!)
    assert.strictEqual(stats.findManyCalls.length, 1);
    assert.strictEqual(stats.findManyCalls[0].take, 25);
    assert.strictEqual(result.items.length, 25);
    assert.strictEqual(result.totalCount, 2000);

    // DB-level aggregations invoked for all 5 facet dimensions + summary
    assert.ok(stats.groupByCalls.includes("metal"));
    assert.ok(stats.groupByCalls.includes("purityKey"));
    assert.ok(stats.groupByCalls.includes("status"));
    assert.ok(stats.groupByCalls.includes("branchId"));
    assert.ok(stats.groupByCalls.includes("productId"));
    assert.strictEqual(stats.aggregateCalls, 1);
    assert.deepStrictEqual(stats.productFindManyCalls, [5]); // Only 5 distinct products fetched!

    // Parity check against pure buildFacets helper on Tenant A rows
    const expectedFacets = buildFacets(rows.filter((r) => r.businessId === tenantA));
    assert.strictEqual(result.facets.metals["GOLD"], expectedFacets.metals["GOLD"]);
    assert.strictEqual(result.facets.metals["SILVER"], expectedFacets.metals["SILVER"]);
    assert.strictEqual(result.facets.metals["PLATINUM"], expectedFacets.metals["PLATINUM"]);
    assert.strictEqual(result.facets.categories["Bangles & Kadas"], expectedFacets.categories["Bangles & Kadas"]);
    assert.strictEqual(result.facets.purities["22K"], expectedFacets.purities["22K"]);
    assert.strictEqual(result.facets.statuses["IN_SHOWCASE"], expectedFacets.statuses["IN_SHOWCASE"]);
    assert.strictEqual(result.facets.branches["branch-main"], expectedFacets.branches["branch-main"]);
    assert.strictEqual(result.facets.branches["branch-johari"], expectedFacets.branches["branch-johari"]);
    assert.ok(typeof result.timingMs === "number" && result.timingMs >= 0);
  });

  test("Pure buildFacetsFromGroupBy matches buildFacets output structure", () => {
    const facets = buildFacetsFromGroupBy({
      metalGroups: [
        { metal: "GOLD", _count: { _all: 12 } },
        { metal: "SILVER", _count: { _all: 4 } },
      ],
      purityGroups: [{ purityKey: "22K", _count: { _all: 10 } }],
      statusGroups: [{ status: "IN_SHOWCASE", _count: { _all: 14 } }],
      branchGroups: [
        { branchId: "branch-1", _count: { _all: 11 } },
        { branchId: null, _count: { _all: 5 } },
      ],
      productGroups: [
        { productId: "p1", _count: { _all: 7 } },
        { productId: "p2", _count: { _all: 9 } },
      ],
      products: [
        { id: "p1", category: "Rings" },
        { id: "p2", category: "Rings" },
      ],
    });

    assert.strictEqual(facets.metals["GOLD"], 12);
    assert.strictEqual(facets.categories["Rings"], 16);
    assert.strictEqual(facets.branches["branch-1"], 11);
    assert.strictEqual(facets.branches["UNASSIGNED"], 5);
  });

  test("Exact Barcode Fast Lookup (exactBarcode=1 & auto fast-path): Uses unique point lookup with zero findMany scan", async () => {
    const { tenantA, products, rows } = buildLargeSyntheticDataset();
    const { db, stats } = createSyntheticDb(rows, products);

    // 1. Explicit exactBarcode=1
    const exactRes = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: parseFacetedSearchParams("exactBarcode=1&q=8901000420"),
      perms: ROLE_PERMISSIONS.OWNER,
    });

    assert.strictEqual(stats.findUniqueCalls.length, 1);
    assert.strictEqual(stats.findManyCalls.length, 0, "Must not run findMany OR scan");
    assert.strictEqual(exactRes.exactBarcodeMatch, true);
    assert.strictEqual(exactRes.totalCount, 1);
    assert.strictEqual(exactRes.items.length, 1);
    assert.strictEqual(exactRes.items[0].barcode, "8901000420");

    // 2. Explicit exactBarcode=1 with nonexistent barcode does NOT fall back to OR scan
    const missRes = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: parseFacetedSearchParams("exactBarcode=1&q=8909999999"),
      perms: ROLE_PERMISSIONS.OWNER,
    });
    assert.strictEqual(stats.findManyCalls.length, 0);
    assert.strictEqual(missRes.items.length, 0);
    assert.strictEqual(missRes.totalCount, 0);

    // 3. Auto fast-path when scanning a barcode-like token without exactBarcode=1
    const autoRes = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: parseFacetedSearchParams("q=8901000777"),
      perms: ROLE_PERMISSIONS.OWNER,
    });
    assert.strictEqual(stats.findManyCalls.length, 0);
    assert.strictEqual(autoRes.exactBarcodeMatch, true);
    assert.strictEqual(autoRes.items[0].barcode, "8901000777");
  });

  test("Combined Filters: Accurately filters category + metal + purity + weight range + trayLocation together", async () => {
    const { tenantA, products, rows } = buildLargeSyntheticDataset();
    const { db } = createSyntheticDb(rows, products);

    const params = parseFacetedSearchParams(
      "category=Bangles%20%26%20Kadas&metal=GOLD&purity=22K&minWeight=20&maxWeight=35&trayLocation=Tray%20%233"
    );

    const result = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: { ...params, limit: 200 },
      perms: ROLE_PERMISSIONS.OWNER,
    });

    const expected = rows.filter(
      (r) =>
        r.businessId === tenantA &&
        r.product.category === "Bangles & Kadas" &&
        r.metal === MetalType.GOLD &&
        r.purityKey === "22K" &&
        Number(r.netWeight) >= 20 &&
        Number(r.netWeight) <= 35 &&
        String(r.trayLocation).includes("Tray #3")
    );

    assert.ok(expected.length > 0);
    assert.strictEqual(result.totalCount, expected.length);
    for (const item of result.items) {
      assert.strictEqual(item.product.category, "Bangles & Kadas");
      assert.strictEqual(item.metal, MetalType.GOLD);
      assert.strictEqual(item.purityKey, "22K");
      assert.ok(Number(item.netWeight) >= 20 && Number(item.netWeight) <= 35);
      assert.ok(String(item.trayLocation).includes("Tray #3"));
    }
  });

  test("Stable Multi-Column Pagination (Page & Cursor): Zero skipped or duplicated records across tied timestamps/weights", async () => {
    const { tenantA, products, rows } = buildLargeSyntheticDataset();
    const { db } = createSyntheticDb(rows, products);

    // 1. Page-based pagination across tied dateAcquired timestamps (first 150 items share exact dateAcquired)
    const seenPageIds: string[] = [];
    for (let page = 1; page <= 10; page++) {
      const res = await executeFacetedStockSearch(db, {
        businessId: tenantA,
        params: { category: "Rings", metal: "GOLD", sortBy: "dateAcquired", sortDir: "desc", page, limit: 17 },
        perms: ROLE_PERMISSIONS.OWNER,
      });
      for (const it of res.items) {
        seenPageIds.push(it.id);
      }
      if (!res.pagination.hasNextPage) break;
    }

    const expectedRingCount = rows.filter(
      (r) => r.businessId === tenantA && r.product.category === "Rings" && r.metal === MetalType.GOLD
    ).length;

    const uniquePageIds = new Set(seenPageIds);
    assert.strictEqual(seenPageIds.length, uniquePageIds.size, "Must have zero duplicate records across pages");
    assert.strictEqual(uniquePageIds.size, Math.min(expectedRingCount, 170));

    // 2. Full cursor pagination traversal across tied netWeight values
    const seenCursorIds: string[] = [];
    let cursor: string | undefined = undefined;
    let safetyCounter = 0;
    while (safetyCounter < 50) {
      safetyCounter++;
      const res = await executeFacetedStockSearch(db, {
        businessId: tenantA,
        params: { metal: "SILVER", sortBy: "netWeight", sortDir: "asc", cursor, limit: 23 },
        perms: ROLE_PERMISSIONS.OWNER,
      });
      for (const it of res.items) {
        seenCursorIds.push(it.id);
      }
      if (!res.pagination.hasNextPage || !res.pagination.nextCursor) break;
      cursor = res.pagination.nextCursor;
    }

    const expectedSilverCount = rows.filter(
      (r) => r.businessId === tenantA && r.metal === MetalType.SILVER
    ).length;

    const uniqueCursorIds = new Set(seenCursorIds);
    assert.strictEqual(seenCursorIds.length, uniqueCursorIds.size, "Cursor pagination must have zero duplicates");
    assert.strictEqual(uniqueCursorIds.size, expectedSilverCount, "Cursor pagination must visit every record without skips");

    // Verify buildStockOrderBy always appends id tie-breaker
    const orderBy = buildStockOrderBy("netWeight", "asc", ROLE_PERMISSIONS.OWNER);
    assert.deepStrictEqual(orderBy, [{ netWeight: "asc" }, { id: "asc" }]);
  });

  test("Strict Tenant & Branch Isolation: Prevents cross-tenant and cross-branch data leakage", async () => {
    const { tenantA, tenantB, products, rows } = buildLargeSyntheticDataset();
    const { db } = createSyntheticDb(rows, products);

    // Rejects missing/empty businessId
    await assert.rejects(
      async () =>
        executeFacetedStockSearch(db, {
          businessId: "",
          params: {},
        }),
      /Tenant isolation violation/
    );

    // Tenant A cannot fetch Tenant B's barcode even via exactBarcode=1
    const crossTenantBarcode = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: parseFacetedSearchParams("exactBarcode=1&q=8991000001"),
      perms: ROLE_PERMISSIONS.OWNER,
    });
    assert.strictEqual(crossTenantBarcode.items.length, 0);
    assert.strictEqual(crossTenantBarcode.totalCount, 0);

    // Tenant B only sees its 500 items and facets
    const tenantBRes = await executeFacetedStockSearch(db, {
      businessId: tenantB,
      params: { page: 1, limit: 50 },
      perms: ROLE_PERMISSIONS.OWNER,
    });
    assert.strictEqual(tenantBRes.totalCount, 500);
    assert.strictEqual(tenantBRes.facets.categories["Rings"], undefined);
    assert.strictEqual(tenantBRes.facets.categories["Necklaces & Sets"], 500);

    // Branch isolation: branch-johari only returns branch-johari items & facets
    const branchRes = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      branchId: "branch-johari",
      params: { page: 1, limit: 50 },
      perms: ROLE_PERMISSIONS.OWNER,
    });
    const expectedJohariCount = rows.filter(
      (r) => r.businessId === tenantA && r.branchId === "branch-johari"
    ).length;
    assert.strictEqual(branchRes.totalCount, expectedJohariCount);
    assert.ok(branchRes.items.every((it) => it.branchId === "branch-johari"));
    assert.strictEqual(branchRes.facets.branches["branch-main"], undefined);

    // Barcode belonging to branch-main is hidden when scoped to branch-johari
    const mainBranchBarcode = rows.find(
      (r) => r.businessId === tenantA && r.branchId === "branch-main"
    )!.barcode;
    const crossBranchBarcode = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      branchId: "branch-johari",
      params: { exactBarcode: true, q: mainBranchBarcode },
      perms: ROLE_PERMISSIONS.OWNER,
    });
    assert.strictEqual(crossBranchBarcode.items.length, 0);
  });

  test("RBAC Cost Redaction: Redacts acquisitionCost, supplier, summary valuation, and cost-sort for SALESPERSON vs OWNER", async () => {
    const { tenantA, products, rows } = buildLargeSyntheticDataset();
    const { db } = createSyntheticDb(rows, products);

    // SALESPERSON search (even when trying to sort by acquisitionCost)
    const salesRes = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: parseFacetedSearchParams("sortBy=acquisitionCost&sortDir=desc&limit=10"),
      perms: ROLE_PERMISSIONS.SALESPERSON,
    });

    assert.strictEqual(salesRes.sort.sortBy, "dateAcquired", "Unauthorized cost sort must downgrade to dateAcquired");
    assert.strictEqual(salesRes.summary.totalAcquisitionCost, null, "Summary valuation must be null for SALESPERSON");
    for (const item of salesRes.items) {
      assert.strictEqual(item.acquisitionCost, null);
      assert.strictEqual(item.supplier, undefined);
      assert.strictEqual(item.supplierId, undefined);
    }

    // OWNER search
    const ownerRes = await executeFacetedStockSearch(db, {
      businessId: tenantA,
      params: parseFacetedSearchParams("sortBy=acquisitionCost&sortDir=desc&limit=10"),
      perms: ROLE_PERMISSIONS.OWNER,
    });

    assert.strictEqual(ownerRes.sort.sortBy, "acquisitionCost");
    assert.ok(typeof ownerRes.summary.totalAcquisitionCost === "number" && ownerRes.summary.totalAcquisitionCost > 0);
    for (const item of ownerRes.items) {
      assert.ok(item.acquisitionCost !== null && Number(item.acquisitionCost) > 0);
      assert.ok(item.supplier && item.supplier.name);
    }
  });
});
