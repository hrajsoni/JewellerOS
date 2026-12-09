import React from "react";
import { cn } from "../../lib/utils";

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  active?: boolean;
  hoverEffect?: boolean;
}

export const GlassCard = React.forwardRef<HTMLDivElement, GlassCardProps>(
  ({ className, active, hoverEffect = true, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          "relative rounded-xl p-4 sm:p-5 transition-all duration-200",
          "glass-panel text-[var(--text-primary)]",
          hoverEffect && "hover:border-[var(--accent-gold-border)] hover:shadow-md",
          active && "border-[var(--accent-gold)] bg-[var(--accent-gold-soft)]",
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

GlassCard.displayName = "GlassCard";
