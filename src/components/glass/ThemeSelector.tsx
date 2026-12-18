"use client";

import React, { useState, useRef, useEffect } from "react";
import { Palette, Check, ChevronDown } from "lucide-react";
import { APP_THEMES, AppThemeId, getThemeOption } from "../../lib/themes";
import { cn } from "../../lib/utils";

export interface ThemeSelectorProps {
  theme: AppThemeId;
  onSelectTheme: (theme: AppThemeId) => void;
  variant?: "pill" | "compact" | "grid";
  align?: "left" | "right";
  openUpward?: boolean;
}

export const ThemeSelector: React.FC<ThemeSelectorProps> = ({
  theme,
  onSelectTheme,
  variant = "pill",
  align = "right",
  openUpward = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const active = getThemeOption(theme);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  if (variant === "grid") {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {APP_THEMES.map((opt) => {
          const isSelected = opt.id === theme;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelectTheme(opt.id)}
              aria-pressed={isSelected}
              className={cn(
                "text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2.5",
                isSelected
                  ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] shadow-sm ring-1 ring-[var(--accent-gold)]/30"
                  : "bg-[var(--surface-secondary)]/60 border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {opt.swatches.map((hex, i) => (
                    <span
                      key={i}
                      className="w-4 h-4 rounded-full border border-black/20 dark:border-white/25 shadow-xs"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                {isSelected ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--accent-brand-soft)] text-[var(--accent-brand)] border border-[var(--accent-brand-border)]">
                    <Check size={10} /> Active
                  </span>
                ) : (
                  <span className="text-[10px] font-medium text-[var(--text-tertiary)]">
                    {opt.optionCode}
                  </span>
                )}
              </div>
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {opt.label}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                  {opt.description}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-tertiary)] text-[var(--text-primary)] transition-colors",
          variant === "compact" ? "p-2" : "w-full px-2.5 py-1.5 text-[11px] font-medium"
        )}
        title={`Theme: ${active.label} (Click to switch)`}
        aria-label={`Change theme (currently ${active.label})`}
        aria-expanded={open}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-3 h-3 rounded-full border border-black/20 dark:border-white/30 shrink-0"
            style={{ backgroundColor: active.swatches[0] }}
          />
          {variant !== "compact" && (
            <span className="truncate">{active.shortLabel}</span>
          )}
        </span>
        {variant !== "compact" && (
          <ChevronDown size={12} className="text-[var(--text-tertiary)] shrink-0" />
        )}
      </button>

      {open && (
        <div
          className={cn(
            "absolute z-50 w-60 rounded-xl glass-elevated p-1.5 space-y-1",
            align === "left" ? "left-0" : "right-0",
            openUpward ? "bottom-full mb-2" : "top-full mt-2"
          )}
          role="menu"
          aria-label="Choose Showroom Theme"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1.5">
            <Palette size={11} className="text-[var(--accent-gold)]" />
            <span>Liquid Glass Theme</span>
          </div>
          {APP_THEMES.map((opt) => {
            const isSelected = opt.id === theme;
            return (
              <button
                key={opt.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => {
                  onSelectTheme(opt.id);
                  setOpen(false);
                }}
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors",
                  isSelected
                    ? "bg-[var(--accent-gold-soft)] text-[var(--text-primary)]"
                    : "hover:bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex items-center -space-x-1 shrink-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/25 dark:border-white/30"
                      style={{ backgroundColor: opt.swatches[0] }}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/25 dark:border-white/30"
                      style={{ backgroundColor: opt.swatches[2] }}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate text-[var(--text-primary)]">
                      {opt.label}
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)]">
                      {opt.optionCode}
                    </div>
                  </div>
                </div>
                {isSelected && <Check size={14} className="text-[var(--accent-brand)] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
