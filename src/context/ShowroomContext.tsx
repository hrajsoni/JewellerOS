"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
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
import { neonApi, BootstrapPayload } from "../lib/neonApi";
import { queueInvoiceMutation, processOutbox } from "../lib/offline/syncManager";
import { useAuth } from "../modules/auth/AuthContext";
import { AppThemeId, isValidThemeId, getNextThemeId } from "../lib/themes";

export interface ShowroomContextType {
  activeTenant: JewellerTenant;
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
  recordNewInvoice: (invoice: FinalizedInvoice, userId?: string) => Promise<void>;
  planFeatures: Record<string, boolean>;
  planStatus: string | null;
  planName: string | null;
  trialDaysRemaining: number | null;
}

const ShowroomContext = createContext<ShowroomContextType | null>(null);

export const ShowroomProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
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
      root.setAttribute("data-theme", theme);
      root.classList.remove("light", "dark", "emerald", "sapphire");
      root.classList.add(theme);
      if (theme !== "light") {
        root.classList.add("dark");
      }
      window.localStorage.setItem("jewelbill_theme_v1", theme);
    }
  }, [theme]);
  const [dbSyncStatus, setDbSyncStatus] = useState<"connecting" | "connected" | "syncing" | "offline">("connecting");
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

  const applyBootstrapData = useCallback((data: BootstrapPayload) => {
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
    if (data.stockItems) setStockItems(data.stockItems);
    if (data.invoices) setInvoices(data.invoices);
    if (data.customers) setCustomers(data.customers);
    if (data.accounts) setAccounts(data.accounts);
    if (data.expenses) setExpenses(data.expenses);
    if (data.dailyClosings) setDailyClosings(data.dailyClosings);
    if (data.girviLoans) setGirviLoans(data.girviLoans);
    if (data.karigars) setKarigars(data.karigars);
    if (data.karigarTxns) setKarigarTxns(data.karigarTxns);
    if (data.jobCards) setJobCards(data.jobCards);
    if (data.suppliers) setSuppliers(data.suppliers);
    if (data.purchases) setPurchases(data.purchases);
    if (data.supplierPayments) setSupplierPayments(data.supplierPayments);
    if (data.memos) setMemos(data.memos);
    if (data.b2bPartners) setB2BPartners(data.b2bPartners);
    if (data.repairs) setRepairs(data.repairs);
    if (data.bookings) setBookings(data.bookings);
    if (data.staff) setStaff(data.staff);
    if (data.staffPayments) setStaffPayments(data.staffPayments);
    if (data.staffSalaryPeriods) setStaffSalaryPeriods(data.staffSalaryPeriods);
    if (data.settings) setShowroomSettings(data.settings);
  }, [user.businessId]);

  const refreshData = useCallback(async () => {
    if (!isAuthenticated || !user.businessId) return;
    setDbSyncStatus("connecting");

    // Non-blocking entitlement fetch so UI knows plan status & module locks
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

    try {
      const data = await neonApi.bootstrap(user.businessId);
      if (data && data.success) {
        applyBootstrapData(data);
        setDbSyncStatus("connected");
      } else {
        setDbSyncStatus("offline");
      }
    } catch {
      setDbSyncStatus("offline");
    }
  }, [isAuthenticated, user.businessId, applyBootstrapData]);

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

  const addStockItem = useCallback(async (item: StockItem) => {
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
    setDbSyncStatus(res ? "connected" : "offline");
  }, [activeTenant.id]);

  const updateStockItem = useCallback(async (id: string, updates: Partial<StockItem>) => {
    const existing = stockItems.find((item) => item.id === id);
    const targetItem = existing ? { ...existing, ...updates } : undefined;
    setStockItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...updates } : item))
    );
    setDbSyncStatus("syncing");
    const res = targetItem ? await neonApi.updateStockItem(targetItem) : null;
    setDbSyncStatus(res ? "connected" : "offline");
  }, [stockItems]);

  const recordNewInvoice = useCallback(async (invoice: FinalizedInvoice, userId?: string) => {
    setInvoices((prev) => [invoice, ...prev]);
    setDbSyncStatus("syncing");
    const res = await neonApi.persistInvoice(activeTenant.id, invoice, userId);
    if (!res) {
      await queueInvoiceMutation(
        {
          ...invoice,
          businessId: activeTenant.id,
          customerName: invoice.customer?.name,
          customerPhone: invoice.customer?.phone,
          customerCity: invoice.customer?.city,
          customerGstin: invoice.customer?.gstin,
          createdById: userId,
        },
        invoice.payments
      ).catch(() => {});
      setDbSyncStatus("offline");
      return;
    }
    setDbSyncStatus("connected");
    // Background refresh to update inventory and customer balances
    void refreshData();
  }, [activeTenant.id, refreshData]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => {
      void processOutbox().then((res) => {
        if (res.syncedCount > 0) void refreshData();
      });
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [refreshData]);

  return (
    <ShowroomContext.Provider
      value={{
        activeTenant,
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
        planFeatures,
        planStatus,
        planName,
        trialDaysRemaining,
      }}
    >
      {children}
    </ShowroomContext.Provider>
  );
};

export const useShowroomOptional = () => useContext(ShowroomContext);

export const useShowroom = () => {
  const ctx = useContext(ShowroomContext);
  if (!ctx) {
    throw new Error("useShowroom must be used within a ShowroomProvider");
  }
  return ctx;
};
