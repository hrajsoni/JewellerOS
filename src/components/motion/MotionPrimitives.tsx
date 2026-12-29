"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ArrowDownRight } from "lucide-react";
import { cn } from "../../lib/utils";

/**
 * Editorial deceleration curve matching Zajno Skymetrics motion feel.
 * Smooth, crisp, zero bouncy overshoot.
 */
export const ZAJNO_EASE = [0.22, 1, 0.36, 1] as const;

export interface AnimatedNumberProps {
  value: number;
  durationMs?: number;
  formatter?: (val: number) => string;
  className?: string;
}

/**
 * Rolls numbers smoothly from 0 (or previous value) to target with ease-out deceleration
 * and tabular-nums so figures never jitter horizontally during animation.
 */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  durationMs = 520,
  formatter = (v) => Math.round(v).toLocaleString("en-IN"),
  className,
}) => {
  const prefersReduced = useReducedMotion();
  const [displayVal, setDisplayVal] = useState<number>(0);
  const prevRef = useRef<number>(0);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = Number.isFinite(value) ? value : 0;
    if (prefersReduced || durationMs <= 0 || startVal === endVal) {
      prevRef.current = endVal;
      const frame = requestAnimationFrame(() => setDisplayVal(endVal));
      return () => cancelAnimationFrame(frame);
    }

    const startTime = performance.now();
    let rafId: number;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out: 1 - (1 - t)^3
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (endVal - startVal) * eased;
      setDisplayVal(current);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs, prefersReduced]);

  return <span className={cn("num-tabular", className)}>{formatter(displayVal)}</span>;
};

export const PageTransition: React.FC<{
  children: React.ReactNode;
  routeKey?: string;
  className?: string;
}> = ({ children, routeKey, className }) => {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      key={routeKey}
      initial={prefersReduced ? false : { opacity: 0.92, y: 3 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0.01 } : { duration: 0.14, ease: ZAJNO_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export interface SkymetricsCardProps {
  children: React.ReactNode;
  index?: number;
  className?: string;
  onClick?: () => void;
}

export const SkymetricsCard: React.FC<SkymetricsCardProps> = ({
  children,
  index = 0,
  className,
  onClick,
}) => {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        prefersReduced
          ? { duration: 0.01 }
          : {
              duration: 0.24,
              delay: Math.min(index * 0.03, 0.18),
              ease: ZAJNO_EASE,
            }
      }
      whileHover={
        prefersReduced ? undefined : { y: -1.5, transition: { duration: 0.16, ease: ZAJNO_EASE } }
      }
      onClick={onClick}
      className={cn(
        "rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] shadow-[var(--glass-panel-shadow)] transition-colors duration-150 hover:border-[var(--border-strong)]",
        onClick && "cursor-pointer",
        className
      )}
    >
      {children}
    </motion.div>
  );
};

export const DeltaPill: React.FC<{
  value: string;
  positive?: boolean;
  className?: string;
}> = ({ value, positive = true, className }) => {
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold num-tabular tracking-tight",
        positive
          ? "bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]"
          : "bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]",
        className
      )}
    >
      {value}
    </span>
  );
};

export const DirectionDot: React.FC<{ positive?: boolean }> = ({ positive = true }) => (
  <span
    className={cn(
      "inline-flex items-center justify-center w-4 h-4 rounded-full shrink-0",
      positive
        ? "bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]"
        : "bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]"
    )}
  >
    {positive ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
  </span>
);
