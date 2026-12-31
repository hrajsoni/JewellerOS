"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useReducer,
  useMemo,
} from "react";
import { usePathname } from "next/navigation";
import { StockItem } from "../modules/inventory/types";
import { FinalizedInvoice } from "../modules/invoicing/types";
import { Customer } from "../modules/customers/types";
import { GirviLoan } from "../modules/girvi/types";
import { Karigar, KarigarTransaction, JobCard } from "../modules/karigar/types";
import { Account, ShopExpense, DailyCashClosing } from "../modules/accounts/types";
import { StaffMember, StaffPaymentRecord, StaffSalaryPeriodRecord } from "../modules/staff/types";
import { SupplierProfile, PurchaseInvoice, SupplierPaymentRecord } from "../modules/suppliers/types";
import { ConsignmentMemo, B2BPartnerProfile } from "../modules/wholesale/types";
import { RepairJob, CustomBookingOrder } from "../modules/repairs/types";
import { ShowroomMasterSettings } from "../modules/settings/types";
import { JewellerTenant } from "../modules/tenants/types";
import { getActiveTenant, getAllTenants, setActiveTenantId } from "../modules/tenants/store";
import { getLatestMetalRates } from "../modules/rates/store";
import { getSavedSettings } from "../modules/settings/store";
import {
  neonApi,
  BootstrapPayload,
  DashboardAggregatesPayload,
  EssentialMetrics,
  ModuleKey,
  PageInfo,
  ResponseMeta,
  buildModuleCacheKey,
  invalidateCacheKeys,
  mergeCursorPageItems,
  createAsyncRequestState,
  reduceAsyncRequestState,
  executeWithRetryState,
  type AsyncRequestState,
} from "../lib/neonApi";
import {
  queueInvoiceMutation,
  processOutbox,
  getOutboxItems,
  resumeAuthExpiredOutbox,
} from "../lib/offline/syncManager";
import {
  submitInvoiceWithIdempotency,
  type InvoiceSubmissionOutcome,
} from "../lib/invoicing/posSubmissionLifecycle";
import { useAuth } from "../modules/auth/AuthContext";
import { AppThemeId, isValidThemeId, getNextThemeId } from "../lib/themes";

export interface OutboxSummaryState {
  pending: number;
  failed: number;
  conflict: number;
  authExpired: number;
  totalAttention: number;
}

export interface LoadModuleOptions {
  force?: boolean;
  cursor?: string | null;
  limit?: number;
  q?: string;
  status?: string;
  metal?: string;
  append?: boolean;
}

export interface ModuleLoadResult {
  ok: boolean;
  fromCache?: boolean;
  pageInfo?: PageInfo;
  meta?: ResponseMeta;
  error?: string;
}

interface ModuleCacheEntry {
  signature: string;
  loadedAt: number;
  pageInfo?: PageInfo;
  meta?: ResponseMeta;
  data?: unknown;
}

const ROUTE_MODULE_REQUIREMENTS: Array<{ prefix: string; modules: ModuleKey[] }> = [
  { prefix: "/inventory", modules: ["stock"] },
  { prefix: "/catalogue", modules: ["stock"] },
  { prefix: "/customers", modules: ["customers", "invoices"] },
  { prefix: "/pos", modules: ["stock", "customers"] },
  { prefix: "/calculator", modules: ["customers"] },
  { prefix: "/billing", modules: ["stock", "customers"] },
  { prefix: "/girvi", modules: ["girvi"] },
  { prefix: "/karigar", modules: ["karigar"] },
  { prefix: "/purchases", modules: ["purchases"] },
  { prefix: "/wholesale", modules: ["wholesale"] },
  { prefix: "/repairs", modules: ["repairs"] },
  { prefix: "/staff", modules: ["staff"] },
  { prefix: "/accounts", modules: ["accounts", "invoices"] },
  { prefix: "/reports", modules: ["invoices", "stock", "accounts", "purchases", "karigar"] },
];

export interface ShowroomContextType {
  activeTenant: JewellerTenant;
  activeBranchId: string | null;
  allTenants: JewellerTenant[];
  goldRate: number;
  silverRate: number;
  stockItems: StockItem[];
  invoices: FinalizedInvoice[];
  customers: Customer[];
  accounts: Account[];
  expenses: ShopExpense[];
  dailyClosings: DailyCashClosing[];
  girviLoans: GirviLoan[];
  karigars: Karigar[];
  karigarTxns: KarigarTransaction[];
  jobCards: JobCard[];
  suppliers: SupplierProfile[];
  purchases: PurchaseInvoice[];
  supplierPayments: SupplierPaymentRecord[];
  memos: ConsignmentMemo[];
  b2bPartners: B2BPartnerProfile[];
  repairs: RepairJob[];
  bookings: CustomBookingOrder[];
  staff: StaffMember[];
  staffPayments: StaffPaymentRecord[];
  staffSalaryPeriods: StaffSalaryPeriodRecord[];
  showroomSettings: ShowroomMasterSettings;
  essentialMetrics: EssentialMetrics | null;
  bootstrapMeta: ResponseMeta | null;
  dashboardState: AsyncRequestState<DashboardAggregatesPayload>;
  loadDashboardAggregates: (options?: { force?: boolean; isRetry?: boolean }) => Promise<DashboardAggregatesPayload | null>;
  loadModuleData: (moduleKey: ModuleKey, options?: LoadModuleOptions) => Promise<ModuleLoadResult>;
  prefetchModuleForRoute: (href: string) => void;
  invalidateModuleCache: (moduleKeys: ModuleKey | ModuleKey[] | "dashboard" | Array<ModuleKey | "dashboard">) => void;
  getModuleCacheKey: (moduleKey: string) => string;
  modulePagination: Partial<Record<ModuleKey, PageInfo>>;
  moduleLoading: Partial<Record<ModuleKey, boolean>>;
  moduleErrors: Partial<Record<ModuleKey, string | null>>;
  updateShowroomSettingsLocal: (settings: ShowroomMasterSettings) => void;
  dbSyncStatus: "connecting" | "connected" | "syncing" | "offline";
  theme: AppThemeId;
  setThemeMode: (theme: AppThemeId) => void;
  toggleTheme: () => void;
  switchTenant: (tenant: JewellerTenant) => void;
  refreshData: () => Promise<void>;
  setGoldRate: (rate: number) => void;
  setSilverRate: (rate: number) => void;
  addStockItem: (item: StockItem) => Promise<void>;
  updateStockItem: (id: string, updates: Partial<StockItem>) => Promise<void>;
  recordNewInvoice: (invoice: FinalizedInvoice, userId?: string) => Promise<InvoiceSubmissionOutcome>;
  outboxSummary: OutboxSummaryState;
  refreshOutboxSummary: () => Promise<void>;
  syncOutboxNow: (force?: boolean) => Promise<void>;
  planFeatures: Record<string, boolean>;
  planStatus: string | null;
  planName: string | null;
  trialDaysRemaining: number | null;
}

const ShowroomContext = createContext<ShowroomContextType | null>(null);

export const ShowroomProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const pathname = usePathname();
  const activeBranchId = user.branchId ?? null;

  const [activeTenant, setActiveTenant] = useState<JewellerTenant>(() => getActiveTenant());
  const [allTenants, setAllTenants] = useState<JewellerTenant[]>(() => getAllTenants());
  const [theme, setTheme] = useState<AppThemeId>(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("jewelbill_theme_v1");
      if (isValidThemeId(saved)) return saved;
    }
    return "light";
  });

  useEffect(() => {
    if (typeof document !== "undefined") {
      const root = document.documentElement;
      const isLanding = pathname === "/";
      const effectiveTheme: AppThemeId = isLanding ? "dark" : theme;
      root.setAttribute("data-theme", effectiveTheme);
      root.classList.remove("light", "dark", "emerald", "sapphire");
      root.classList.add(effectiveTheme);
      if (effectiveTheme !== "light") {
        root.classList.add("dark");
      }
      if (!isLanding) {
        window.localStorage.setItem("jewelbill_theme_v1", theme);
      }
    }
  }, [theme, pathname]);

  const [dbSyncStatus, setDbSyncStatus] = useState<"connecting" | "connected" | "syncing" | "offline">("connecting");
  const [outboxSummary, setOutboxSummary] = useState<OutboxSummaryState>({
    pending: 0,
    failed: 0,
    conflict: 0,
    authExpired: 0,
    totalAttention: 0,
  });
  const [planFeatures, setPlanFeatures] = useState<Record<string, boolean>>({});
  const [planStatus, setPlanStatus] = useState<string | null>(null);
  const [planName, setPlanName] = useState<string | null>(null);
  const [trialDaysRemaining, setTrialDaysRemaining] = useState<number | null>(null);

  const [goldRate, setGoldRate] = useState<number>(() => {
    if (typeof window !== "undefined") return getLatestMetalRates().gold24k;
    return 150000;
  });
  const [silverRate, setSilverRate] = useState<number>(() => {
    if (typeof window !== "undefined") return getLatestMetalRates().silver999PerKg;
    return 95000;
  });

  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [invoices, setInvoices] = useState<FinalizedInvoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [expenses, setExpenses] = useState<ShopExpense[]>([]);
  const [dailyClosings, setDailyClosings] = useState<DailyCashClosing[]>([]);
  const [girviLoans, setGirviLoans] = useState<GirviLoan[]>([]);
  const [karigars, setKarigars] = useState<Karigar[]>([]);
  const [karigarTxns, setKarigarTxns] = useState<KarigarTransaction[]>([]);
  const [jobCards, setJobCards] = useState<JobCard[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierProfile[]>([]);
  const [purchases, setPurchases] = useState<PurchaseInvoice[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentRecord[]>([]);
  const [memos, setMemos] = useState<ConsignmentMemo[]>([]);
  const [b2bPartners, setB2BPartners] = useState<B2BPartnerProfile[]>([]);
  const [repairs, setRepairs] = useState<RepairJob[]>([]);
  const [bookings, setBookings] = useState<CustomBookingOrder[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffPayments, setStaffPayments] = useState<StaffPaymentRecord[]>([]);
  const [staffSalaryPeriods, setStaffSalaryPeriods] = useState<StaffSalaryPeriodRecord[]>([]);
  const [showroomSettings, setShowroomSettings] = useState<ShowroomMasterSettings>(() =>
    getSavedSettings(activeTenant.id)
  );
  const [essentialMetrics, setEssentialMetrics] = useState<EssentialMetrics | null>(null);
  const [bootstrapMeta, setBootstrapMeta] = useState<ResponseMeta | null>(null);
  const [essentialReady, setEssentialReady] = useState(false);

  const [modulePagination, setModulePagination] = useState<Partial<Record<ModuleKey, PageInfo>>>({});
  const [moduleLoading, setModuleLoading] = useState<Partial<Record<ModuleKey, boolean>>>({});
  const [moduleErrors, setModuleErrors] = useState<Partial<Record<ModuleKey, string | null>>>({});

  const [dashboardState, dispatchDashboard] = useReducer(
    reduceAsyncRequestState<DashboardAggregatesPayload>,
    undefined,
    () => createAsyncRequestState<DashboardAggregatesPayload>(null)
  );

  // Scoped cache keyed by `${businessId}:${branchId || 'ALL'}:${moduleKey}`
  const moduleCacheRef = useRef<Map<string, ModuleCacheEntry>>(new Map());
  const inFlightModulesRef = useRef<Map<string, Promise<ModuleLoadResult>>>(new Map());
  const inFlightDashboardRef = useRef<Promise<DashboardAggregatesPayload | null> | null>(null);
  const stockItemsRef = useRef<StockItem[]>(stockItems);
  useEffect(() => {
    stockItemsRef.current = stockItems;
  }, [stockItems]);

  const lastScopeKeyRef = useRef<string>("");
  const pathnameRef = useRef<string | null>(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  const lastSubFetchedRef = useRef<{ businessId: string; at: number } | null>(null);

  const getModuleCacheKey = useCallback(
    (moduleKey: string) => buildModuleCacheKey(activeTenant.id, activeBranchId, moduleKey),
    [activeTenant.id, activeBranchId]
  );

  const invalidateModuleCache = useCallback(
    (moduleKeys: ModuleKey | ModuleKey[] | "dashboard" | Array<ModuleKey | "dashboard">) => {
      const list = Array.isArray(moduleKeys) ? moduleKeys : [moduleKeys];
      invalidateCacheKeys(moduleCacheRef.current, activeTenant.id, activeBranchId, list);
    },
    [activeTenant.id, activeBranchId]
  );

  // Reset module slices cleanly when tenant or branch scope changes
  useEffect(() => {
    const scopeKey = `${user.businessId || activeTenant.id}:${activeBranchId || "ALL"}`;
    if (lastScopeKeyRef.current && lastScopeKeyRef.current !== scopeKey) {
      moduleCacheRef.current.clear();
      inFlightModulesRef.current.clear();
      inFlightDashboardRef.current = null;
      dispatchDashboard({ type: "RESET" });
      setStockItems([]);
      setInvoices([]);
      setCustomers([]);
      setAccounts([]);
      setExpenses([]);
      setDailyClosings([]);
      setGirviLoans([]);
      setKarigars([]);
      setKarigarTxns([]);
      setJobCards([]);
      setSuppliers([]);
      setPurchases([]);
      setSupplierPayments([]);
      setMemos([]);
      setB2BPartners([]);
      setRepairs([]);
      setBookings([]);
      setStaff([]);
      setStaffPayments([]);
      setStaffSalaryPeriods([]);
      setModulePagination({});
      setModuleLoading({});
      setModuleErrors({});
      setEssentialReady(false);
    }
    lastScopeKeyRef.current = scopeKey;
  }, [user.businessId, activeTenant.id, activeBranchId]);

  const applyBootstrapData = useCallback(
    (data: BootstrapPayload) => {
      if (data.tenants?.length) {
        setAllTenants(data.tenants);
        const matched = data.tenants.find((t) => t.id === user.businessId);
        if (matched) {
          setActiveTenant(matched);
          setActiveTenantId(matched.id);
        }
      }
      if (data.rates) {
        setGoldRate(data.rates.gold24k);
        setSilverRate(data.rates.silver999PerKg);
      }
      if (data.settings) setShowroomSettings(data.settings);
      if (data.essentialMetrics) setEssentialMetrics(data.essentialMetrics);
      if (data.meta) setBootstrapMeta(data.meta);

      // Only update module slices when explicitly returned (full or module mode)
      if (Array.isArray(data.stockItems)) setStockItems(data.stockItems);
      if (Array.isArray(data.invoices)) setInvoices(data.invoices);
      if (Array.isArray(data.customers)) setCustomers(data.customers);
      if (Array.isArray(data.accounts)) setAccounts(data.accounts);
      if (Array.isArray(data.expenses)) setExpenses(data.expenses);
      if (Array.isArray(data.dailyClosings)) setDailyClosings(data.dailyClosings);
      if (Array.isArray(data.girviLoans)) setGirviLoans(data.girviLoans);
      if (Array.isArray(data.karigars)) setKarigars(data.karigars);
      if (Array.isArray(data.karigarTxns)) setKarigarTxns(data.karigarTxns);
      if (Array.isArray(data.jobCards)) setJobCards(data.jobCards);
      if (Array.isArray(data.suppliers)) setSuppliers(data.suppliers);
      if (Array.isArray(data.purchases)) setPurchases(data.purchases);
      if (Array.isArray(data.supplierPayments)) setSupplierPayments(data.supplierPayments);
      if (Array.isArray(data.memos)) setMemos(data.memos);
      if (Array.isArray(data.b2bPartners)) setB2BPartners(data.b2bPartners);
      if (Array.isArray(data.repairs)) setRepairs(data.repairs);
      if (Array.isArray(data.bookings)) setBookings(data.bookings);
      if (Array.isArray(data.staff)) setStaff(data.staff);
      if (Array.isArray(data.staffPayments)) setStaffPayments(data.staffPayments);
      if (Array.isArray(data.staffSalaryPeriods)) setStaffSalaryPeriods(data.staffSalaryPeriods);
    },
    [user.businessId]
  );

  const loadDashboardAggregates = useCallback(
    async (options?: { force?: boolean; isRetry?: boolean }): Promise<DashboardAggregatesPayload | null> => {
      if (!isAuthenticated || !user.businessId) return null;
      const cacheKey = buildModuleCacheKey(user.businessId, activeBranchId, "dashboard");
      const cached = moduleCacheRef.current.get(cacheKey);
      if (!options?.force && cached?.data) {
        return cached.data as DashboardAggregatesPayload;
      }
      if (!options?.force && inFlightDashboardRef.current) {
        return inFlightDashboardRef.current;
      }

      const promise = (async () => {
        const res = await executeWithRetryState<DashboardAggregatesPayload>({
          isRetry: options?.isRetry,
          slowThresholdMs: 2500,
          onStateChange: (action) => dispatchDashboard(action),
          fetcher: (signal) =>
            neonApi.fetchDashboardAggregates(user.businessId, activeBranchId, {
              signal,
              timeoutMs: 15000,
            }),
        });

        if (res.ok) {
          moduleCacheRef.current.set(cacheKey, {
            signature: cacheKey,
            loadedAt: Date.now(),
            meta: res.data.meta,
            data: res.data,
          });
          if (res.data.accounts?.length) {
            setAccounts(res.data.accounts);
          }
          if (res.data.rates) {
            setGoldRate(res.data.rates.gold24k);
            setSilverRate(res.data.rates.silver999PerKg);
          }
          return res.data;
        }
        return null;
      })().finally(() => {
        inFlightDashboardRef.current = null;
      });

      inFlightDashboardRef.current = promise;
      return promise;
    },
    [isAuthenticated, user.businessId, activeBranchId]
  );

  const loadModuleData = useCallback(
    async (moduleKey: ModuleKey, options: LoadModuleOptions = {}): Promise<ModuleLoadResult> => {
      if (!isAuthenticated || !user.businessId) {
        return { ok: false, error: "Not authenticated" };
      }

      const cacheKey = buildModuleCacheKey(user.businessId, activeBranchId, moduleKey);
      const signature = JSON.stringify({
        q: options.q?.trim() || "",
        status: options.status?.trim() || "",
        metal: options.metal?.trim() || "",
        limit: options.limit ?? 50,
      });

      const cached = moduleCacheRef.current.get(cacheKey);
      if (!options.force && !options.cursor && !options.append && cached && cached.signature === signature) {
        return {
          ok: true,
          fromCache: true,
          pageInfo: cached.pageInfo,
          meta: cached.meta,
        };
      }

      const flightKey = `${cacheKey}:${options.cursor || ""}:${signature}:${options.append ? "1" : "0"}`;
      const existingFlight = inFlightModulesRef.current.get(flightKey);
      if (existingFlight && !options.force) {
        return existingFlight;
      }

      setModuleLoading((prev) => (prev[moduleKey] ? prev : { ...prev, [moduleKey]: true }));
      setModuleErrors((prev) => (prev[moduleKey] === null ? prev : { ...prev, [moduleKey]: null }));

      const promise = (async (): Promise<ModuleLoadResult> => {
        const res = await neonApi.loadModule<BootstrapPayload>({
          tenantId: user.businessId,
          branchId: activeBranchId,
          module: moduleKey,
          cursor: options.cursor,
          limit: options.limit,
          q: options.q,
          status: options.status,
          metal: options.metal,
        });

        if (!res.ok) {
          setModuleErrors((prev) => ({ ...prev, [moduleKey]: res.error }));
          return { ok: false, error: res.error };
        }

        const payload = res.data;
        const shouldAppend = Boolean(options.append && options.cursor);

        switch (moduleKey) {
          case "invoices":
            if (Array.isArray(payload.invoices)) {
              setInvoices((prev) =>
                mergeCursorPageItems(prev, payload.invoices!, !shouldAppend)
              );
            }
            break;
          case "stock":
            if (Array.isArray(payload.stockItems)) {
              setStockItems((prev) =>
                mergeCursorPageItems(prev, payload.stockItems!, !shouldAppend)
              );
            }
            break;
          case "customers":
            if (Array.isArray(payload.customers)) {
              setCustomers((prev) =>
                mergeCursorPageItems(prev, payload.customers!, !shouldAppend)
              );
            }
            break;
          case "accounts":
            if (Array.isArray(payload.accounts)) setAccounts(payload.accounts);
            if (Array.isArray(payload.expenses)) setExpenses(payload.expenses);
            if (Array.isArray(payload.dailyClosings)) setDailyClosings(payload.dailyClosings);
            break;
          case "girvi":
            if (Array.isArray(payload.girviLoans)) {
              setGirviLoans((prev) =>
                mergeCursorPageItems(prev, payload.girviLoans!, !shouldAppend)
              );
            }
            break;
          case "karigar":
            if (Array.isArray(payload.karigars)) setKarigars(payload.karigars);
            if (Array.isArray(payload.karigarTxns)) setKarigarTxns(payload.karigarTxns);
            if (Array.isArray(payload.jobCards)) setJobCards(payload.jobCards);
            break;
          case "purchases":
            if (Array.isArray(payload.suppliers)) setSuppliers(payload.suppliers);
            if (Array.isArray(payload.purchases)) setPurchases(payload.purchases);
            if (Array.isArray(payload.supplierPayments)) setSupplierPayments(payload.supplierPayments);
            break;
          case "wholesale":
            if (Array.isArray(payload.memos)) setMemos(payload.memos);
            if (Array.isArray(payload.b2bPartners)) setB2BPartners(payload.b2bPartners);
            break;
          case "repairs":
            if (Array.isArray(payload.repairs)) setRepairs(payload.repairs);
            if (Array.isArray(payload.bookings)) setBookings(payload.bookings);
            break;
          case "staff":
            if (Array.isArray(payload.staff)) setStaff(payload.staff);
            if (Array.isArray(payload.staffPayments)) setStaffPayments(payload.staffPayments);
            if (Array.isArray(payload.staffSalaryPeriods)) setStaffSalaryPeriods(payload.staffSalaryPeriods);
            break;
        }

        if (payload.pageInfo) {
          setModulePagination((prev) => ({ ...prev, [moduleKey]: payload.pageInfo }));
        }

        moduleCacheRef.current.set(cacheKey, {
          signature,
          loadedAt: Date.now(),
          pageInfo: payload.pageInfo,
          meta: payload.meta,
        });

        return {
          ok: true,
          fromCache: false,
          pageInfo: payload.pageInfo,
          meta: payload.meta,
        };
      })().finally(() => {
        inFlightModulesRef.current.delete(flightKey);
        setModuleLoading((prev) => ({ ...prev, [moduleKey]: false }));
      });

      inFlightModulesRef.current.set(flightKey, promise);
      return promise;
    },
    [isAuthenticated, user.businessId, activeBranchId]
  );

  const refreshData = useCallback(async () => {
    if (!isAuthenticated || !user.businessId) return;
    setDbSyncStatus("connecting");

    const nowMs = Date.now();
    const shouldFetchSub =
      !lastSubFetchedRef.current ||
      lastSubFetchedRef.current.businessId !== user.businessId ||
      nowMs - lastSubFetchedRef.current.at > 60_000;

    // Non-blocking entitlement fetch (60s TTL per tenant so navigations never re-poll)
    if (shouldFetchSub) {
      lastSubFetchedRef.current = { businessId: user.businessId, at: nowMs };
      fetch(`/api/billing/subscription?businessId=${encodeURIComponent(user.businessId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((subData) => {
          const summary = subData?.summary;
          if (!summary) return;
          if (summary.features && typeof summary.features === "object") {
            setPlanFeatures(summary.features);
          }
          const sub = summary.subscription;
          if (sub) {
            setPlanStatus(sub.status ?? null);
            setPlanName(sub.planName ?? null);
            if (sub.status === "TRIALING" && sub.trialEndsAt) {
              const diffMs = new Date(sub.trialEndsAt).getTime() - Date.now();
              setTrialDaysRemaining(Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24))));
            } else {
              setTrialDaysRemaining(null);
            }
          }
        })
        .catch(() => {
          // Keep safe defaults when offline
        });
    }

    try {
      // Phase 4A: Essential lightweight bootstrap at startup (skips 100/500-row module dumps)
      const data = await neonApi.bootstrap(user.businessId, {
        mode: "essential",
        branchId: activeBranchId,
      });
      if (data && data.success) {
        applyBootstrapData(data);
        setEssentialReady(true);
        setDbSyncStatus("connected");

        // Targeted refresh: invalidate cached modules and only reload active route's data
        moduleCacheRef.current.clear();
        const activePath = pathnameRef.current;
        if (activePath === "/dashboard") {
          void loadDashboardAggregates({ force: true });
        } else {
          const matchedRoute = ROUTE_MODULE_REQUIREMENTS.find((r) =>
            activePath?.startsWith(r.prefix)
          );
          if (matchedRoute) {
            matchedRoute.modules.forEach((mod) => {
              void loadModuleData(mod, { force: true });
            });
          }
        }
      } else {
        setDbSyncStatus("offline");
      }
    } catch {
      setDbSyncStatus("offline");
    }
  }, [
    isAuthenticated,
    user.businessId,
    activeBranchId,
    applyBootstrapData,
    loadDashboardAggregates,
    loadModuleData,
  ]);

  useEffect(() => {
    if (isAuthenticated && user.businessId) {
      setActiveTenant((prev) =>
        prev.id === user.businessId
          ? prev
          : {
              ...prev,
              id: user.businessId,
              businessName: user.businessName || prev.businessName,
              ownerName: user.fullName || prev.ownerName,
            }
      );
      setActiveTenantId(user.businessId);
      void refreshData();
    }
  }, [isAuthenticated, user.businessId, user.businessName, user.fullName, refreshData]);

  // Lazy-load module data on demand when navigating to secondary module pages
  useEffect(() => {
    if (!isAuthenticated || !user.businessId || !essentialReady || !pathname) return;
    const matched = ROUTE_MODULE_REQUIREMENTS.find((r) => pathname.startsWith(r.prefix));
    if (!matched) return;
    matched.modules.forEach((mod) => {
      void loadModuleData(mod);
    });
  }, [isAuthenticated, user.businessId, essentialReady, pathname, loadModuleData]);

  const updateShowroomSettingsLocal = useCallback((updated: ShowroomMasterSettings) => {
    setShowroomSettings(updated);
    if (updated.businessName) {
      setActiveTenant((prev) => ({
        ...prev,
        businessName: updated.businessName,
        city: updated.city || prev.city,
        address: updated.address || prev.address,
        phone: updated.phone || prev.phone,
        gstin: updated.gstin || prev.gstin,
      }));
    }
  }, []);

  const switchTenant = useCallback((tenant: JewellerTenant) => {
    setActiveTenant(tenant);
    setActiveTenantId(tenant.id);
  }, []);

  const setThemeMode = useCallback((nextTheme: AppThemeId) => {
    setTheme(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => getNextThemeId(prev));
  }, []);

  const addStockItem = useCallback(
    async (item: StockItem) => {
      setStockItems((prev) => [item, ...prev]);
      setDbSyncStatus("syncing");
      const res = await neonApi.addStockItem(activeTenant.id, item);
      if (res && res.item?.id) {
        const persistedItem: StockItem = { ...item, id: res.item.id };
        setStockItems((prev) => {
          const hasTarget = prev.some((s) => s.id === item.id || s.id === res.item.id);
          if (hasTarget) {
            return prev.map((s) => (s.id === item.id ? persistedItem : s));
          }
          return [persistedItem, ...prev];
        });
      }
      invalidateModuleCache(["stock", "dashboard"]);
      setDbSyncStatus(res ? "connected" : "offline");
    },
    [activeTenant.id, invalidateModuleCache]
  );

  const updateStockItem = useCallback(
    async (id: string, updates: Partial<StockItem>) => {
      const existing = stockItemsRef.current.find((item) => item.id === id);
      const targetItem = existing ? { ...existing, ...updates } : undefined;
      setStockItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
      );
      setDbSyncStatus("syncing");
      const res = targetItem ? await neonApi.updateStockItem(targetItem) : null;
      invalidateModuleCache(["stock", "dashboard"]);
      setDbSyncStatus(res ? "connected" : "offline");
    },
    [invalidateModuleCache]
  );

  const refreshOutboxSummary = useCallback(async () => {
    if (typeof window === "undefined" || !activeTenant.id) return;
    try {
      const items = await getOutboxItems(undefined, undefined, activeTenant.id);
      const pending = items.filter((i) => i.status === "QUEUED" || i.status === "SYNCING").length;
      const failed = items.filter((i) => i.status === "FAILED").length;
      const conflict = items.filter((i) => i.status === "CONFLICT").length;
      const authExpired = items.filter((i) => i.status === "AUTH_EXPIRED").length;
      setOutboxSummary({
        pending,
        failed,
        conflict,
        authExpired,
        totalAttention: pending + failed + conflict + authExpired,
      });
    } catch {
      // Ignore IndexedDB unavailability in restricted environments
    }
  }, [activeTenant.id]);

  const syncOutboxNow = useCallback(
    async (force = false) => {
      if (!isAuthenticated || !activeTenant.id) return;
      await resumeAuthExpiredOutbox(activeTenant.id).catch(() => 0);
      const res = await processOutbox({ businessId: activeTenant.id, force });
      await refreshOutboxSummary();
      if (res.syncedCount > 0) {
        invalidateModuleCache(["invoices", "stock", "customers", "accounts", "dashboard"]);
        if (pathname === "/dashboard") {
          void loadDashboardAggregates({ force: true });
        }
      }
    },
    [
      isAuthenticated,
      activeTenant.id,
      pathname,
      invalidateModuleCache,
      loadDashboardAggregates,
      refreshOutboxSummary,
    ]
  );

  const recordNewInvoice = useCallback(
    async (invoice: FinalizedInvoice, userId?: string): Promise<InvoiceSubmissionOutcome> => {
      setDbSyncStatus("syncing");
      const makingTotal = invoice.items.reduce((s, it) => s + (it.makingCharges || 0), 0);

      const outcome = await submitInvoiceWithIdempotency({
        invoice,
        businessId: activeTenant.id,
        createdById: userId,
        persistOnline: (invPayload) =>
          neonApi.persistInvoiceDetailed(activeTenant.id, invPayload, userId),
        queueOffline: async (invPayload, idempotencyKey, provisionalNumber) => {
          const queued = await queueInvoiceMutation(
            {
              ...invPayload,
              type: invPayload.gstPercentage > 0 ? "RETAIL_GST" : "CASH_MEMO",
              provisionalNumber,
              businessId: activeTenant.id,
              userId,
              makingTotal,
              oldGoldDeduction: invPayload.oldGoldTotalCredit,
              oldGoldExchange: invPayload.oldGoldExchange || [],
              netPayable: invPayload.grandTotal,
              customerName: invPayload.customer?.name,
              customerPhone: invPayload.customer?.phone,
              customerCity: invPayload.customer?.city,
              customerState: invPayload.customer?.state,
              customerPan: invPayload.customer?.pan || invPayload.customer?.panNumber,
              customerGstin: invPayload.customer?.gstin,
              createdById: userId,
            },
            invPayload.payments,
            { customIdempotencyKey: idempotencyKey }
          );
          return { provisionalNumber: queued.invoice.provisionalNumber };
        },
      });

      if (outcome.submissionState === "CONFIRMED" && outcome.invoice) {
        setInvoices((prev) => mergeCursorPageItems([outcome.invoice!], prev, false));
        setDbSyncStatus("connected");
        invalidateModuleCache(["invoices", "stock", "customers", "accounts", "dashboard"]);
        if (pathname === "/dashboard") {
          void loadDashboardAggregates({ force: true });
        }
        void refreshOutboxSummary();
      } else if (outcome.submissionState === "PENDING_SYNC" && outcome.invoice) {
        setInvoices((prev) => mergeCursorPageItems([outcome.invoice!], prev, false));
        setDbSyncStatus("offline");
        void refreshOutboxSummary();
      } else {
        setDbSyncStatus("connected");
      }

      return outcome;
    },
    [
      activeTenant.id,
      pathname,
      invalidateModuleCache,
      loadDashboardAggregates,
      refreshOutboxSummary,
    ]
  );

  const prefetchModuleForRoute = useCallback(
    (href: string) => {
      if (!isAuthenticated || !user.businessId || !essentialReady) return;
      if (href === "/dashboard") {
        void loadDashboardAggregates();
        return;
      }
      const matched = ROUTE_MODULE_REQUIREMENTS.find((r) => href.startsWith(r.prefix));
      if (!matched) return;
      matched.modules.forEach((mod) => {
        void loadModuleData(mod);
      });
    },
    [isAuthenticated, user.businessId, essentialReady, loadDashboardAggregates, loadModuleData]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isAuthenticated || !activeTenant.id) return;
    void refreshOutboxSummary();
    void syncOutboxNow(false);
    const handleOnline = () => {
      void syncOutboxNow(false);
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [isAuthenticated, activeTenant.id, refreshOutboxSummary, syncOutboxNow]);

  const contextValue = useMemo<ShowroomContextType>(
    () => ({
      activeTenant,
      activeBranchId,
      allTenants,
      goldRate,
      silverRate,
      stockItems,
      invoices,
      customers,
      accounts,
      expenses,
      dailyClosings,
      girviLoans,
      karigars,
      karigarTxns,
      jobCards,
      suppliers,
      purchases,
      supplierPayments,
      memos,
      b2bPartners,
      repairs,
      bookings,
      staff,
      staffPayments,
      staffSalaryPeriods,
      showroomSettings,
      essentialMetrics,
      bootstrapMeta,
      dashboardState,
      loadDashboardAggregates,
      loadModuleData,
      prefetchModuleForRoute,
      invalidateModuleCache,
      getModuleCacheKey,
      modulePagination,
      moduleLoading,
      moduleErrors,
      updateShowroomSettingsLocal,
      dbSyncStatus,
      theme,
      setThemeMode,
      toggleTheme,
      switchTenant,
      refreshData,
      setGoldRate,
      setSilverRate,
      addStockItem,
      updateStockItem,
      recordNewInvoice,
      outboxSummary,
      refreshOutboxSummary,
      syncOutboxNow,
      planFeatures,
      planStatus,
      planName,
      trialDaysRemaining,
    }),
    [
      activeTenant,
      activeBranchId,
      allTenants,
      goldRate,
      silverRate,
      stockItems,
      invoices,
      customers,
      accounts,
      expenses,
      dailyClosings,
      girviLoans,
      karigars,
      karigarTxns,
      jobCards,
      suppliers,
      purchases,
      supplierPayments,
      memos,
      b2bPartners,
      repairs,
      bookings,
      staff,
      staffPayments,
      staffSalaryPeriods,
      showroomSettings,
      essentialMetrics,
      bootstrapMeta,
      dashboardState,
      loadDashboardAggregates,
      loadModuleData,
      prefetchModuleForRoute,
      invalidateModuleCache,
      getModuleCacheKey,
      modulePagination,
      moduleLoading,
      moduleErrors,
      updateShowroomSettingsLocal,
      dbSyncStatus,
      theme,
      setThemeMode,
      toggleTheme,
      switchTenant,
      refreshData,
      addStockItem,
      updateStockItem,
      recordNewInvoice,
      outboxSummary,
      refreshOutboxSummary,
      syncOutboxNow,
      planFeatures,
      planStatus,
      planName,
      trialDaysRemaining,
    ]
  );

  return <ShowroomContext.Provider value={contextValue}>{children}</ShowroomContext.Provider>;
};

export const useShowroomOptional = () => useContext(ShowroomContext);

export const useShowroom = () => {
  const ctx = useContext(ShowroomContext);
  if (!ctx) {
    throw new Error("useShowroom must be used within a ShowroomProvider");
  }
  return ctx;
};
