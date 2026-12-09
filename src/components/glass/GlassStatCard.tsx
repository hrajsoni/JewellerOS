import React from "react";
import { cn } from "../../lib/utils";
import { GlassCard } from "./GlassCard";

export interface GlassStatCardProps {
  label: string;
  value: string | React.ReactNode;
  subtitle?: string;
  icon?: React.ReactNode;
  change?: {
    value: string;
    isPositive?: boolean;
  };
  variant?: "standard" | "gold" | "emerald";
  className?: string;
}

export const GlassStatCard: React.FC<GlassStatCardProps> = ({
  label,
  value,
  subtitle,
  icon,
  change,
  variant = "standard",
  className,
}) => {
  return (
    <GlassCard
      className={cn(
        "flex flex-col justify-between p-4 sm:p-5 min-w-0 w-full",
        variant === "gold" && "border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)]",
        variant === "emerald" && "border-[var(--accent-emerald-border)] bg-[var(--accent-emerald-soft)]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 sm:gap-3 mb-2.5 sm:mb-3">
        <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] truncate">
          {label}
        </span>
        {icon && (
          <div className="p-1.5 sm:p-2 rounded-lg bg-[var(--surface-secondary)] text-[var(--text-secondary)] border border-[var(--border-subtle)] shrink-0">
            {icon}
          </div>
        )}
      </div>

      <div>
        <div className="text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight text-[var(--text-primary)] num-tabular break-words">
          {value}
        </div>
        {(subtitle || change) && (
          <div className="flex items-center gap-2 mt-2 text-xs">
            {change && (
              <span
                className={cn(
                  "font-semibold flex items-center gap-0.5",
                  change.isPositive ? "text-[var(--accent-emerald)]" : "text-[var(--accent-coral)]"
                )}
              >
                {change.isPositive ? "↑" : "↓"} {change.value}
              </span>
            )}
            {subtitle && <span className="text-[var(--text-secondary)]">{subtitle}</span>}
          </div>
        )}
      </div>
    </GlassCard>
  );
};
