"use client";

import React from "react";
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
  Store,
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
} from "lucide-react";
import { cn } from "../../lib/utils";
import { useAuth } from "../../modules/auth/AuthContext";
import { PermissionKey } from "../../modules/auth/types";
import { getRoleBadgeColor } from "../../modules/auth/permissions";
import { GlassBadge } from "./GlassBadge";

export interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  requiredPermission?: PermissionKey;
}

export const NAV_ITEMS: NavItem[] = [
  { name: "Counter Calculator", href: "/calculator", icon: Calculator },
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Billing & Invoices", href: "/invoices", icon: Receipt },
  { name: "Girvi / Gold Loans", href: "/girvi", icon: Landmark, requiredPermission: "MANAGE_GIRVI" },
  { name: "Karigar Ledger", href: "/karigar", icon: Hammer, requiredPermission: "MANAGE_KARIGAR" },
  { name: "Staff & Payroll", href: "/staff", icon: Briefcase, requiredPermission: "MANAGE_EMPLOYEES" },
  { name: "Product Catalogue", href: "/catalogue", icon: Tag },
  { name: "Inventory", href: "/inventory", icon: Package },
  { name: "Purchases & Suppliers", href: "/purchases", icon: Truck, requiredPermission: "VIEW_PURCHASE_COSTS" },
  { name: "Wholesale & Memos", href: "/wholesale", icon: FileSpreadsheet, requiredPermission: "VIEW_PURCHASE_COSTS" },
  { name: "Repairs & Bookings", href: "/repairs", icon: Wrench },
  { name: "Accounts & Cashbook", href: "/accounts", icon: BookOpen, requiredPermission: "VIEW_OWNER_REPORTS" },
  { name: "Customers", href: "/customers", icon: Users },
  { name: "Reports", href: "/reports", icon: BarChart3, requiredPermission: "VIEW_OWNER_REPORTS" },
  { name: "Shop Settings", href: "/settings", icon: Settings },
];

export interface GlassSidebarProps {
  currentTheme?: "dark" | "light";
  onToggleTheme?: () => void;
  shopName?: string;
  ownerName?: string;
  activeTab?: string;
  onSelectTab?: (href: string) => void;
  onOpenShowroomSwitcher?: () => void;
}

export const GlassSidebar: React.FC<GlassSidebarProps> = ({
  currentTheme = "dark",
  onToggleTheme,
  shopName = "Sandhya Jewellers",
  ownerName = "Harshit Raj",
  activeTab = "/calculator",
  onSelectTab,
  onOpenShowroomSwitcher,
}) => {
  const { user, role, hasPermission, openLoginModal, logout } = useAuth();
  const roleBadgeColor = getRoleBadgeColor(role);

  return (
    <aside className="w-60 shrink-0 flex flex-col h-full lg:h-screen lg:sticky lg:top-0 border-r border-[var(--border-subtle)] bg-[var(--surface-primary)] p-4 select-none z-30">
      {/* Brand Header */}
      <div
        onClick={onOpenShowroomSwitcher}
        className="px-2.5 py-2.5 mb-3 border-b border-[var(--border-subtle)] rounded-xl hover:bg-[var(--surface-secondary)] cursor-pointer transition-colors group shrink-0"
        title="Click to Switch Showroom"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-gold)]" />
            <span className="font-semibold tracking-wider text-xs uppercase text-[var(--text-primary)]">
              Jewel<span className="text-[var(--accent-gold-text)]">Bill</span>
            </span>
          </div>
          <Store size={13} className="text-[var(--text-tertiary)] group-hover:text-[var(--accent-gold-text)] transition-colors" />
        </div>
        <div className="text-[11px] text-[var(--accent-gold-text)] mt-1.5 truncate pl-4 font-semibold flex items-center justify-between">
          <span className="truncate">{shopName}</span>
          <span className="text-[9px] text-[var(--text-tertiary)] group-hover:text-[var(--accent-gold-text)] font-normal shrink-0">Switch</span>
        </div>
      </div>

      {/* Scrollable Navigation Items */}
      <nav className="flex-1 overflow-y-auto min-h-0 flex flex-col gap-1 pr-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeTab === item.href ||
            (item.href === "/calculator" && (activeTab === "/pos" || activeTab === "/billing"));
          const isRestricted = item.requiredPermission
            ? !hasPermission(item.requiredPermission)
            : false;

          return (
            <button
              key={item.href}
              onClick={() => {
                if (isRestricted) {
                  openLoginModal();
                  return;
                }
                onSelectTab?.(item.href);
              }}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-100 text-left relative group shrink-0",
                isActive
                  ? "bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] font-semibold border-l-2 border-[var(--accent-gold)]"
                  : isRestricted
                  ? "text-[var(--text-tertiary)] opacity-70 hover:opacity-100 hover:bg-[var(--surface-secondary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]"
              )}
              title={
                isRestricted
                  ? `Restricted to authorized roles. Click to switch staff profile.`
                  : item.name
              }
            >
              <Icon
                size={15}
                className={cn(
                  "shrink-0",
                  isActive ? "text-[var(--accent-gold-text)]" : "text-[var(--text-tertiary)]"
                )}
              />
              <span className="truncate">{item.name}</span>
              {isRestricted && (
                <Lock
                  size={11}
                  className="text-[var(--accent-gold-text)] shrink-0 ml-auto group-hover:scale-110 transition-transform"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Info, Active Staff Card, Theme & Sign Out */}
      <div className="pt-3 mt-2 border-t border-[var(--border-subtle)] flex flex-col gap-2 text-xs shrink-0">
        {/* Active Staff Mini Card */}
        <button
          onClick={openLoginModal}
          className="p-2 rounded-lg bg-[var(--surface-secondary)]/70 hover:bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-left transition-colors flex items-center justify-between"
          title="Click to Switch Active Staff Profile"
        >
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="w-6 h-6 rounded-full bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] font-bold text-[10px] flex items-center justify-center shrink-0 border border-[var(--accent-gold-border)]">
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
          <button
            onClick={onToggleTheme}
            className="flex-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--surface-secondary)] transition-colors"
            title={currentTheme === "dark" ? "Switch to Daylight Mode" : "Switch to Graphite Dark Mode"}
          >
            <span>{currentTheme === "dark" ? "Dark" : "Light"}</span>
            {currentTheme === "dark" ? (
              <Sun size={13} className="text-[var(--accent-gold-text)]" />
            ) : (
              <Moon size={13} className="text-[var(--accent-gold-text)]" />
            )}
          </button>

          <button
            onClick={logout}
            className="flex items-center gap-1.5 text-[11px] text-[var(--accent-coral)] px-2.5 py-1.5 rounded-lg border border-[var(--accent-coral-border)] bg-[var(--accent-coral-soft)] hover:brightness-95 transition-colors"
            title="Sign Out"
          >
            <LogOut size={12} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
