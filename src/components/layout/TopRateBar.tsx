import React from "react";
import { ArrowUpRight, TrendingUp, Search, Menu, Sun, Moon, CloudOff, RefreshCw } from "lucide-react";
import { GlassButton } from "../glass/GlassButton";
import { ThemeSelector } from "../glass/ThemeSelector";
import { ShowroomBrandMark } from "../glass/ShowroomBrandMark";
import { FastRoleSwitcher } from "../auth/FastRoleSwitcher";
import { AppThemeId, getThemeOption } from "../../lib/themes";
import { BrandLogoConfig } from "../../modules/settings/types";

export interface TopRateBarProps {
  gold24kRate: number;
  silverRate: number;
  rateDisplayUnit?: "per_10g" | "per_1g";
  onOpenQuickInvoice?: () => void;
  onOpenGoldCalc?: () => void;
  onOpenSilverCalc?: () => void;
  onOpenRatesModal?: () => void;
  onOpenCommandPalette?: () => void;
  activeTenantName?: string;
  logoConfig?: BrandLogoConfig;
  activeTenantCity?: string;
  onOpenShowroomSwitcher?: () => void;
  onOpenMobileMenu?: () => void;
  theme?: AppThemeId;
  onSelectTheme?: (theme: AppThemeId) => void;
  onToggleTheme?: () => void;
  outboxAttentionCount?: number;
  isOffline?: boolean;
  onOpenSyncConsole?: () => void;
}

export const TopRateBar: React.FC<TopRateBarProps> = ({
  gold24kRate = 150000,
  silverRate = 95000,
  rateDisplayUnit = "per_10g",
  onOpenQuickInvoice,
  onOpenGoldCalc,
  onOpenSilverCalc,
  onOpenRatesModal,
  onOpenCommandPalette,
  activeTenantName,
  logoConfig,
  activeTenantCity,
  onOpenShowroomSwitcher,
  onOpenMobileMenu,
  theme = "light",
  onSelectTheme,
  onToggleTheme,
  outboxAttentionCount = 0,
  isOffline = false,
  onOpenSyncConsole,
}) => {
  const gold22kRate = Math.round((gold24kRate / 24) * 22);
  const perGramMode = rateDisplayUnit === "per_1g";
  const display24k = perGramMode ? Math.round(gold24kRate / 10) : gold24kRate;
  const display22k = perGramMode ? Math.round(gold22kRate / 10) : gold22kRate;
  const rateSuffix = perGramMode ? "/g" : "";

  const openSearch = () => {
    if (onOpenCommandPalette) {
      onOpenCommandPalette();
    } else {
      window.dispatchEvent(new CustomEvent("open-command-palette"));
    }
  };

  return (
    <header className="sticky top-0 z-30 w-full border-b border-[var(--border-subtle)] bg-[var(--surface-primary)]/95 backdrop-blur-md">
      {/* Row 1: Primary Navigation, Showroom & Actions */}
      <div className="px-3 sm:px-4 lg:px-8 py-2.5 flex items-center justify-between gap-2 max-w-7xl mx-auto">
        {/* Left: Mobile Menu Trigger + Showroom Identity Switcher */}
        <div className="flex items-center gap-2 min-w-0">
          {onOpenMobileMenu && (
            <button
              onClick={onOpenMobileMenu}
              className="lg:hidden p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-secondary)] text-[var(--text-primary)] hover:bg-[var(--surface-tertiary)] transition-colors shrink-0"
              aria-label="Open menu"
            >
              <Menu size={17} />
            </button>
          )}

          <button
            onClick={onOpenShowroomSwitcher}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--accent-gold-soft)]/85 hover:brightness-95 border border-[var(--accent-gold-border)] transition-all text-left min-w-0 max-w-[215px] sm:max-w-[300px] shadow-xs"
            title="Switch Showroom or Register New Store"
          >
            <ShowroomBrandMark
              name={activeTenantName || "Sandhya Jewellers"}
              cityBadge={activeTenantCity || "Showroom"}
              logoConfig={logoConfig}
              variant="header"
              showChevron
            />
          </button>
        </div>

        {/* Center (Desktop XL+): Compact Metal Rates Ticker */}
        <div className="hidden xl:flex items-center gap-5 text-xs">
          <button
            onClick={onOpenRatesModal || onOpenGoldCalc}
            className="flex items-center gap-1.5 hover:opacity-80 transition-opacity"
            title="Click to View or Update Market Rates"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-gold)]" />
            <span className="text-[var(--text-tertiary)]">24K:</span>
            <span className="font-mono font-semibold text-[var(--text-primary)] num-tabular">
              ₹{display24k.toLocaleString("en-IN")}{rateSuffix}
            </span>
          </button>

          <button
            onClick={onOpenRatesModal || onOpenGoldCalc}
            className="flex items-center gap-1.5 hover:opacity-80 transition-opacity"
            title="Click to View or Update Market Rates"
          >
            <span className="text-[var(--text-tertiary)]">22K:</span>
            <span className="font-mono font-semibold text-[var(--text-primary)] num-tabular">
              ₹{display22k.toLocaleString("en-IN")}{rateSuffix}
            </span>
          </button>

          <button
            onClick={onOpenRatesModal || onOpenSilverCalc}
            className="flex items-center gap-1.5 hover:opacity-80 transition-opacity"
            title="Click to View or Update Market Rates"
          >
            <span className="text-[var(--text-tertiary)]">Silver:</span>
            <span className="font-mono font-semibold text-[var(--text-primary)] num-tabular">
              ₹{silverRate.toLocaleString("en-IN")}
            </span>
          </button>

          <button
            onClick={onOpenRatesModal}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] text-[11px] font-medium hover:brightness-95 transition-all"
          >
            <TrendingUp size={12} />
            <span>Rates</span>
          </button>
        </div>

        {/* Right Actions: Search, Theme Quick Toggle (Mobile/Tablet), Role Switcher & New Invoice */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={openSearch}
            className="inline-flex items-center gap-2 p-2 sm:px-2.5 sm:py-1.5 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-tertiary)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] transition-colors"
            title="Search (Ctrl+K)"
            aria-label="Search"
          >
            <Search size={14} className="text-[var(--accent-gold-text)]" />
            <span className="hidden md:inline text-[11px]">Search...</span>
            <kbd className="hidden lg:inline text-[10px] font-mono px-1.5 rounded bg-[var(--surface-primary)] text-[var(--text-tertiary)] border border-[var(--border-subtle)]">
              Ctrl K
            </kbd>
          </button>

          {onSelectTheme ? (
            <div className="shrink-0">
              <div className="hidden sm:block">
                <ThemeSelector
                  theme={theme}
                  onSelectTheme={onSelectTheme}
                  variant="pill"
                  align="right"
                />
              </div>
              <div className="sm:hidden">
                <ThemeSelector
                  theme={theme}
                  onSelectTheme={onSelectTheme}
                  variant="compact"
                  align="right"
                />
              </div>
            </div>
          ) : (
            onToggleTheme && (
              <button
                onClick={onToggleTheme}
                className="p-2 rounded-lg bg-[var(--surface-secondary)] hover:bg-[var(--surface-tertiary)] border border-[var(--border-subtle)] text-[var(--accent-gold-text)] transition-colors"
                aria-label="Switch Theme"
                title="Switch Theme"
              >
                {getThemeOption(theme).isDark ? <Sun size={15} /> : <Moon size={15} />}
              </button>
            )
          )}

          {onOpenSyncConsole && (
            <button
              type="button"
              onClick={onOpenSyncConsole}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                outboxAttentionCount > 0 || isOffline
                  ? "bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-300"
                  : "bg-[var(--surface-secondary)] hover:bg-[var(--surface-tertiary)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
              }`}
              title="Open Offline Sync & Conflict Console"
            >
              {isOffline ? <CloudOff size={13} /> : <RefreshCw size={13} />}
              <span className="hidden md:inline text-[11px]">Sync</span>
              {outboxAttentionCount > 0 && (
                <span className="min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-black text-[10px] font-bold flex items-center justify-center">
                  {outboxAttentionCount}
                </span>
              )}
            </button>
          )}

          <div className="hidden sm:block">
            <FastRoleSwitcher />
          </div>

          <GlassButton
            variant="primary"
            size="sm"
            onClick={onOpenQuickInvoice}
            icon={<ArrowUpRight size={14} />}
          >
            <span className="hidden sm:inline">New Invoice</span>
            <span className="sm:hidden">Bill</span>
          </GlassButton>
        </div>
      </div>

      {/* Row 2 (Phone, Tablet & Compact Laptop < xl): Horizontally scrollable Gold/Silver Rate Ticker */}
      <div className="xl:hidden border-t border-[var(--border-subtle)] bg-[var(--surface-secondary)]/60 px-3 sm:px-4 lg:px-8 py-1.5 overflow-x-auto">
        <div className="flex items-center justify-between gap-4 text-[11px] whitespace-nowrap max-w-7xl mx-auto">
          <div className="flex items-center gap-4">
            <button
              onClick={onOpenRatesModal || onOpenGoldCalc}
              className="flex items-center gap-1.5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-gold)]" />
              <span className="text-[var(--text-tertiary)]">24K:</span>
              <span className="font-mono font-semibold text-[var(--text-primary)] num-tabular">
                ₹{gold24kRate.toLocaleString("en-IN")}/10g
              </span>
            </button>
            <button
              onClick={onOpenRatesModal || onOpenGoldCalc}
              className="flex items-center gap-1.5"
            >
              <span className="text-[var(--text-tertiary)]">22K:</span>
              <span className="font-mono font-semibold text-[var(--text-primary)] num-tabular">
                ₹{gold22kRate.toLocaleString("en-IN")}/10g
              </span>
            </button>
            <button
              onClick={onOpenRatesModal || onOpenSilverCalc}
              className="flex items-center gap-1.5"
            >
              <span className="text-[var(--text-tertiary)]">Silver:</span>
              <span className="font-mono font-semibold text-[var(--text-primary)] num-tabular">
                ₹{silverRate.toLocaleString("en-IN")}/kg
              </span>
            </button>
          </div>
          <button
            onClick={onOpenRatesModal}
            className="inline-flex items-center gap-1 text-[var(--accent-gold-text)] font-medium shrink-0"
          >
            <TrendingUp size={11} />
            <span>Update Rates</span>
          </button>
        </div>
      </div>
    </header>
  );
};
