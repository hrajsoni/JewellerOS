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
import { registerNewTenant } from "../../modules/tenants/store";
import { RegisterJewellerInput } from "../../modules/tenants/types";
import { Menu, X, Database } from "lucide-react";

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
      <div className="min-h-screen bg-[#08090C] text-[#F3F4F6] flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-[#C5A059] border-t-transparent animate-spin" />
        <p className="text-xs tracking-wider uppercase text-[#DFC488]">
          Verifying Showroom Session...
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthGateScreen />;
  }

  return (
    <div className={`min-h-screen flex ${theme === "dark" ? "dark bg-[#08090C] text-[#F3F4F6]" : "light bg-[#F9FAFB] text-[#111827]"}`}>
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

      {/* Mobile Drawer */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full bg-[var(--surface-primary)] border-r border-white/[0.08] flex flex-col z-10">
            <div className="flex justify-end p-2">
              <button
                onClick={() => setIsMobileMenuOpen(false)}
                className="p-2 text-[var(--text-tertiary)] hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <GlassSidebar
              currentTheme={theme}
              onToggleTheme={toggleTheme}
              shopName={activeTenant.businessName}
              ownerName={activeTenant.ownerName}
              activeTab={pathname}
              onSelectTab={handleSelectTab}
              onOpenShowroomSwitcher={() => {
                setIsMobileMenuOpen(false);
                setIsTenantModalOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Main Workspace Body */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header Bar */}
        <div className="lg:hidden flex items-center justify-between p-3 border-b border-white/[0.06] bg-[var(--surface-primary)]">
          <button
            onClick={() => setIsMobileMenuOpen(true)}
            className="p-1.5 rounded-lg bg-white/[0.04] text-[var(--text-primary)]"
          >
            <Menu size={18} />
          </button>
          <span className="font-semibold text-xs tracking-wider uppercase text-[var(--text-primary)]">
            Jewellery<span className="text-[#C5A059]">OS</span>
          </span>
          <span className="text-[10px] text-[#DFC488] font-mono">
            ₹{Math.round(goldRate / 10).toLocaleString("en-IN")}/g
          </span>
        </div>

        {/* Global Live Rate Bar */}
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
        />

        {/* Sync Status Banner */}
        {dbSyncStatus === "syncing" && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-1 text-[11px] text-amber-300 flex items-center justify-center gap-2">
            <Database size={12} className="animate-pulse" />
            <span>Syncing transaction with PostgreSQL cloud ledger...</span>
          </div>
        )}

        {/* Page Content */}
        <main className="flex-1 p-4 lg:p-8 max-w-7xl mx-auto w-full">
          {children}
        </main>
      </div>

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
