"use client";

import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] p-6 text-center space-y-4 shadow-sm">
        <div className="w-11 h-11 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
          <AlertTriangle size={20} />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Something went wrong
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {error?.message || "An unexpected error occurred while loading this showroom view."}
          </p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold hover:opacity-90 transition-opacity"
        >
          <RotateCcw size={13} />
          Try Again
        </button>
      </div>
    </div>
  );
}
