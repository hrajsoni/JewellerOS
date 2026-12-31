"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  LayoutDashboard,
  Calculator,
  Receipt,
  Package,
  Users,
  BarChart3,
  Settings,
  Sun,
  Moon,
  Landmark,
  Hammer,
  Briefcase,
  Lock,
  Truck,
  BookOpen,
  Wrench,
  FileSpreadsheet,
  Tag,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  ShieldAlert,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { useAuth } from "../../modules/auth/AuthContext";
import { useShowroom } from "../../context/ShowroomContext";
import { PermissionKey } from "../../modules/auth/types";
import { getRoleBadgeColor } from "../../modules/auth/permissions";
import { GlassBadge } from "./GlassBadge";
import { ThemeSelector } from "./ThemeSelector";
import { ShowroomBrandMark } from "./ShowroomBrandMark";
import { AppThemeId, getThemeOption } from "../../lib/themes";
import { BrandLogoConfig } from "../../modules/settings/types";

export interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  requiredPermission?: PermissionKey;
  requiredFeature?: string;
}

export const NAV_ITEMS: NavItem[] = [
  { name: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { name: "Counter POS", href: "/calculator", icon: Calculator },
  { name: "Invoices", href: "/invoices", icon: Receipt },
  { name: "Inventory", href: "/inventory", icon: Package },
  { name: "Metal Ledger", href: "/metal-ledger", icon: Scale, requiredPermission: "MANAGE_INVENTORY", requiredFeature: "module.inventory" },
  { name: "Catalogue", href: "/catalogue", icon: Tag },
  { name: "Customers", href: "/customers", icon: Users },
  { name: "Girvi Loans", href: "/girvi", icon: Landmark, requiredPermission: "MANAGE_GIRVI", requiredFeature: "module.girvi" },
  { name: "Karigar", href: "/karigar", icon: Hammer, requiredPermission: "MANAGE_KARIGAR", requiredFeature: "module.karigar" },
  { name: "Purchases", href: "/purchases", icon: Truck, requiredPermission: "VIEW_PURCHASE_COSTS" },
  { name: "Wholesale", href: "/wholesale", icon: FileSpreadsheet, requiredPermission: "VIEW_PURCHASE_COSTS", requiredFeature: "module.consignment" },
  { name: "Repairs", href: "/repairs", icon: Wrench },
  { name: "Accounts", href: "/accounts", icon: BookOpen, requiredPermission: "VIEW_OWNER_REPORTS" },
  { name: "Approvals", href: "/approvals", icon: ShieldAlert, requiredPermission: "VIEW_OWNER_REPORTS" },
  { name: "Staff & Payroll", href: "/staff", icon: Briefcase, requiredPermission: "MANAGE_EMPLOYEES" },
  { name: "Reports", href: "/reports", icon: BarChart3, requiredPermission: "VIEW_OWNER_REPORTS", requiredFeature: "module.advanced_reports" },
  { name: "Settings", href: "/settings", icon: Settings },
];

export interface GlassSidebarProps {
  currentTheme?: AppThemeId;
  onSelectTheme?: (theme: AppThemeId) => void;
  onToggleTheme?: () => void;
  shopName?: string;
  logoConfig?: BrandLogoConfig;
  ownerName?: string;
  activeTab?: string;
  onSelectTab?: (href: string) => void;
  onNavigate?: () => void;
  onOpenShowroomSwitcher?: () => void;
  isDrawer?: boolean;
}

export const GlassSidebar: React.FC<GlassSidebarProps> = React.memo(({
  currentTheme = "light",
  onSelectTheme,
  onToggleTheme,
  shopName = "Sandhya Jewellers",
  logoConfig,
  activeTab = "/",
  onSelectTab,
  onNavigate,
  onOpenShowroomSwitcher,
  isDrawer = false,
}) => {
  const { user, role, hasPermission, openLoginModal, logout } = useAuth();
  const { planFeatures, planStatus, prefetchModuleForRoute } = useShowroom();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return window.localStorage.getItem("jewelbill_sidebar_collapsed") === "true";
    }
    return false;
  });

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem("jewelbill_sidebar_collapsed", String(next));
      }
      return next;
    });
  };
  const roleBadgeColor = getRoleBadgeColor(role);
  const isCompact = !isDrawer && collapsed;

  return (
    <aside
      className={cn(
        "shrink-0 flex flex-col h-full lg:h-screen lg:sticky lg:top-0 border-r border-[var(--border-subtle)] bg-[var(--surface-sidebar)] p-3 select-none z-30 transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
        isCompact ? "w-[68px]" : "w-[228px]"
      )}
    >
      {/* Top Brand + Collapse Control (Skymetrics Signature Header) */}
      <div className="flex items-center justify-between gap-2 px-1.5 py-2 mb-3 shrink-0">
        {!isCompact && (
          <button
            type="button"
            onClick={onOpenShowroomSwitcher}
            className="flex items-center min-w-0 flex-1 text-left group"
            title="Switch Showroom"
          >
            <ShowroomBrandMark
              name={shopName}
              subtitle="JewelBill ERP"
              logoConfig={logoConfig}
              variant="sidebar"
              className="w-full"
            />
          </button>
        )}

        {!isDrawer && (
          <button
            type="button"
            onClick={handleToggleCollapse}
            className={cn(
              "p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] transition-colors",
              isCompact && "mx-auto"
            )}
            title={isCompact ? "Expand sidebar" : "Collapse sidebar"}
            aria-label="Toggle sidebar"
          >
            {isCompact ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        )}
      </div>

      {/* Scrollable Navigation Items */}
      <nav className="flex-1 overflow-y-auto min-h-0 flex flex-col gap-0.5 pr-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeTab === item.href ||
            (item.href === "/calculator" && (activeTab === "/pos" || activeTab === "/billing"));
          const isRestricted = item.requiredPermission
            ? !hasPermission(item.requiredPermission)
            : false;
          const isPlanLocked =
            (planStatus === "SUSPENDED" && item.href !== "/settings") ||
            (item.requiredFeature ? planFeatures[item.requiredFeature] === false : false);

          const itemClassName = cn(
            "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[12px] transition-all duration-150 text-left relative group shrink-0",
            isCompact && "justify-center px-0",
            isActive
              ? "bg-[var(--surface-secondary)] text-[var(--text-primary)] font-semibold"
              : isRestricted || isPlanLocked
              ? "text-[var(--text-tertiary)] opacity-75 hover:opacity-100 hover:bg-[var(--surface-secondary)]/60"
              : "text-[var(--text-secondary)] font-medium hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]/70"
          );
          const itemTitle = isRestricted
            ? `${item.name} · Switch staff profile to access`
            : isPlanLocked
            ? `${item.name} · Upgrade plan to unlock`
            : item.name;
          const itemContent = (
            <>
              <Icon
                size={15}
                className={cn(
                  "shrink-0 transition-colors",
                  isActive
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)]"
                )}
              />
              {!isCompact && <span className="truncate">{item.name}</span>}
              {!isCompact && isRestricted && (
                <Lock
                  size={11}
                  className="text-[var(--text-tertiary)] shrink-0 ml-auto"
                />
              )}
              {!isCompact && !isRestricted && isPlanLocked && (
                <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
                  <Lock size={9} />
                  Plan
                </span>
              )}
            </>
          );

          if (isRestricted) {
            return (
              <button
                key={item.href}
                type="button"
                onClick={() => openLoginModal()}
                className={itemClassName}
                title={itemTitle}
              >
                {itemContent}
              </button>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              onMouseEnter={() => prefetchModuleForRoute(item.href)}
              onFocus={() => prefetchModuleForRoute(item.href)}
              onClick={() => {
                onNavigate?.();
                if (!onNavigate && onSelectTab) {
                  onSelectTab(item.href);
                }
              }}
              className={itemClassName}
              title={itemTitle}
            >
              {itemContent}
            </Link>
          );
        })}
      </nav>

      {/* Bottom Controls: Theme, Staff Identity, Sign Out */}
      <div className="pt-3 mt-2 border-t border-[var(--border-subtle)] flex flex-col gap-1.5 text-xs shrink-0">
        {!isCompact ? (
          <>
            <button
              onClick={openLoginModal}
              className="p-2 rounded-lg bg-[var(--surface-secondary)]/70 hover:bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-left transition-colors flex items-center justify-between"
              title="Click to Switch Active Staff Profile"
            >
              <div className="flex items-center gap-2 overflow-hidden">
                <div className="w-6 h-6 rounded-full bg-[var(--accent-brand-soft)] text-[var(--accent-emerald)] font-bold text-[10px] flex items-center justify-center shrink-0">
                  {user.fullName.charAt(0)}
                </div>
                <div className="overflow-hidden">
                  <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                    {user.fullName}
                  </div>
                  <div className="text-[9px] text-[var(--text-tertiary)] truncate">
                    {role.replace("_", " ")}
                  </div>
                </div>
              </div>
              <GlassBadge variant={roleBadgeColor} size="sm">
                {role === "OWNER" ? "Owner" : "Staff"}
              </GlassBadge>
            </button>

            <div className="flex items-center gap-1.5">
              {onSelectTheme ? (
                <div className="flex-1 min-w-0">
                  <ThemeSelector
                    theme={currentTheme}
                    onSelectTheme={onSelectTheme}
                    variant="pill"
                    align="left"
                    openUpward
                  />
                </div>
              ) : (
                <button
                  onClick={onToggleTheme}
                  className="flex-1 flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--surface-secondary)] transition-colors"
                  title="Switch Liquid Glass Theme"
                >
                  <span>{getThemeOption(currentTheme).shortLabel}</span>
                  {getThemeOption(currentTheme).isDark ? <Sun size={13} /> : <Moon size={13} />}
                </button>
              )}

              <button
                onClick={logout}
                className="flex items-center gap-1 text-[11px] font-medium text-[var(--accent-coral)] px-2.5 py-1.5 rounded-lg border border-[var(--accent-coral-border)] bg-[var(--accent-coral-soft)] hover:brightness-95 transition-colors shrink-0"
                title="Sign Out"
              >
                <LogOut size={12} />
                <span>Sign Out</span>
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-1.5">
            {onSelectTheme ? (
              <ThemeSelector
                theme={currentTheme}
                onSelectTheme={onSelectTheme}
                variant="compact"
                align="left"
                openUpward
              />
            ) : (
              <button
                onClick={onToggleTheme}
                className="p-2 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]"
                title="Switch Liquid Glass Theme"
              >
                {getThemeOption(currentTheme).isDark ? <Sun size={14} /> : <Moon size={14} />}
              </button>
            )}
            <button
              onClick={logout}
              className="p-2 rounded-lg border border-[var(--accent-coral-border)] bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]"
              title="Sign Out"
            >
              <LogOut size={14} />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
});

GlassSidebar.displayName = "GlassSidebar";
