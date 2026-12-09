import React from "react";
import { cn } from "../../lib/utils";

export interface GlassBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "gold" | "silver" | "emerald" | "coral" | "neutral";
  size?: "sm" | "md";
}

export const GlassBadge: React.FC<GlassBadgeProps> = ({
  className,
  variant = "neutral",
  size = "md",
  children,
  ...props
}) => {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-semibold tracking-wider uppercase rounded-full select-none",
        size === "sm" && "px-2 py-0.5 text-[10px]",
        size === "md" && "px-2.5 py-1 text-xs",
        variant === "gold" &&
          "bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]",
        variant === "silver" &&
          "bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border-strong)]",
        variant === "emerald" &&
          "bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border border-[var(--accent-emerald-border)]",
        variant === "coral" &&
          "bg-[var(--accent-coral-soft)] text-[var(--accent-coral)] border border-[var(--accent-coral-border)]",
        variant === "neutral" &&
          "bg-[var(--surface-secondary)] text-[var(--text-secondary)] border border-[var(--border-subtle)]",
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};
