import React from "react";
import { cn } from "../../lib/utils";

export interface GlassButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "gold-outline";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  icon?: React.ReactNode;
}

export const GlassButton = React.forwardRef<HTMLButtonElement, GlassButtonProps>(
  (
    {
      className,
      variant = "secondary",
      size = "md",
      loading = false,
      icon,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center gap-2 font-medium tracking-normal transition-all duration-150 rounded-lg select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C5A059]/40 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed",
          // Sizes
          size === "sm" && "text-xs px-3 py-1.5",
          size === "md" && "text-xs sm:text-sm px-4 py-2.5",
          size === "lg" && "text-sm px-5 py-3 font-semibold",

          // Luxury Understated Variants
          variant === "primary" &&
            "bg-[var(--accent-gold)] text-[var(--text-inverse)] font-semibold hover:brightness-110 active:brightness-95 shadow-sm",

          variant === "secondary" &&
            "bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--surface-tertiary)] hover:border-[var(--border-strong)]",

          variant === "gold-outline" &&
            "border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] bg-[var(--accent-gold-soft)] hover:brightness-95",

          variant === "ghost" &&
            "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)]",

          className
        )}
        {...props}
      >
        {loading ? (
          <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : (
          icon && <span className="shrink-0">{icon}</span>
        )}
        {children}
      </button>
    );
  }
);

GlassButton.displayName = "GlassButton";
