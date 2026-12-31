"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "../../modules/auth/AuthContext";
import { useShowroom } from "../../context/ShowroomContext";
import { GlassSidebar } from "../glass/GlassSidebar";
import { TopRateBar } from "./TopRateBar";
import { PageTransition, ZAJNO_EASE } from "../motion/MotionPrimitives";
import { registerNewTenant } from "../../modules/tenants/store";
import { RegisterJewellerInput } from "../../modules/tenants/types";

const LoginModal = dynamic(() => import("../auth/LoginModal").then((m) => m.LoginModal), {
  ssr: false,
});
const AuthGateScreen = dynamic(
  () => import("../auth/LoginModal").then((m) => m.AuthGateScreen),
  { ssr: false }
);
const JewellerSwitcherModal = dynamic(
  () => import("../tenants/JewellerSwitcherModal").then((m) => m.JewellerSwitcherModal),
  { ssr: false }
);
const MetalRatesModal = dynamic(
  () => import("../rates/MetalRatesModal").then((m) => m.MetalRatesModal),
  { ssr: false }
);
const CommandPalette = dynamic(
  () => import("../search/CommandPalette").then((m) => m.CommandPalette),
  { ssr: false }
);
const SyncConsoleModal = dynamic(
  () => import("../offline/SyncConsoleModal").then((m) => m.SyncConsoleModal),
  { ssr: false }
);
import {
  X,
  Database,
  LayoutDashboard,
  Calculator,
  Package,
  Users,
  Menu,
  Lock,
  Sparkles,
  AlertTriangle,
} from "lucide-react";

const ROUTE_FEATURE_MAP: Record<string, { key: string; label: string }> = {
  "/girvi": { key: "module.girvi", label: "Girvi & Gold Loans" },
  "/karigar": { key: "module.karigar", label: "Karigar & Job Work" },
  "/wholesale": { key: "module.consignment", label: "Wholesale & Len-Den" },
  "/reports": { key: "module.advanced_reports", label: "Advanced Reports & Analytics" },
};

interface AppShellContentProps {
  children: React.ReactNode;
}

const CommandPaletteHost: React.FC<{
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  activeTenantId: string;
  onOpenRatesModal: () => void;
}> = ({ isOpen, onOpenChange, activeTenantId, onOpenRatesModal }) => {
  const router = useRouter();
  const { stockItems, customers } = useShowroom();

  if (!isOpen) return null;

  return (
    <CommandPalette
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      stockItems={stockItems}
      customers={customers}
      activeTenantId={activeTenantId}
      onOpenRatesModal={onOpenRatesModal}
      onAddToPOS={(item) => {
        onOpenChange(false);
        router.push(`/pos?stockId=${encodeURIComponent(item.id)}`);
      }}
      onSelectCustomer={(customer) => {
        onOpenChange(false);
        router.push(`/customers?customerId=${encodeURIComponent(customer.id)}`);
      }}
      onNavigateTab={(path: string) => {
        onOpenChange(false);
        router.push(path);
      }}
    />
  );
};

const PREFETCH_ROUTES = ["/dashboard", "/calculator", "/pos", "/inventory", "/customers", "/invoices", "/accounts", "/rates"];

const AppShellContent: React.FC<AppShellContentProps> = ({ children }) => {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, authLoading, isLoginModalOpen } = useAuth();
  const {
    activeTenant,
    allTenants,
    goldRate,
    silverRate,
    showroomSettings,
    theme,
    setThemeMode,
    toggleTheme,
    switchTenant,
    refreshData,
    dbSyncStatus,
    outboxSummary,
    refreshOutboxSummary,
    setGoldRate,
    setSilverRate,
    planFeatures,
    planStatus,
    planName,
    trialDaysRemaining,
  } = useShowroom();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isTenantModalOpen, setIsTenantModalOpen] = useState(false);
  const [isRatesModalOpen, setIsRatesModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isSyncConsoleOpen, setIsSyncConsoleOpen] = useState(false);

  // Global Ctrl+K / Cmd+K shortcut & custom event so CommandPalette loads strictly on demand
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      } else if (e.key === "Escape" && isCommandPaletteOpen) {
        setIsCommandPaletteOpen(false);
      }
    };
    const handleCustomOpen = () => setIsCommandPaletteOpen(true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("open-command-palette", handleCustomOpen);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("open-command-palette", handleCustomOpen);
    };
  }, [isCommandPaletteOpen]);

  // Pre-warm core showroom route bundles on idle once signed in
  useEffect(() => {
    if (!isAuthenticated) return;
    const warm = () => {
      PREFETCH_ROUTES.forEach((href) => {
        try {
          router.prefetch(href);
        } catch {}
      });
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(warm, { timeout: 1200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(warm, 350);
    return () => clearTimeout(timer);
  }, [isAuthenticated, router]);

  const handleRegisterTenant = (input: RegisterJewellerInput) => {
    const newTenant = registerNewTenant(input);
    switchTenant(newTenant);
    setIsTenantModalOpen(false);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-[var(--accent-gold)] border-t-transparent animate-spin" />
        <p className="text-xs tracking-wider uppercase text-[var(--accent-gold-text)] font-medium">
          Verifying Showroom Session...
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthGateScreen />;
  }

  const mobileQuickNav = [
    { label: "Home", href: "/dashboard", icon: LayoutDashboard },
    { label: "POS Bill", href: "/pos", icon: Calculator },
    { label: "Inventory", href: "/inventory", icon: Package },
    { label: "Customers", href: "/customers", icon: Users },
  ];

  const isSuspendedLock =
    planStatus === "SUSPENDED" && pathname !== "/settings" && pathname !== "/billing";
  const matchedFeature = ROUTE_FEATURE_MAP[pathname];
  const isFeatureLocked = matchedFeature
    ? planFeatures[matchedFeature.key] === false
    : false;

  return (
    <div className="min-h-screen flex bg-[var(--canvas-bg)] text-[var(--text-primary)] overflow-x-hidden">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block shrink-0">
        <GlassSidebar
          currentTheme={theme}
          onSelectTheme={setThemeMode}
          onToggleTheme={toggleTheme}
          shopName={activeTenant.businessName}
          logoConfig={showroomSettings.brandLogoConfig}
          ownerName={activeTenant.ownerName}
          activeTab={pathname}
          onNavigate={() => setIsMobileMenuOpen(false)}
          onOpenShowroomSwitcher={() => setIsTenantModalOpen(true)}
        />
      </div>

      {/* Mobile & Tablet Drawer */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: ZAJNO_EASE }}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm"
              onClick={() => setIsMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.24, ease: ZAJNO_EASE }}
              className="relative w-64 max-w-[82vw] h-full bg-[var(--surface-primary)] border-r border-[var(--border-subtle)] flex flex-col z-10 shadow-2xl"
            >
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border-subtle)] shrink-0">
                <span className="font-semibold tracking-wider text-xs uppercase text-[var(--text-primary)]">
                  Navigation
                </span>
                <button
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]"
                  aria-label="Close menu"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                <GlassSidebar
                  currentTheme={theme}
                  onSelectTheme={setThemeMode}
                  onToggleTheme={toggleTheme}
                  shopName={activeTenant.businessName}
                  logoConfig={showroomSettings.brandLogoConfig}
                  ownerName={activeTenant.ownerName}
                  activeTab={pathname}
                  onNavigate={() => setIsMobileMenuOpen(false)}
                  isDrawer
                  onOpenShowroomSwitcher={() => {
                    setIsMobileMenuOpen(false);
                    setIsTenantModalOpen(true);
                  }}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Workspace Body */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Unified Responsive Top Header & Live Rate Ticker */}
        <TopRateBar
          gold24kRate={goldRate}
          silverRate={silverRate}
          rateDisplayUnit={showroomSettings.experienceConfig?.rateDisplayUnit}
          activeTenantName={activeTenant.businessName}
          logoConfig={showroomSettings.brandLogoConfig}
          activeTenantCity={activeTenant.city}
          onOpenShowroomSwitcher={() => setIsTenantModalOpen(true)}
          onOpenRatesModal={() => setIsRatesModalOpen(true)}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          onOpenQuickInvoice={() => router.push("/pos")}
          onOpenGoldCalc={() => router.push("/pos")}
          onOpenSilverCalc={() => router.push("/pos")}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          theme={theme}
          onSelectTheme={setThemeMode}
          onToggleTheme={toggleTheme}
          outboxAttentionCount={outboxSummary.totalAttention}
          isOffline={dbSyncStatus === "offline"}
          onOpenSyncConsole={() => setIsSyncConsoleOpen(true)}
        />

        {/* Sync Status Banner */}
        {dbSyncStatus === "syncing" && (
          <div className="bg-[var(--accent-gold-soft)] border-b border-[var(--accent-gold-border)] px-4 py-1 text-[11px] text-[var(--accent-gold-text)] flex items-center justify-center gap-2">
            <Database size={12} className="animate-pulse" />
            <span>Syncing transaction with cloud ledger...</span>
          </div>
        )}
        {(dbSyncStatus === "offline" || outboxSummary.totalAttention > 0) && (
          <div className="bg-amber-500/10 border-b border-amber-500/25 px-4 py-1.5 text-[11px] text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-center gap-2">
            <AlertTriangle size={12} className="shrink-0" />
            <span>
              {dbSyncStatus === "offline"
                ? "Offline / Cloud Sync Unavailable — queued invoices will sync automatically when reconnected."
                : `${outboxSummary.totalAttention} offline outbox item(s) pending review or sync (${outboxSummary.conflict} conflict, ${outboxSummary.authExpired} auth expired, ${outboxSummary.failed} failed).`}
            </span>
            <button
              type="button"
              onClick={() => setIsSyncConsoleOpen(true)}
              className="underline font-semibold hover:opacity-80"
            >
              Open Sync Console
            </button>
          </div>
        )}

        {/* Subscription Status Strip */}
        {planStatus === "TRIALING" && pathname !== "/billing" && (
          <div className="bg-[var(--accent-gold-soft)] border-b border-[var(--accent-gold-border)] px-4 py-1.5 text-[11px] text-[var(--accent-gold-text)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles size={13} className="shrink-0" />
              <span>
                <strong>30-Day Free Trial</strong>
                {typeof trialDaysRemaining === "number"
                  ? ` · ${trialDaysRemaining} ${trialDaysRemaining === 1 ? "day" : "days"} remaining`
                  : ""}
              </span>
            </div>
            <button
              onClick={() => router.push("/billing")}
              className="px-2.5 py-0.5 rounded-md bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold text-[11px] hover:opacity-90 transition-opacity"
            >
              Upgrade Plan
            </button>
          </div>
        )}

        {(planStatus === "EXPIRED" || planStatus === "SUSPENDED") && pathname !== "/billing" && (
          <div className="bg-red-500/10 border-b border-red-500/25 px-4 py-1.5 text-[11px] text-red-600 dark:text-red-400 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <AlertTriangle size={13} className="shrink-0" />
              <span>
                {planStatus === "SUSPENDED"
                  ? "Showroom subscription is suspended by platform administration. Contact support or review billing."
                  : "Your 30-day free trial has expired. Upgrade a plan to unlock all showroom modules."}
              </span>
            </div>
            <button
              onClick={() => router.push("/billing")}
              className="px-2.5 py-0.5 rounded-md bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold text-[11px] hover:opacity-90 transition-opacity"
            >
              View Plans
            </button>
          </div>
        )}

        {/* Page Content (padded bottom for mobile nav bar on < lg) */}
        <main className="flex-1 p-3.5 sm:p-5 lg:p-7 pb-28 lg:pb-8 max-w-7xl mx-auto w-full min-w-0">
          {isSuspendedLock || isFeatureLocked ? (
            <div className="max-w-lg mx-auto mt-10 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] p-7 text-center shadow-sm space-y-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <Lock size={22} />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  {isSuspendedLock
                    ? "Showroom Access Paused"
                    : `${matchedFeature?.label || "Module"} is Locked`}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {isSuspendedLock
                    ? "This showroom account is currently suspended. Please settle any pending balance or contact JewelBill support to restore access."
                    : `Your current plan (${planName || "Free Trial"}) does not include ${matchedFeature?.label || "this module"}. Upgrade to Growth or Enterprise to unlock it immediately.`}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  onClick={() => router.push("/billing")}
                  className="px-4 py-2 rounded-lg bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Upgrade Plan
                </button>
                <button
                  onClick={() => router.push("/settings")}
                  className="px-4 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-secondary)] text-[var(--text-primary)] text-xs font-medium hover:bg-[var(--surface-tertiary)] transition-colors"
                >
                  Open Settings
                </button>
              </div>
            </div>
          ) : (
            <PageTransition routeKey={pathname}>{children}</PageTransition>
          )}
        </main>
      </div>

      {/* Mobile & Tablet Quick Bottom Navigation Bar (< lg) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--surface-primary)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] px-2 py-1.5 flex items-center justify-around shadow-lg"
        aria-label="Mobile Quick Navigation"
      >
        {mobileQuickNav.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href ||
            (item.href === "/pos" && (pathname === "/calculator" || pathname === "/billing"));
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                isActive
                  ? "text-[var(--accent-gold-text)] bg-[var(--accent-gold-soft)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Menu size={17} />
          <span>All Modules</span>
        </button>
      </nav>

      {/* Global Modals (Loaded lazily only when opened) */}
      {isLoginModalOpen && <LoginModal />}
      {isTenantModalOpen && (
        <JewellerSwitcherModal
          isOpen={isTenantModalOpen}
          onClose={() => setIsTenantModalOpen(false)}
          activeTenant={activeTenant}
          allTenants={allTenants}
          onSelectTenant={(id) => {
            const tenant = allTenants.find((t) => t.id === id);
            if (tenant) switchTenant(tenant);
            setIsTenantModalOpen(false);
          }}
          onRegisterTenant={handleRegisterTenant}
        />
      )}
      {isRatesModalOpen && (
        <MetalRatesModal
          isOpen={isRatesModalOpen}
          onClose={() => setIsRatesModalOpen(false)}
          onRatesUpdated={(rec) => {
            setGoldRate(rec.gold24k);
            setSilverRate(rec.silver999PerKg);
            void refreshData();
          }}
        />
      )}
      <CommandPaletteHost
        isOpen={isCommandPaletteOpen}
        onOpenChange={(open: boolean) => setIsCommandPaletteOpen(open)}
        activeTenantId={activeTenant.id}
        onOpenRatesModal={() => {
          setIsCommandPaletteOpen(false);
          setIsRatesModalOpen(true);
        }}
      />
      {isSyncConsoleOpen && (
        <SyncConsoleModal
          isOpen={isSyncConsoleOpen}
          onClose={() => setIsSyncConsoleOpen(false)}
          businessId={activeTenant.id}
          businessName={activeTenant.businessName}
          onSyncCompleted={() => {
            void refreshOutboxSummary();
            void refreshData();
          }}
        />
      )}
    </div>
  );
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return <AppShellContent>{children}</AppShellContent>;
};
