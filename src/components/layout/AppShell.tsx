"use client";

import React, { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { AuthProvider, useAuth } from "../../modules/auth/AuthContext";
import { ShowroomProvider, useShowroom } from "../../context/ShowroomContext";
import { GlassSidebar } from "../glass/GlassSidebar";
import { TopRateBar } from "./TopRateBar";
import { JewellerSwitcherModal } from "../tenants/JewellerSwitcherModal";
import { MetalRatesModal } from "../rates/MetalRatesModal";
import { LoginModal, AuthGateScreen } from "../auth/LoginModal";
import { CommandPalette } from "../search/CommandPalette";
import { PageTransition } from "../motion/MotionPrimitives";
import { registerNewTenant } from "../../modules/tenants/store";
import { RegisterJewellerInput } from "../../modules/tenants/types";
import {
  X,
  Database,
  LayoutDashboard,
  Calculator,
  Package,
  Users,
  Menu,
} from "lucide-react";

interface AppShellContentProps {
  children: React.ReactNode;
}

const AppShellContent: React.FC<AppShellContentProps> = ({ children }) => {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, authLoading } = useAuth();
  const {
    activeTenant,
    allTenants,
    goldRate,
    silverRate,
    theme,
    toggleTheme,
    switchTenant,
    refreshData,
    dbSyncStatus,
    setGoldRate,
    setSilverRate,
  } = useShowroom();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isTenantModalOpen, setIsTenantModalOpen] = useState(false);
  const [isRatesModalOpen, setIsRatesModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  const handleSelectTab = (href: string) => {
    setIsMobileMenuOpen(false);
    router.push(href);
  };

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
    { label: "Home", href: "/", icon: LayoutDashboard },
    { label: "POS Bill", href: "/pos", icon: Calculator },
    { label: "Inventory", href: "/inventory", icon: Package },
    { label: "Customers", href: "/customers", icon: Users },
  ];

  return (
    <div className="min-h-screen flex bg-[var(--canvas-bg)] text-[var(--text-primary)] overflow-x-hidden">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block shrink-0">
        <GlassSidebar
          currentTheme={theme}
          onToggleTheme={toggleTheme}
          shopName={activeTenant.businessName}
          ownerName={activeTenant.ownerName}
          activeTab={pathname}
          onSelectTab={handleSelectTab}
          onOpenShowroomSwitcher={() => setIsTenantModalOpen(true)}
        />
      </div>

      {/* Mobile & Tablet Drawer */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[82vw] h-full bg-[var(--surface-primary)] border-r border-[var(--border-subtle)] flex flex-col z-10 shadow-2xl">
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
                onToggleTheme={toggleTheme}
                shopName={activeTenant.businessName}
                ownerName={activeTenant.ownerName}
                activeTab={pathname}
                onSelectTab={handleSelectTab}
                isDrawer
                onOpenShowroomSwitcher={() => {
                  setIsMobileMenuOpen(false);
                  setIsTenantModalOpen(true);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Workspace Body */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Unified Responsive Top Header & Live Rate Ticker */}
        <TopRateBar
          gold24kRate={goldRate}
          silverRate={silverRate}
          activeTenantName={activeTenant.businessName}
          activeTenantCity={activeTenant.city}
          onOpenShowroomSwitcher={() => setIsTenantModalOpen(true)}
          onOpenRatesModal={() => setIsRatesModalOpen(true)}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          onOpenQuickInvoice={() => router.push("/pos")}
          onOpenGoldCalc={() => router.push("/pos")}
          onOpenSilverCalc={() => router.push("/pos")}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        {/* Sync Status Banner */}
        {dbSyncStatus === "syncing" && (
          <div className="bg-[var(--accent-gold-soft)] border-b border-[var(--accent-gold-border)] px-4 py-1 text-[11px] text-[var(--accent-gold-text)] flex items-center justify-center gap-2">
            <Database size={12} className="animate-pulse" />
            <span>Syncing transaction with cloud ledger...</span>
          </div>
        )}

        {/* Page Content (padded bottom for mobile nav bar on < lg) */}
        <main className="flex-1 p-3.5 sm:p-5 lg:p-7 pb-24 lg:pb-8 max-w-7xl mx-auto w-full min-w-0">
          <PageTransition routeKey={pathname}>{children}</PageTransition>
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
            <button
              key={item.href}
              onClick={() => handleSelectTab(item.href)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                isActive
                  ? "text-[var(--accent-gold-text)] bg-[var(--accent-gold-soft)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </button>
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

      {/* Global Modals */}
      <LoginModal />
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
      <MetalRatesModal
        isOpen={isRatesModalOpen}
        onClose={() => setIsRatesModalOpen(false)}
        onRatesUpdated={(rec) => {
          setGoldRate(rec.gold24k);
          setSilverRate(rec.silver999PerKg);
          void refreshData();
        }}
      />
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onOpenChange={(open: boolean) => setIsCommandPaletteOpen(open)}
        onNavigateTab={(path: string) => {
          setIsCommandPaletteOpen(false);
          router.push(path);
        }}
      />
    </div>
  );
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <AuthProvider>
      <ShowroomProvider>
        <AppShellContent>{children}</AppShellContent>
      </ShowroomProvider>
    </AuthProvider>
  );
};
