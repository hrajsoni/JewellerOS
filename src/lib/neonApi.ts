import { FinalizedInvoice, SalesReturnRecord } from "../modules/invoicing/types";
import { StockItem } from "../modules/inventory/types";
import { Customer, NewCustomerInput } from "../modules/customers/types";
import { GirviLoan, NewGirviInput } from "../modules/girvi/types";
import {
  Karigar,
  KarigarTransaction,
  IssueMetalInput,
  ReceiveOrnamentInput,
  PayLabourInput,
  JobCard,
  CreateJobCardInput,
  JobCardStatus,
} from "../modules/karigar/types";
import {
  Account,
  ShopExpense,
  DailyCashClosing,
  ClosingPreviewData,
  RecordExpenseInput,
  RecordCashClosingInput,
} from "../modules/accounts/types";
import {
  StaffMember,
  StaffPaymentRecord,
  StaffSalaryPeriodRecord,
  AddStaffInput,
  IssueAdvanceInput,
  PaySalaryInput,
  UpdateStaffInput,
  ReverseStaffPaymentInput,
} from "../modules/staff/types";
import {
  SupplierProfile,
  PurchaseInvoice,
  SupplierPaymentRecord,
  NewSupplierInput,
} from "../modules/suppliers/types";
import {
  ConsignmentMemo,
  B2BPartnerProfile,
  CreateConsignmentMemoInput,
  SettleLenDenInput,
  LocalWholesalePurchaseInput,
} from "../modules/wholesale/types";
import {
  RepairJob,
  CreateRepairInput,
  UpdateRepairStatusInput,
  CustomBookingOrder,
  CreateBookingInput,
  BookingStatus,
} from "../modules/repairs/types";
import { ShowroomMasterSettings } from "../modules/settings/types";
import { JewellerTenant, RegisterJewellerInput } from "../modules/tenants/types";
import { MetalRateRecord } from "../modules/rates/types";

export type BootstrapMode = "essential" | "full" | "module";

export type ModuleKey =
  | "invoices"
  | "stock"
  | "customers"
  | "accounts"
  | "girvi"
  | "karigar"
  | "purchases"
  | "wholesale"
  | "repairs"
  | "staff";

export interface PageInfo {
  limit: number;
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number;
}

export interface ResponseMeta {
  mode: string;
  module?: string;
  queryCount: number;
  payloadBytes: number;
}

export interface EssentialMetrics {
  invoiceCount: number;
  activeStockCount: number;
  customerCount: number;
}

export interface BootstrapPayload {
  success: boolean;
  mode?: BootstrapMode;
  module?: string;
  tenantId: string;
  branchId?: string | null;
  session?: {
    id: string | null;
    role: string;
    branchId: string | null;
    branchName: string | null;
  };
  tenants: JewellerTenant[];
  rates: MetalRateRecord | null;
  settings: ShowroomMasterSettings;
  essentialMetrics?: EssentialMetrics;
  stockItems?: StockItem[];
  invoices?: FinalizedInvoice[];
  customers?: Customer[];
  accounts?: Account[];
  expenses?: ShopExpense[];
  dailyClosings?: DailyCashClosing[];
  girviLoans?: GirviLoan[];
  karigars?: Karigar[];
  karigarTxns?: KarigarTransaction[];
  jobCards?: JobCard[];
  suppliers?: SupplierProfile[];
  purchases?: PurchaseInvoice[];
  supplierPayments?: SupplierPaymentRecord[];
  memos?: ConsignmentMemo[];
  b2bPartners?: B2BPartnerProfile[];
  repairs?: RepairJob[];
  bookings?: CustomBookingOrder[];
  staff?: StaffMember[];
  staffPayments?: StaffPaymentRecord[];
  staffSalaryPeriods?: StaffSalaryPeriodRecord[];
  pageInfo?: PageInfo;
  meta?: ResponseMeta;
}

export interface DashboardAggregatesPayload {
  success: boolean;
  businessId: string;
  branchId: string | null;
  rates: MetalRateRecord | null;
  aggregates: {
    sales: {
      invoiceCount: number;
      totalSalesVolume: number | null;
      totalPaid: number | null;
      totalBalanceDue: number | null;
      goldDispatchedGrams: number;
    };
    inventory: {
      activeStockCount: number;
      goldPieceCount: number;
      silverPieceCount: number;
      totalGoldGrossGrams: number;
      totalGoldFineGrams: number;
      totalSilverGrossGrams: number;
      totalAcquisitionCost: number | null;
      silverRetailValuation: number | null;
      totalEstimatedStockValuation: number | null;
      unrealizedGrossMargin: number | null;
      lowStockCategories: Array<{ category: string; count: number }>;
    };
    workingCapital: {
      drawerCash: number | null;
      bankCurrent: number | null;
      upiSettled: number | null;
      liquidCashBank: number | null;
      customerCount: number;
      customerReceivables: number | null;
      supplierCount: number | null;
      supplierPayables: number | null;
      karigarPureGoldGrams: number | null;
      karigarLabourDue: number | null;
      activeGirviCount: number | null;
      girviCapitalDeployed: number | null;
      activeMemoCount: number | null;
      memoGoodsValuation: number | null;
    };
    operations: {
      readyBookingsCount: number;
      pendingBookingsCount: number;
      readyRepairsCount: number;
      pendingRepairsCount: number;
    };
  };
  recentInvoices: FinalizedInvoice[];
  accounts: Account[];
  bookings: CustomBookingOrder[];
  repairs: RepairJob[];
  meta: ResponseMeta;
}

export function buildModuleCacheKey(
  businessId: string,
  branchId: string | null | undefined,
  moduleKey: string
): string {
  const safeBiz = (businessId || "").trim() || "UNKNOWN";
  const safeBranch = branchId && branchId.trim() ? branchId.trim() : "ALL";
  return `${safeBiz}:${safeBranch}:${moduleKey}`;
}

export function invalidateCacheKeys(
  cache: Map<string, any> | Record<string, any>,
  businessId: string,
  branchId: string | null | undefined,
  moduleKeys: string[]
): string[] {
  const removed: string[] = [];
  const normalizedBranch = branchId && branchId.trim() ? branchId.trim() : "ALL";
  const candidateBranches = normalizedBranch === "ALL" ? ["ALL"] : [normalizedBranch, "ALL"];

  for (const mod of moduleKeys) {
    for (const br of candidateBranches) {
      const key = buildModuleCacheKey(businessId, br, mod);
      if (cache instanceof Map) {
        if (cache.delete(key)) removed.push(key);
      } else if (key in cache) {
        delete cache[key];
        removed.push(key);
      }
    }
  }
  return removed;
}

export function mergeCursorPageItems<T extends { id: string }>(
  existing: T[],
  incoming: T[],
  replace = false
): T[] {
  const base = replace ? [] : existing;
  const seen = new Set<string>();
  const merged: T[] = [];

  for (const item of base) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  for (const item of incoming) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

export interface AsyncRequestState<T> {
  data: T | null;
  loading: boolean;
  slow: boolean;
  error: string | null;
  retryCount: number;
  lastUpdatedAt: number | null;
}

export type AsyncRequestAction<T> =
  | { type: "START"; isRetry?: boolean }
  | { type: "SLOW" }
  | { type: "SUCCESS"; data: T; timestamp?: number }
  | { type: "ERROR"; error: string }
  | { type: "RESET" };

export function createAsyncRequestState<T>(initialData: T | null = null): AsyncRequestState<T> {
  return {
    data: initialData,
    loading: false,
    slow: false,
    error: null,
    retryCount: 0,
    lastUpdatedAt: null,
  };
}

export function reduceAsyncRequestState<T>(
  state: AsyncRequestState<T>,
  action: AsyncRequestAction<T>
): AsyncRequestState<T> {
  switch (action.type) {
    case "START":
      return {
        ...state,
        loading: true,
        slow: false,
        error: null,
        retryCount: action.isRetry ? state.retryCount + 1 : state.retryCount,
      };
    case "SLOW":
      return state.loading ? { ...state, slow: true } : state;
    case "SUCCESS":
      return {
        data: action.data,
        loading: false,
        slow: false,
        error: null,
        retryCount: 0,
        lastUpdatedAt: action.timestamp ?? Date.now(),
      };
    case "ERROR":
      return {
        ...state,
        loading: false,
        slow: false,
        error: action.error,
      };
    case "RESET":
      return createAsyncRequestState<T>(null);
  }
}

export async function executeWithRetryState<T>(params: {
  fetcher: (signal?: AbortSignal) => Promise<{ ok: true; data: T } | { ok: false; error: string }>;
  onStateChange?: (action: AsyncRequestAction<T>) => void;
  slowThresholdMs?: number;
  isRetry?: boolean;
  signal?: AbortSignal;
}): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const { fetcher, onStateChange, slowThresholdMs = 2500, isRetry = false, signal } = params;
  onStateChange?.({ type: "START", isRetry });

  const slowTimer =
    slowThresholdMs > 0
      ? setTimeout(() => {
          onStateChange?.({ type: "SLOW" });
        }, slowThresholdMs)
      : null;

  try {
    const res = await fetcher(signal);
    if (res.ok) {
      onStateChange?.({ type: "SUCCESS", data: res.data });
      return res;
    }
    onStateChange?.({ type: "ERROR", error: res.error });
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network request failed";
    onStateChange?.({ type: "ERROR", error: msg });
    return { ok: false, error: msg };
  } finally {
    if (slowTimer) clearTimeout(slowTimer);
  }
}

async function apiRequest<T = any>(
  url: string,
  method: "GET" | "POST" | "PATCH" = "GET",
  body?: unknown
): Promise<T | null> {
  if (typeof window === "undefined") return null;
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.warn(`Neon API [${method} ${url}] status ${res.status}:`, errText);
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`Neon API [${method} ${url}] network error:`, err);
    return null;
  }
}

async function apiRequestStrict<T = any>(
  url: string,
  method: "GET" | "POST" | "PATCH" = "GET",
  body?: unknown
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  if (typeof window === "undefined") return { ok: false, error: "Window unavailable" };
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json?.error || `Request failed (${res.status})` };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

async function apiAuthRequest<T = any>(
  url: string,
  body?: unknown
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  return apiRequestStrict<T>(url, "POST", body);
}

async function apiGetWithOptions<T = any>(
  url: string,
  options?: { signal?: AbortSignal; timeoutMs?: number; fetchFn?: typeof fetch }
): Promise<{ ok: true; data: T } | { ok: false; error: string; isNetworkError: boolean; status: number }> {
  const fetchImpl = options?.fetchFn ?? (typeof fetch !== "undefined" ? fetch : undefined);
  if (typeof window === "undefined" && !options?.fetchFn) {
    return { ok: false, error: "Window unavailable", isNetworkError: true, status: 0 };
  }
  if (!fetchImpl) {
    return { ok: false, error: "Fetch unavailable", isNetworkError: true, status: 0 };
  }

  const timeoutMs = options?.timeoutMs ?? 15000;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timedOut = false;
  const onExternalAbort = () => controller?.abort();
  if (options?.signal && controller) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const res = await fetchImpl(url, {
      method: "GET",
      signal: controller?.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error || `Request failed (${res.status})`,
        isNetworkError: false,
        status: res.status,
      };
    }
    return { ok: true, data: json as T };
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      error: timedOut
        ? "Request timed out while loading showroom data. Please retry."
        : isAbort
        ? "Request cancelled."
        : err?.message || "Network connection unavailable",
      isNetworkError: true,
      status: 0,
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (options?.signal && controller) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export const neonApi = {
  bootstrap(
    tenantId: string,
    options?: { mode?: "essential" | "full"; branchId?: string | null; fetchFn?: typeof fetch }
  ) {
    const mode = options?.mode ?? "essential";
    const params = new URLSearchParams({
      tenantId,
      mode,
    });
    if (options?.branchId) {
      params.set("branchId", options.branchId);
    }
    if (options?.fetchFn) {
      return apiGetWithOptions<BootstrapPayload>(`/api/bootstrap?${params.toString()}`, {
        fetchFn: options.fetchFn,
      }).then((res) => (res.ok ? res.data : null));
    }
    return apiRequest<BootstrapPayload>(
      `/api/bootstrap?${params.toString()}`,
      "GET"
    );
  },

  loadModule<T = BootstrapPayload>(params: {
    tenantId: string;
    module: ModuleKey;
    branchId?: string | null;
    cursor?: string | null;
    limit?: number;
    q?: string;
    status?: string;
    metal?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
  }) {
    const qs = new URLSearchParams({
      tenantId: params.tenantId,
      mode: "module",
      module: params.module,
    });
    if (params.branchId) qs.set("branchId", params.branchId);
    if (params.cursor) qs.set("cursor", params.cursor);
    if (params.limit !== undefined) qs.set("limit", String(params.limit));
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.status?.trim()) qs.set("status", params.status.trim());
    if (params.metal?.trim()) qs.set("metal", params.metal.trim());

    return apiGetWithOptions<T>(`/api/bootstrap?${qs.toString()}`, {
      signal: params.signal,
      timeoutMs: params.timeoutMs,
      fetchFn: params.fetchFn,
    });
  },

  fetchInvoicesPage(params: {
    tenantId: string;
    branchId?: string | null;
    cursor?: string | null;
    limit?: number;
    q?: string;
    status?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    fetchFn?: typeof fetch;
  }) {
    return this.loadModule<{
      success: boolean;
      invoices: FinalizedInvoice[];
      pageInfo: PageInfo;
      meta: ResponseMeta;
    }>({
      ...params,
      module: "invoices",
    });
  },

  fetchDashboardAggregates(
    businessId: string,
    branchId?: string | null,
    options?: { signal?: AbortSignal; timeoutMs?: number; fetchFn?: typeof fetch }
  ) {
    const qs = new URLSearchParams({ businessId });
    if (branchId) qs.set("branchId", branchId);
    return apiGetWithOptions<DashboardAggregatesPayload>(`/api/dashboard?${qs.toString()}`, options);
  },

  login(emailOrPhone: string, pin: string, tenantId: string) {
    return apiRequest("/api/auth/login", "POST", { emailOrPhone, pin, tenantId });
  },

  loginWithPinApi(emailOrPhone: string, pin: string, tenantId?: string) {
    return apiAuthRequest("/api/auth/login", { method: "pin", emailOrPhone, pin, tenantId });
  },

  loginWithOtpApi(payload: {
    email?: string;
    phone?: string;
    emailOrPhone?: string;
    challengeId: string;
    otp: string;
  }) {
    return apiAuthRequest("/api/auth/login", { method: "otp", ...payload });
  },

  sendOtp(payload: {
    email?: string;
    phone?: string;
    purpose: "SIGNUP" | "LOGIN" | "RESET_PIN";
    tenantId?: string;
  }) {
    return apiAuthRequest("/api/auth/otp/send", payload);
  },

  verifyOtp(challengeId: string, otp: string, purpose: "SIGNUP" | "LOGIN" | "RESET_PIN") {
    return apiAuthRequest("/api/auth/otp/verify", { challengeId, otp, purpose });
  },

  registerAccount(payload: {
    fullName: string;
    email?: string;
    phone?: string;
    pin: string;
    role?: string;
    businessId?: string;
    businessName?: string;
    businessType?: string;
    gstRegistered?: boolean;
    gstin?: string;
    state?: string;
    city?: string;
    businessCategory?: string;
    challengeId: string;
    otp: string;
  }) {
    return apiAuthRequest("/api/auth/register", payload);
  },

  resetPinWithOtp(payload: {
    email?: string;
    phone?: string;
    challengeId: string;
    otp: string;
    newPin: string;
  }) {
    return apiAuthRequest("/api/auth/reset-pin", payload);
  },

  logoutApi() {
    return apiAuthRequest("/api/auth/logout", {});
  },

  registerTenant(input: RegisterJewellerInput & { id?: string }) {
    return apiRequest("/api/tenants", "POST", input);
  },

  updateTenant(tenant: Partial<JewellerTenant> & { id: string }) {
    return apiRequest("/api/tenants", "PATCH", tenant);
  },

  persistRates(
    businessId: string,
    rates: MetalRateRecord,
    updatedById?: string
  ) {
    return apiRequest("/api/rates", "POST", {
      businessId,
      updatedById,
      source: rates.source || "MANUAL",
      notes: rates.notes,
      rates: [
        { metal: "GOLD", purityKey: "24K", purityPercent: 1.0, sellingRate: rates.gold24k, purchaseRate: rates.goldPurchase24k },
        { metal: "GOLD", purityKey: "22K", purityPercent: 0.9167, sellingRate: rates.gold22k, purchaseRate: rates.goldPurchase22k },
        { metal: "GOLD", purityKey: "18K", purityPercent: 0.75, sellingRate: rates.gold18k, purchaseRate: rates.goldPurchase18k },
        { metal: "GOLD", purityKey: "14K", purityPercent: 0.5833, sellingRate: rates.gold14k },
        { metal: "SILVER", purityKey: "999", purityPercent: 0.999, sellingRate: rates.silver999PerKg, purchaseRate: rates.silverPurchasePerKg },
        { metal: "SILVER", purityKey: "925", purityPercent: 0.925, sellingRate: rates.silver925PerKg },
      ],
    });
  },

  addStockItem(businessId: string, item: StockItem) {
    return apiRequest("/api/stock", "POST", {
      businessId,
      barcode: item.barcode,
      sku: item.sku,
      title: item.name,
      category: item.category,
      metal: item.metal,
      purityKey: item.purity,
      grossWeight: item.grossWeight,
      stoneWeight: item.stoneWeight,
      otherDeductions: item.otherDeductions || 0,
      netWeight: item.netWeight,
      fineGoldEq: item.fineWeight || item.netWeight,
      makingType: item.defaultMakingType,
      makingValue: item.defaultMakingValue,
      acquisitionCost: item.acquisitionCost,
      trayLocation: item.trayLocation,
      huid: item.huid,
      stockMode: item.stockMode,
      pieceCount: item.pieceCount,
      isUncountedBulk: item.isUncountedBulk,
      diamondCarats: item.diamondCarats,
      diamondPieces: item.diamondPieces,
      diamondClarity: item.diamondClarity,
      localSourceJeweller: item.localSourceJeweller,
      notes: item.notes,
    });
  },

  updateStockStatus(stockItemId: string, barcode: string, status: string, trayLocation?: string, reason?: string) {
    return apiRequest("/api/stock", "PATCH", {
      stockItemId,
      barcode,
      status,
      trayLocation,
      reason,
    });
  },

  updateStockItem(item: StockItem) {
    return apiRequest("/api/stock", "PATCH", {
      action: "edit_item",
      stockItemId: item.id,
      barcode: item.barcode,
      title: item.name,
      purityKey: item.purity,
      grossWeight: item.grossWeight,
      stoneWeight: item.stoneWeight,
      otherDeductions: item.otherDeductions || 0,
      netWeight: item.netWeight,
      fineGoldEq: item.fineWeight || item.netWeight,
      makingType: item.defaultMakingType,
      makingValue: item.defaultMakingValue,
      acquisitionCost: item.acquisitionCost,
      trayLocation: item.trayLocation,
      huid: item.huid,
      stockMode: item.stockMode,
      pieceCount: item.pieceCount,
      isUncountedBulk: item.isUncountedBulk,
      diamondCarats: item.diamondCarats,
      diamondPieces: item.diamondPieces,
      diamondClarity: item.diamondClarity,
    });
  },

  async persistInvoiceDetailed(
    businessId: string,
    inv: FinalizedInvoice,
    createdById?: string,
    timeoutMs = 15000
  ): Promise<{
    ok: boolean;
    status: number;
    isNetworkError: boolean;
    data?: any;
    error?: string;
  }> {
    if (typeof window === "undefined") {
      return { ok: false, status: 0, isNetworkError: true, error: "Window unavailable" };
    }
    const makingTotal = inv.items.reduce((s, it) => s + (it.makingCharges || 0), 0);
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller?.signal,
        body: JSON.stringify({
          schemaVersion: inv.schemaVersion || "1.0",
          businessId,
          idempotencyKey: inv.idempotencyKey,
          invoiceNumber: inv.provisionalNumber ? undefined : inv.invoiceNumber,
          type: inv.gstPercentage > 0 ? "RETAIL_GST" : "CASH_MEMO",
          customerId:
            inv.customer.id && !inv.customer.id.startsWith("cust-")
              ? inv.customer.id
              : undefined,
          customerName: inv.customer.name,
          customerPhone: inv.customer.phone,
          customerCity: inv.customer.city,
          customerState: inv.customer.state,
          customerPan: inv.customer.pan || inv.customer.panNumber,
          customerGstin: inv.customer.gstin,
          subtotal: inv.itemsSubtotal,
          makingTotal,
          discountTotal: inv.discountTotal,
          taxableAmount: inv.taxableAmount,
          cgstAmount: inv.cgstAmount,
          sgstAmount: inv.sgstAmount,
          igstAmount: inv.igstAmount ?? 0,
          roundOff: inv.roundoff,
          grandTotal: inv.invoiceGrossTotal ?? inv.grandTotal,
          oldGoldDeduction: inv.oldGoldTotalCredit,
          oldGoldExchange: inv.oldGoldExchange || [],
          bookingOrderId: inv.bookingOrderId,
          bookingAdvanceApplied: inv.bookingAdvanceApplied ?? 0,
          manualRateOverride: Boolean(inv.manualRateOverride),
          manualOverrideReason: inv.manualOverrideReason,
          rateSnapshot: inv.rateSnapshot,
          netPayable: inv.grandTotal,
          totalPaid: inv.totalPaid,
          balanceDue: inv.balanceDue,
          createdById,
          items: inv.items,
          payments: inv.payments,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          isNetworkError: false,
          data: json,
          error: json?.error || `Server error (${res.status})`,
        };
      }
      return {
        ok: true,
        status: res.status,
        isNetworkError: false,
        data: json,
      };
    } catch (err: any) {
      const isTimeout = err?.name === "AbortError";
      return {
        ok: false,
        status: 0,
        isNetworkError: true,
        error: isTimeout
          ? "Request timed out while confirming invoice. Retrying safely with the same idempotency key."
          : err?.message || "Network connection unavailable",
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  async persistInvoice(businessId: string, inv: FinalizedInvoice, createdById?: string) {
    const detailed = await this.persistInvoiceDetailed(businessId, inv, createdById);
    return detailed.ok ? detailed.data ?? null : null;
  },

  processSalesReturn(businessId: string, record: SalesReturnRecord) {
    return apiRequest("/api/invoices", "PATCH", {
      businessId,
      action: "sales_return",
      creditNoteNumber: record.creditNoteNumber,
      originalInvoiceNumber: record.originalInvoiceNumber,
      returnedItems: record.returnedItems,
      totalRefundAmount: record.totalRefundAmount,
      refundMethod: record.refundMethod,
      customerPhone: record.customer?.phone,
    });
  },

  addCustomer(businessId: string, input: NewCustomerInput) {
    return apiRequest("/api/customers", "POST", { businessId, ...input });
  },

  settleCustomerBalance(
    businessId: string,
    payload: {
      customerId: string;
      customerPhone?: string;
      customerName?: string;
      paymentAmount: number;
      entryType: "collect_udhar" | "record_advance" | "add_udhar";
      method: string;
    }
  ) {
    return apiRequest("/api/customers", "PATCH", { businessId, ...payload });
  },

  createGirviLoan(businessId: string, input: NewGirviInput) {
    return apiRequest("/api/girvi", "POST", { businessId, ...input });
  },

  releaseGirviLoan(
    businessId: string,
    loanId: string,
    loanNumber?: string,
    paymentMode: "Cash" | "UPI" | "Bank" = "Cash",
    interestPaid = 0
  ) {
    return apiRequest("/api/girvi", "PATCH", {
      businessId,
      loanId,
      loanNumber,
      action: "release",
      paymentMode,
      interestPaid,
    });
  },

  girviPaymentStrict(
    businessId: string,
    payload: {
      loanId: string;
      loanNumber?: string;
      action: "release" | "partial_payment";
      principalPaid?: number;
      interestPaid?: number;
      paymentMode?: "Cash" | "UPI" | "Bank";
      notes?: string;
      idempotencyKey?: string;
    }
  ) {
    return apiRequestStrict("/api/girvi", "PATCH", {
      businessId,
      ...payload,
    });
  },

  karigarAction(
    businessId: string,
    action: "add_karigar" | "issue_metal" | "receive_ornament" | "pay_labour" | "create_job_card",
    payload:
      | { name: string; phone: string; workshopCity: string; specialty: string; notes?: string }
      | IssueMetalInput
      | ReceiveOrnamentInput
      | PayLabourInput
      | CreateJobCardInput
  ) {
    return apiRequest("/api/karigar", "POST", { businessId, action, payload });
  },

  karigarActionStrict(
    businessId: string,
    action: "add_karigar" | "issue_metal" | "receive_ornament" | "pay_labour" | "create_job_card",
    payload:
      | { name: string; phone: string; workshopCity: string; specialty: string; notes?: string }
      | IssueMetalInput
      | ReceiveOrnamentInput
      | PayLabourInput
      | CreateJobCardInput
  ) {
    return apiRequestStrict("/api/karigar", "POST", { businessId, action, payload });
  },

  updateJobCardStatus(jobCardId: string, status: JobCardStatus, huid?: string) {
    return apiRequest("/api/karigar", "PATCH", { jobCardId, status, huid });
  },

  recordExpense(businessId: string, payload: RecordExpenseInput) {
    return apiRequest("/api/accounts", "POST", {
      businessId,
      action: "record_expense",
      payload,
    });
  },

  previewClosing(businessId: string, shiftLabel = "FULL_DAY", branchId?: string | null) {
    const params = new URLSearchParams({
      businessId,
      previewClosing: "1",
      shiftLabel,
    });
    if (branchId) params.set("branchId", branchId);
    return apiRequestStrict<{ success: boolean; preview: ClosingPreviewData }>(
      `/api/accounts?${params.toString()}`,
      "GET"
    );
  },

  recordClosing(businessId: string, payload: RecordCashClosingInput) {
    return apiRequest("/api/accounts", "POST", {
      businessId,
      action: "record_closing",
      payload,
    });
  },

  recordClosingStrict(businessId: string, payload: RecordCashClosingInput) {
    return apiRequestStrict<{ success: boolean; closing: DailyCashClosing }>(
      "/api/accounts",
      "POST",
      {
        businessId,
        action: "record_closing",
        payload,
      }
    );
  },

  reverseClosingStrict(businessId: string, closingId: string, reason: string) {
    return apiRequestStrict<{ success: boolean }>(
      "/api/accounts",
      "POST",
      {
        businessId,
        action: "reverse_closing",
        payload: { closingId, reason },
      }
    );
  },

  reconcileBranch(businessId: string, branchId?: string | null) {
    const params = new URLSearchParams({
      businessId,
      reconcileBranch: "1",
    });
    if (branchId) params.set("branchId", branchId);
    return apiRequestStrict<{
      success: boolean;
      reconciliation: {
        branchScopeKey: string;
        openWindow: {
          istDate: string;
          openingCash: number;
          cashSales: number;
          cashAdvances: number;
          supplierCashPaid: number;
          karigarCashPaid: number;
          cashExpenses: number;
          expectedCash: number;
        };
        lockedClosingCount: number;
        latestLockedPhysicalCash: number | null;
        cumulativeDiscrepancy: number;
      };
    }>(`/api/accounts?${params.toString()}`, "GET");
  },

  reverseExpenseStrict(businessId: string, expenseId: string, reason: string) {
    return apiRequestStrict<{ success: boolean }>(
      "/api/accounts",
      "POST",
      {
        businessId,
        action: "reverse_expense",
        payload: { expenseId, reason },
      }
    );
  },

  branchCashTransferStrict(
    businessId: string,
    payload: {
      fromBranchId?: string | null;
      toBranchId?: string | null;
      amount: number;
      notes?: string;
      idempotencyKey?: string;
    }
  ) {
    return apiRequestStrict<{ success: boolean }>(
      "/api/accounts",
      "POST",
      {
        businessId,
        action: "branch_cash_transfer",
        payload,
      }
    );
  },

  staffAction(
    businessId: string,
    action:
      | "add_staff"
      | "issue_advance"
      | "pay_salary"
      | "part_salary"
      | "add_incentive"
      | "add_deduction"
      | "resignation_settlement"
      | "reverse_payment",
    payload:
      | AddStaffInput
      | IssueAdvanceInput
      | PaySalaryInput
      | ReverseStaffPaymentInput
  ) {
    return apiRequest("/api/staff", "POST", { businessId, action, payload });
  },

  staffActionStrict(
    businessId: string,
    action:
      | "add_staff"
      | "issue_advance"
      | "pay_salary"
      | "part_salary"
      | "add_incentive"
      | "add_deduction"
      | "resignation_settlement"
      | "reverse_payment",
    payload:
      | AddStaffInput
      | IssueAdvanceInput
      | PaySalaryInput
      | ReverseStaffPaymentInput
  ) {
    return apiRequestStrict("/api/staff", "POST", { businessId, action, payload });
  },

  updateStaffStrict(businessId: string, payload: UpdateStaffInput) {
    return apiRequestStrict("/api/staff", "PATCH", { businessId, ...payload });
  },

  addSupplier(businessId: string, payload: NewSupplierInput) {
    return apiRequest("/api/suppliers", "POST", { businessId, action: "add_supplier", payload });
  },

  recordSupplierPayment(businessId: string, payload: Omit<SupplierPaymentRecord, "id" | "date">) {
    return apiRequest("/api/suppliers", "POST", { businessId, action: "record_payment", payload });
  },

  recordSupplierPaymentStrict(businessId: string, payload: Omit<SupplierPaymentRecord, "id" | "date">) {
    return apiRequestStrict("/api/suppliers", "POST", { businessId, action: "record_payment", payload });
  },

  recordPurchase(businessId: string, invoice: Omit<PurchaseInvoice, "id" | "createdAt">) {
    return apiRequest("/api/purchases", "POST", { businessId, ...invoice });
  },

  purchaseReturnStrict(
    businessId: string,
    payload: {
      purchaseId: string;
      stockItemIds?: string[];
      returnAmount: number;
      gstReversed?: number;
      refundMode?: "PAYABLE_CREDIT" | "Cash" | "Bank Transfer";
      reason?: string;
      idempotencyKey?: string;
    }
  ) {
    return apiRequestStrict("/api/purchases", "PATCH", {
      businessId,
      action: "purchase_return",
      ...payload,
    });
  },

  wholesaleAction(
    businessId: string,
    action: "add_partner" | "issue_memo" | "local_purchase",
    payload: any | CreateConsignmentMemoInput | LocalWholesalePurchaseInput
  ) {
    return apiRequest("/api/wholesale", "POST", { businessId, action, payload });
  },

  settleWholesaleLenDen(memoId: string, payload: SettleLenDenInput) {
    return apiRequest("/api/wholesale", "PATCH", {
      action: "settle_lenden",
      memoId,
      ...payload,
    });
  },

  updateMemoStatus(action: "return" | "convert", memoId: string, itemIds: string[], invoiceNumber?: string) {
    return apiRequest("/api/wholesale", "PATCH", { action, memoId, itemIds, invoiceNumber });
  },

  createRepair(businessId: string, payload: CreateRepairInput) {
    return apiRequest("/api/repairs", "POST", { businessId, action: "create_repair", payload });
  },

  updateRepairStatus(input: UpdateRepairStatusInput) {
    return apiRequest("/api/repairs", "PATCH", {
      action: "update_repair",
      id: input.repairId,
      status: input.status,
      finalCharges: input.finalCharges,
    });
  },

  createBooking(businessId: string, payload: CreateBookingInput) {
    return apiRequest("/api/repairs", "POST", { businessId, action: "create_booking", payload });
  },

  updateBookingStatus(id: string, status: BookingStatus) {
    return apiRequest("/api/repairs", "PATCH", { action: "update_booking", id, status });
  },

  updateSettings(settings: ShowroomMasterSettings) {
    return apiRequest("/api/settings", "PATCH", settings);
  },

  saveMetalRates(
    businessId: string,
    rates: Array<{
      metal: "GOLD" | "SILVER";
      purityKey: string;
      purityPercent: number;
      sellingRate: number;
      purchaseRate?: number;
    }>,
    notes?: string
  ) {
    return apiRequest("/api/rates", "POST", { businessId, rates, source: "MANUAL", notes });
  },
};
