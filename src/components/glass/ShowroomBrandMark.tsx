import React from "react";
import { Gem, ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";

export function getFirmMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(and|&|the|of)$/i.test(w));
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const single = words[0] || "JB";
  return single.slice(0, 2).toUpperCase();
}

export interface ShowroomBrandMarkProps {
  name: string;
  subtitle?: string;
  cityBadge?: string;
  variant?: "hero" | "header" | "sidebar" | "invoice";
  showChevron?: boolean;
  className?: string;
}

export const ShowroomBrandMark: React.FC<ShowroomBrandMarkProps> = ({
  name,
  subtitle,
  cityBadge,
  variant = "hero",
  showChevron = false,
  className,
}) => {
  const displayName = name?.trim() || "Sandhya Jewellers";
  const monogram = getFirmMonogram(displayName);

  if (variant === "invoice") {
    return (
      <div className={cn("space-y-1", className)}>
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg border-2 border-[#1C1B18] bg-[#FAF7F2] flex items-center justify-center font-brand-house font-extrabold text-sm tracking-widest text-[#1C1B18] shrink-0">
            {monogram}
          </div>
          <div>
            <h1 className="font-brand-house text-2xl sm:text-[26px] font-extrabold tracking-[0.07em] text-[#1C1B18] uppercase leading-tight">
              {displayName}
            </h1>
            <div className="h-[2px] w-20 bg-gradient-to-r from-[#8C6A22] to-transparent mt-0.5" />
          </div>
        </div>
        {subtitle && (
          <p className="text-xs font-semibold text-[#8C6A22] tracking-wide uppercase">
            {subtitle}
          </p>
        )}
      </div>
    );
  }

  if (variant === "sidebar") {
    return (
      <div className={cn("flex items-center gap-2.5 min-w-0", className)}>
        <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-[var(--accent-gold-soft)] to-[var(--surface-secondary)] border border-[var(--accent-gold-border)] shadow-sm flex items-center justify-center shrink-0">
          <div className="absolute inset-[2px] rounded-[9px] border border-[var(--accent-gold)]/25 pointer-events-none" />
          <span className="font-brand-house font-extrabold text-xs tracking-[0.12em] text-[var(--accent-gold-text)]">
            {monogram}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-brand-house font-extrabold text-[13px] tracking-[0.04em] uppercase text-[var(--text-primary)] truncate leading-snug">
            {displayName}
          </div>
          <div className="flex items-center gap-1 mt-0.5">
            <span className="h-[1.5px] w-3 bg-[var(--accent-gold)] rounded-full shrink-0" />
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-gold-text)] truncate">
              {subtitle || "JewelBill ERP"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (variant === "header") {
    return (
      <div className={cn("flex items-center gap-2.5 min-w-0", className)}>
        <div className="relative w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--accent-gold)]/25 via-[var(--accent-gold-soft)] to-[var(--surface-primary)] border border-[var(--accent-gold)]/55 flex items-center justify-center shrink-0 shadow-xs">
          <div className="absolute inset-[2px] rounded-[6px] border border-[var(--accent-gold)]/25 pointer-events-none" />
          <span className="font-brand-house font-extrabold text-[11px] tracking-[0.1em] text-[var(--accent-gold-text)]">
            {monogram}
          </span>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-brand-house font-extrabold text-[13px] sm:text-[15px] tracking-[0.05em] uppercase text-[var(--text-primary)] truncate leading-none">
              {displayName}
            </span>
            {showChevron && (
              <ChevronDown size={12} className="text-[var(--accent-gold-text)] shrink-0" />
            )}
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--accent-gold-text)]/90 truncate mt-1 leading-none">
            {cityBadge || "Showroom"} · Flagship Vault
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex items-start gap-3.5 sm:gap-4 min-w-0", className)}>
      <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-[var(--accent-gold)]/28 via-[var(--accent-gold-soft)] to-[var(--surface-secondary)] border-2 border-[var(--accent-gold)]/65 flex items-center justify-center shrink-0 shadow-md">
        <div className="absolute inset-[3px] rounded-[11px] border border-[var(--accent-gold)]/30 pointer-events-none" />
        <span className="font-brand-house font-extrabold text-base sm:text-lg tracking-[0.12em] text-[var(--accent-gold-text)]">
          {monogram}
        </span>
        <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[var(--surface-primary)] border border-[var(--accent-gold)] flex items-center justify-center shadow-xs">
          <Gem size={10} className="text-[var(--accent-gold-text)]" />
        </span>
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-brand-house text-xl sm:text-[28px] font-extrabold tracking-[0.055em] uppercase text-[var(--text-primary)] leading-tight">
            {displayName}
          </h1>
          {cityBadge && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-[0.1em] bg-[var(--accent-gold)]/15 border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] shrink-0">
              {cityBadge} · Flagship Vault
            </span>
          )}
        </div>
        <div className="h-[2px] w-24 sm:w-32 bg-gradient-to-r from-[var(--accent-gold)] via-[var(--accent-gold)]/55 to-transparent rounded-full mt-1.5" />
        {subtitle && (
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1.5">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
