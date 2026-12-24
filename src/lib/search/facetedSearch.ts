import { Prisma, MetalType, StockStatus } from "@prisma/client";
import { extractSessionFromRequest } from "@/lib/authSessionHelper";
import { redactRawStockForPermissions } from "@/lib/prismaMappers";

export const VALID_SORT_FIELDS = [
  "dateAcquired",
  "netWeight",
  "grossWeight",
  "title",
  "sku",
  "acquisitionCost",
] as const;

export type StockSortField = (typeof VALID_SORT_FIELDS)[number];
export type SortDirection = "asc" | "desc";

export interface FacetedSearchParams {
  q?: string;
  barcode?: string;
  exactBarcode?: boolean;
  metal?: string;
  purity?: string;
  category?: string;
  minWeight?: string | number;
  maxWeight?: string | number;
  status?: string;
  trayLocation?: string;
  sortBy?: StockSortField;
  sortDir?: SortDirection;
  cursor?: string;
  page?: number;
  limit?: number;
}

export interface FacetCount {
  value: string;
  count: number;
}

export type FacetList = FacetCount[] & Record<string, number>;

export interface FacetsResponse {
  metals: FacetList;
  categories: FacetList;
  purities: FacetList;
  statuses: FacetList;
  branches: FacetList;
}

export interface SearchSummary {
  totalActiveCount: number;
  goldNetWeight: number;
  silverNetWeight: number;
  platinumNetWeight: number;
  totalNetWeight: number;
  totalGrossWeight: number;
  totalFineWeight: number;
  totalAcquisitionCost: number | null;
}

export interface SearchPagination {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  nextCursor: string | null;
}

export interface SessionContext {
  businessId: string;
  userId?: string;
  role?: string;
}

export interface SearchPermissions {
  VIEW_PURCHASE_COSTS?: boolean;
}

export interface SearchDbClient {
  stockItem: {
    findMany: (args: any) => Promise<any[]>;
    findUnique: (args: any) => Promise<any>;
    count: (args: any) => Promise<number>;
    groupBy: (args: any) => Promise<any[]>;
    aggregate: (args: any) => Promise<any>;
  };
  product: {
    findMany: (args: any) => Promise<Array<{ id: string; category: string }>>;
  };
}

export interface FacetedSearchResult {
  items: any[];
  totalCount: number;
  facets: FacetsResponse;
  summary: SearchSummary;
  pagination: SearchPagination;
  sort: {
    sortBy: StockSortField;
    sortDir: SortDirection;
  };
  exactBarcodeMatch: boolean;
  timingMs: number;
}

export const VALID_METALS: MetalType[] = [
  MetalType.GOLD,
  MetalType.SILVER,
  MetalType.PLATINUM,
];

export const VALID_STOCK_STATUSES: StockStatus[] = [
  StockStatus.IN_SHOWCASE,
  StockStatus.IN_VAULT,
  StockStatus.RESERVED,
  StockStatus.SOLD,
  StockStatus.WITH_KARIGAR,
  StockStatus.IN_REPAIR,
  StockStatus.ON_MEMO,
  StockStatus.DAMAGED,
  StockStatus.RETURNED_TO_SUPPLIER,
];

const DEFAULT_STOCK_INCLUDE = {
  product: true,
  variant: true,
  movements: {
    orderBy: { timestamp: "desc" as const },
    take: 3,
  },
};

function createFacetList(map: Record<string, number>): FacetList {
  const list: FacetCount[] = Object.entries(map).map(([value, count]) => ({
    value,
    count,
  }));
  for (const [key, val] of Object.entries(map)) {
    (list as any)[key] = val;
  }
  return list as FacetList;
}

function readGroupCount(groupRow: { _count?: number | { _all?: number } }): number {
  if (typeof groupRow._count === "number") return groupRow._count;
  return groupRow._count?._all ?? 0;
}

/**
 * Parses query parameters from URL or search string into structured FacetedSearchParams.
 * Strips unknown/dangerous keys to guarantee client parameters cannot inject or override tenant.
 */
export function parseFacetedSearchParams(
  input: URLSearchParams | URL | string
): FacetedSearchParams {
  let searchParams: URLSearchParams;

  if (typeof input === "string") {
    if (input.startsWith("http://") || input.startsWith("https://")) {
      searchParams = new URL(input).searchParams;
    } else {
      const queryString = input.includes("?")
        ? input.slice(input.indexOf("?") + 1)
        : input;
      searchParams = new URLSearchParams(queryString);
    }
  } else if (input instanceof URL) {
    searchParams = input.searchParams;
  } else {
    searchParams = input;
  }

  const q = searchParams.get("q")?.trim() || undefined;
  const barcode = searchParams.get("barcode")?.trim() || undefined;
  const rawExactBarcode = searchParams.get("exactBarcode")?.trim().toLowerCase();
  const exactBarcode =
    rawExactBarcode === "1" || rawExactBarcode === "true" ? true : undefined;

  const metal = searchParams.get("metal")?.trim() || undefined;
  const purity = searchParams.get("purity")?.trim() || undefined;
  const category = searchParams.get("category")?.trim() || undefined;
  const minWeight = searchParams.get("minWeight")?.trim() || undefined;
  const maxWeight = searchParams.get("maxWeight")?.trim() || undefined;
  const status = searchParams.get("status")?.trim() || undefined;
  const trayLocation = searchParams.get("trayLocation")?.trim() || undefined;

  const rawSortBy = searchParams.get("sortBy")?.trim();
  const sortBy = VALID_SORT_FIELDS.includes(rawSortBy as StockSortField)
    ? (rawSortBy as StockSortField)
    : undefined;
  const rawSortDir = searchParams.get("sortDir")?.trim().toLowerCase();
  const sortDir: SortDirection | undefined =
    rawSortDir === "asc" || rawSortDir === "desc" ? rawSortDir : undefined;

  const cursor = searchParams.get("cursor")?.trim() || undefined;

  const rawPage = parseInt(searchParams.get("page") || "1", 10);
  const rawLimit = parseInt(searchParams.get("limit") || "50", 10);

  const page = isNaN(rawPage) || rawPage < 1 ? 1 : rawPage;
  const limit = isNaN(rawLimit) || rawLimit < 1 ? 50 : Math.min(rawLimit, 200);

  return {
    ...(q ? { q } : {}),
    ...(barcode ? { barcode } : {}),
    ...(exactBarcode ? { exactBarcode } : {}),
    ...(metal ? { metal } : {}),
    ...(purity ? { purity } : {}),
    ...(category ? { category } : {}),
    ...(minWeight !== undefined ? { minWeight } : {}),
    ...(maxWeight !== undefined ? { maxWeight } : {}),
    ...(status ? { status } : {}),
    ...(trayLocation ? { trayLocation } : {}),
    ...(sortBy ? { sortBy } : {}),
    ...(sortDir ? { sortDir } : {}),
    ...(cursor ? { cursor } : {}),
    page,
    limit,
  };
}

/**
 * Validates and normalizes sort parameters, blocking purchase-cost sorting for unauthorized roles.
 */
export function normalizeSortOptions(
  sortBy?: string,
  sortDir?: string,
  perms?: SearchPermissions
): { sortBy: StockSortField; sortDir: SortDirection } {
  const candidate = VALID_SORT_FIELDS.includes(sortBy as StockSortField)
    ? (sortBy as StockSortField)
    : "dateAcquired";
  const resolvedSortBy: StockSortField =
    candidate === "acquisitionCost" && !perms?.VIEW_PURCHASE_COSTS
      ? "dateAcquired"
      : candidate;
  const resolvedSortDir: SortDirection = sortDir === "asc" ? "asc" : "desc";
  return { sortBy: resolvedSortBy, sortDir: resolvedSortDir };
}

/**
 * Builds deterministic multi-column Prisma orderBy with `id` tie-breaker
 * so cursor and page pagination never skip or duplicate records.
 */
export function buildStockOrderBy(
  sortBy?: string,
  sortDir?: string,
  perms?: SearchPermissions
): Prisma.StockItemOrderByWithRelationInput[] {
  const normalized = normalizeSortOptions(sortBy, sortDir, perms);
  if (normalized.sortBy === "dateAcquired") {
    return [{ dateAcquired: normalized.sortDir }, { id: normalized.sortDir }];
  }
  if (normalized.sortBy === "netWeight") {
    return [{ netWeight: normalized.sortDir }, { id: normalized.sortDir }];
  }
  if (normalized.sortBy === "grossWeight") {
    return [{ grossWeight: normalized.sortDir }, { id: normalized.sortDir }];
  }
  if (normalized.sortBy === "title") {
    return [{ title: normalized.sortDir }, { id: normalized.sortDir }];
  }
  if (normalized.sortBy === "sku") {
    return [{ sku: normalized.sortDir }, { id: normalized.sortDir }];
  }
  return [{ acquisitionCost: normalized.sortDir }, { id: normalized.sortDir }];
}

/**
 * Builds a strict Prisma where clause enforcing multi-tenant isolation.
 * Throws an explicit error if businessId is missing or empty.
 */
export function buildFacetedSearchWhereClause(options: {
  businessId: string;
  branchId?: string | null;
  params: FacetedSearchParams;
}): Prisma.StockItemWhereInput {
  const { businessId, branchId, params } = options;

  if (!businessId || typeof businessId !== "string" || !businessId.trim()) {
    throw new Error(
      "Tenant isolation violation: businessId is strictly required and cannot be empty."
    );
  }

  const where: Prisma.StockItemWhereInput = {
    businessId: businessId.trim(),
    ...(branchId && branchId.trim() ? { branchId: branchId.trim() } : {}),
  };

  // 1. Exact barcode fast-path OR multi-attribute text search (q)
  if (params.barcode && params.barcode.trim()) {
    where.barcode = { equals: params.barcode.trim() };
  } else if (params.exactBarcode && params.q && params.q.trim()) {
    where.barcode = { equals: params.q.trim() };
  } else if (params.q && params.q.trim()) {
    const q = params.q.trim();
    where.OR = [
      { barcode: { equals: q } },
      { huid: { equals: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
      { product: { name: { contains: q, mode: "insensitive" } } },
      { title: { contains: q, mode: "insensitive" } },
    ];
  }

  // 2. Metal Enum Filter (GOLD, SILVER, PLATINUM)
  if (params.metal && params.metal.trim()) {
    const normalizedMetal = params.metal.trim().toUpperCase() as MetalType;
    if (VALID_METALS.includes(normalizedMetal)) {
      where.metal = normalizedMetal;
    }
  }

  // 3. Purity Filter (24K, 22K, 18K, 14K, 925, etc.)
  if (params.purity && params.purity.trim()) {
    where.purityKey = { equals: params.purity.trim(), mode: "insensitive" };
  }

  // 4. Category Filter (Rings, Bangles, etc.)
  if (params.category && params.category.trim()) {
    where.product = {
      ...(where.product as object),
      category: { equals: params.category.trim(), mode: "insensitive" },
    };
  }

  // 5. Decimal Weight Range Filters on netWeight
  const weightFilter: Record<string, Prisma.Decimal> = {};
  if (
    params.minWeight !== undefined &&
    params.minWeight !== null &&
    params.minWeight !== ""
  ) {
    const minVal = Number(params.minWeight);
    if (!isNaN(minVal)) {
      weightFilter.gte = new Prisma.Decimal(minVal);
    }
  }
  if (
    params.maxWeight !== undefined &&
    params.maxWeight !== null &&
    params.maxWeight !== ""
  ) {
    const maxVal = Number(params.maxWeight);
    if (!isNaN(maxVal)) {
      weightFilter.lte = new Prisma.Decimal(maxVal);
    }
  }
  if (Object.keys(weightFilter).length > 0) {
    where.netWeight = weightFilter;
  }

  // 6. Status filter (StockStatus enum)
  if (params.status && params.status.trim()) {
    const normalizedStatus = params.status.trim().toUpperCase() as StockStatus;
    if (VALID_STOCK_STATUSES.includes(normalizedStatus)) {
      where.status = normalizedStatus;
    }
  }

  // 7. Tray location filter
  if (params.trayLocation && params.trayLocation.trim()) {
    where.trayLocation = {
      contains: params.trayLocation.trim(),
      mode: "insensitive",
    };
  }

  return where;
}

/**
 * Checks whether a single StockItem row returned via exact-barcode point lookup
 * satisfies active branch isolation and faceted filter constraints.
 */
export function matchesExactBarcodeFilters(
  row: Record<string, any> | null | undefined,
  options: { branchId?: string | null; params: FacetedSearchParams }
): boolean {
  if (!row) return false;
  const { branchId, params } = options;

  if (branchId && branchId.trim() && row.branchId !== branchId.trim()) {
    return false;
  }

  if (params.metal && params.metal.trim()) {
    const normalizedMetal = params.metal.trim().toUpperCase() as MetalType;
    if (VALID_METALS.includes(normalizedMetal) && row.metal !== normalizedMetal) {
      return false;
    }
  }

  if (params.purity && params.purity.trim()) {
    if (String(row.purityKey || "").toLowerCase() !== params.purity.trim().toLowerCase()) {
      return false;
    }
  }

  if (params.category && params.category.trim()) {
    const rowCat = String(row.product?.category || "").toLowerCase();
    if (rowCat !== params.category.trim().toLowerCase()) {
      return false;
    }
  }

  if (params.status && params.status.trim()) {
    const normalizedStatus = params.status.trim().toUpperCase() as StockStatus;
    if (VALID_STOCK_STATUSES.includes(normalizedStatus) && row.status !== normalizedStatus) {
      return false;
    }
  }

  if (params.trayLocation && params.trayLocation.trim()) {
    const tray = String(row.trayLocation || "").toLowerCase();
    if (!tray.includes(params.trayLocation.trim().toLowerCase())) {
      return false;
    }
  }

  const netWt = Number(row.netWeight);
  if (params.minWeight !== undefined && params.minWeight !== null && params.minWeight !== "") {
    const minVal = Number(params.minWeight);
    if (!isNaN(minVal) && netWt < minVal) return false;
  }
  if (params.maxWeight !== undefined && params.maxWeight !== null && params.maxWeight !== "") {
    const maxVal = Number(params.maxWeight);
    if (!isNaN(maxVal) && netWt > maxVal) return false;
  }

  return true;
}

/**
 * Pure helper converting DB-level groupBy results into FacetsResponse.
 * Avoids full-table StockItem fetches in production while preserving identical facet output.
 */
export function buildFacetsFromGroupBy(input: {
  metalGroups: Array<{ metal?: string | null; _count?: number | { _all?: number } }>;
  purityGroups: Array<{ purityKey?: string | null; _count?: number | { _all?: number } }>;
  statusGroups: Array<{ status?: string | null; _count?: number | { _all?: number } }>;
  branchGroups?: Array<{ branchId?: string | null; _count?: number | { _all?: number } }>;
  productGroups: Array<{ productId?: string | null; _count?: number | { _all?: number } }>;
  products: Array<{ id: string; category?: string | null }>;
}): FacetsResponse {
  const metalMap: Record<string, number> = {};
  const purityMap: Record<string, number> = {};
  const statusMap: Record<string, number> = {};
  const branchMap: Record<string, number> = {};
  const categoryMap: Record<string, number> = {};

  for (const row of input.metalGroups) {
    if (row.metal) {
      metalMap[row.metal] = (metalMap[row.metal] || 0) + readGroupCount(row);
    }
  }

  for (const row of input.purityGroups) {
    if (row.purityKey) {
      purityMap[row.purityKey] = (purityMap[row.purityKey] || 0) + readGroupCount(row);
    }
  }

  for (const row of input.statusGroups) {
    if (row.status) {
      statusMap[row.status] = (statusMap[row.status] || 0) + readGroupCount(row);
    }
  }

  for (const row of input.branchGroups || []) {
    const key = row.branchId || "UNASSIGNED";
    branchMap[key] = (branchMap[key] || 0) + readGroupCount(row);
  }

  const productCategoryById = new Map<string, string>();
  for (const prod of input.products) {
    if (prod.id && prod.category) {
      productCategoryById.set(prod.id, prod.category);
    }
  }

  for (const row of input.productGroups) {
    if (row.productId) {
      const cat = productCategoryById.get(row.productId);
      if (cat) {
        categoryMap[cat] = (categoryMap[cat] || 0) + readGroupCount(row);
      }
    }
  }

  return {
    metals: createFacetList(metalMap),
    categories: createFacetList(categoryMap),
    purities: createFacetList(purityMap),
    statuses: createFacetList(statusMap),
    branches: createFacetList(branchMap),
  };
}

/**
 * Aggregates raw item rows into facets with counts for metals, categories, purities, statuses, and branches.
 * Preserved for unit testing and offline/in-memory fallback mode.
 */
export function buildFacets(
  records: Array<{
    metal?: string | null;
    purityKey?: string | null;
    status?: string | null;
    branchId?: string | null;
    product?: { category?: string | null } | null;
  }>
): FacetsResponse {
  const metalMap: Record<string, number> = {};
  const categoryMap: Record<string, number> = {};
  const purityMap: Record<string, number> = {};
  const statusMap: Record<string, number> = {};
  const branchMap: Record<string, number> = {};

  for (const r of records) {
    if (r.metal) {
      metalMap[r.metal] = (metalMap[r.metal] || 0) + 1;
    }
    if (r.purityKey) {
      purityMap[r.purityKey] = (purityMap[r.purityKey] || 0) + 1;
    }
    if (r.status) {
      statusMap[r.status] = (statusMap[r.status] || 0) + 1;
    }
    if (r.product?.category) {
      categoryMap[r.product.category] =
        (categoryMap[r.product.category] || 0) + 1;
    }
    if (r.branchId !== undefined) {
      const branchKey = r.branchId || "UNASSIGNED";
      branchMap[branchKey] = (branchMap[branchKey] || 0) + 1;
    }
  }

  return {
    metals: createFacetList(metalMap),
    categories: createFacetList(categoryMap),
    purities: createFacetList(purityMap),
    statuses: createFacetList(statusMap),
    branches: createFacetList(branchMap),
  };
}

/**
 * Executes database-backed faceted stock search using DB-level groupBy/aggregate facets,
 * O(1) exact barcode fast-path, stable multi-column sorting, cursor/page pagination,
 * strict tenant/branch isolation, permission-based cost redaction, and query timing metrics.
 */
export async function executeFacetedStockSearch(
  db: SearchDbClient,
  options: {
    businessId: string;
    branchId?: string | null;
    params: FacetedSearchParams;
    perms?: SearchPermissions;
  }
): Promise<FacetedSearchResult> {
  const startTime = performance.now();
  const { businessId, branchId, params, perms } = options;

  if (!businessId || typeof businessId !== "string" || !businessId.trim()) {
    throw new Error(
      "Tenant isolation violation: businessId is strictly required and cannot be empty."
    );
  }

  const cleanBusinessId = businessId.trim();
  const cleanBranchId = branchId && branchId.trim() ? branchId.trim() : null;
  const canViewCosts = Boolean(perms?.VIEW_PURCHASE_COSTS);

  const facetScopeWhere: Prisma.StockItemWhereInput = {
    businessId: cleanBusinessId,
    ...(cleanBranchId ? { branchId: cleanBranchId } : {}),
  };

  const activeScopeWhere: Prisma.StockItemWhereInput = {
    ...facetScopeWhere,
    status: { not: StockStatus.SOLD },
  };

  const resolvedSort = normalizeSortOptions(params.sortBy, params.sortDir, perms);
  const orderBy = buildStockOrderBy(resolvedSort.sortBy, resolvedSort.sortDir, perms);
  const page = params.page && params.page > 0 ? params.page : 1;
  const limit = params.limit && params.limit > 0 ? Math.min(params.limit, 200) : 50;

  // Determine exact barcode fast-path targets
  const explicitBarcode =
    params.barcode?.trim() ||
    (params.exactBarcode && params.q?.trim() ? params.q.trim() : undefined);
  const autoBarcodeCandidate =
    !explicitBarcode &&
    !params.cursor &&
    page === 1 &&
    params.q &&
    /^[0-9]{8,16}$/.test(params.q.trim())
      ? params.q.trim()
      : undefined;

  // Start DB-level facet & summary aggregations in parallel (zero full-stock row fetch)
  const aggregationsPromise = Promise.all([
    db.stockItem.groupBy({
      by: ["metal"],
      where: facetScopeWhere,
      _count: { _all: true },
    }),
    db.stockItem.groupBy({
      by: ["purityKey"],
      where: facetScopeWhere,
      _count: { _all: true },
    }),
    db.stockItem.groupBy({
      by: ["status"],
      where: facetScopeWhere,
      _count: { _all: true },
    }),
    db.stockItem.groupBy({
      by: ["branchId"],
      where: facetScopeWhere,
      _count: { _all: true },
    }),
    db.stockItem.groupBy({
      by: ["productId"],
      where: facetScopeWhere,
      _count: { _all: true },
    }),
    db.stockItem.groupBy({
      by: ["metal"],
      where: activeScopeWhere,
      _count: { _all: true },
      _sum: {
        netWeight: true,
        ...(canViewCosts ? { acquisitionCost: true } : {}),
      },
    }),
    db.stockItem.aggregate({
      where: activeScopeWhere,
      _count: { _all: true },
      _sum: {
        netWeight: true,
        grossWeight: true,
        fineGoldEq: true,
        ...(canViewCosts ? { acquisitionCost: true } : {}),
      },
    }),
  ]);

  // Execute item lookup (exact barcode fast-path or standard paginated query)
  let rawItems: any[] = [];
  let totalCount = 0;
  let hasNextPage = false;
  let nextCursor: string | null = null;
  let exactBarcodeMatch = false;

  const barcodeLookupCode = explicitBarcode || autoBarcodeCandidate;
  let fastPathHandled = false;

  if (barcodeLookupCode) {
    const uniqueHit = await db.stockItem.findUnique({
      where: {
        businessId_barcode: {
          businessId: cleanBusinessId,
          barcode: barcodeLookupCode,
        },
      },
      include: DEFAULT_STOCK_INCLUDE,
    });

    if (uniqueHit && matchesExactBarcodeFilters(uniqueHit, { branchId: cleanBranchId, params })) {
      rawItems = [uniqueHit];
      totalCount = 1;
      hasNextPage = false;
      nextCursor = null;
      exactBarcodeMatch = true;
      fastPathHandled = true;
    } else if (explicitBarcode) {
      // Explicit exactBarcode=1 / barcode= never falls back to fuzzy OR scan
      rawItems = [];
      totalCount = 0;
      hasNextPage = false;
      nextCursor = null;
      exactBarcodeMatch = false;
      fastPathHandled = true;
    }
  }

  if (!fastPathHandled) {
    const where = buildFacetedSearchWhereClause({
      businessId: cleanBusinessId,
      branchId: cleanBranchId,
      params,
    });

    if (params.cursor) {
      const [rows, count] = await Promise.all([
        db.stockItem.findMany({
          where,
          include: DEFAULT_STOCK_INCLUDE,
          orderBy,
          cursor: { id: params.cursor },
          skip: 1,
          take: limit + 1,
        }),
        db.stockItem.count({ where }),
      ]);
      hasNextPage = rows.length > limit;
      rawItems = hasNextPage ? rows.slice(0, limit) : rows;
      totalCount = count;
      nextCursor =
        hasNextPage && rawItems.length > 0
          ? rawItems[rawItems.length - 1].id
          : null;
    } else {
      const skip = (page - 1) * limit;
      const [rows, count] = await Promise.all([
        db.stockItem.findMany({
          where,
          include: DEFAULT_STOCK_INCLUDE,
          orderBy,
          skip,
          take: limit,
        }),
        db.stockItem.count({ where }),
      ]);
      rawItems = rows;
      totalCount = count;
      hasNextPage = skip + rawItems.length < totalCount;
      nextCursor =
        hasNextPage && rawItems.length > 0
          ? rawItems[rawItems.length - 1].id
          : null;
    }
  }

  const [
    metalGroups,
    purityGroups,
    statusGroups,
    branchGroups,
    productGroups,
    activeMetalGroups,
    activeAggregate,
  ] = await aggregationsPromise;

  const distinctProductIds = Array.from(
    new Set(
      (productGroups || [])
        .map((g: { productId?: string | null }) => g.productId)
        .filter((id: string | null | undefined): id is string => Boolean(id))
    )
  );

  const products =
    distinctProductIds.length > 0
      ? await db.product.findMany({
          where: {
            businessId: cleanBusinessId,
            id: { in: distinctProductIds },
          },
          select: { id: true, category: true },
        })
      : [];

  const facets = buildFacetsFromGroupBy({
    metalGroups,
    purityGroups,
    statusGroups,
    branchGroups,
    productGroups,
    products,
  });

  let goldNetWeight = 0;
  let silverNetWeight = 0;
  let platinumNetWeight = 0;
  for (const row of activeMetalGroups || []) {
    const wt = Number(row._sum?.netWeight ?? 0);
    if (row.metal === MetalType.GOLD) goldNetWeight = wt;
    else if (row.metal === MetalType.SILVER) silverNetWeight = wt;
    else if (row.metal === MetalType.PLATINUM) platinumNetWeight = wt;
  }

  const summary: SearchSummary = {
    totalActiveCount:
      typeof activeAggregate?._count === "number"
        ? activeAggregate._count
        : activeAggregate?._count?._all ?? 0,
    goldNetWeight,
    silverNetWeight,
    platinumNetWeight,
    totalNetWeight: Number(activeAggregate?._sum?.netWeight ?? 0),
    totalGrossWeight: Number(activeAggregate?._sum?.grossWeight ?? 0),
    totalFineWeight: Number(activeAggregate?._sum?.fineGoldEq ?? 0),
    totalAcquisitionCost: canViewCosts
      ? Number(activeAggregate?._sum?.acquisitionCost ?? 0)
      : null,
  };

  const sanitizedItems = rawItems.map((row) =>
    redactRawStockForPermissions(row, { VIEW_PURCHASE_COSTS: canViewCosts })
  );

  const timingMs = Math.max(
    0,
    Math.round((performance.now() - startTime) * 100) / 100
  );

  return {
    items: sanitizedItems,
    totalCount,
    facets,
    summary,
    pagination: {
      page,
      limit,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      hasNextPage,
      hasPrevPage: params.cursor ? Boolean(params.cursor) : page > 1,
      nextCursor,
    },
    sort: resolvedSort,
    exactBarcodeMatch,
    timingMs,
  };
}

/**
 * Parses a standard Cookie header into key-value pairs.
 */
export function parseCookieHeader(
  cookieHeader: string | null | undefined
): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx > -1) {
      const key = pair.slice(0, idx).trim();
      const val = pair.slice(idx + 1).trim();
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

/**
 * Extracts authenticated session context strictly from cryptographic HMAC session.
 * Rejects header spoofing and raw unverified JSON.
 */
export function extractSessionContext(
  request: Request
): SessionContext | null {
  const session = extractSessionFromRequest(request);
  if (session?.businessId && session.businessId.trim()) {
    return {
      businessId: session.businessId.trim(),
      userId: session.id,
      role: session.role,
    };
  }
  return null;
}
