"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassBadge } from "../glass/GlassBadge";
import { ShieldAlert, ArrowRight, RefreshCw } from "lucide-react";

export const OwnerExceptionsPanel: React.FC = () => {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);

  const loadExceptions = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/owner-exceptions");
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to load exceptions");
      setData(json);
    } catch (e: any) {
      setError(e?.message || "Failed to load owner exceptions");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExceptions();
  }, []);

  if (loading && !data) {
    return (
      <GlassPanel className="p-4 text-xs text-[var(--text-tertiary)]">
        Computing daily showroom exceptions &amp; financial alerts...
      </GlassPanel>
    );
  }

  if (error) {
    return (
      <GlassPanel className="p-4 text-xs text-red-400 flex items-center justify-between">
        <span>Owner Exceptions unavailable: {error}</span>
        <button type="button" onClick={loadExceptions} className="underline">
          Retry
        </button>
      </GlassPanel>
    );
  }

  const exceptions = data?.exceptions || [];
  const counts = data?.counts || { critical: 0, high: 0, medium: 0, total: 0 };

  return (
    <GlassPanel className="p-4 space-y-3 border-[var(--border-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <ShieldAlert size={16} className="text-[#DFC488]" />
          Owner Exception Watchlist ({counts.total})
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          {counts.critical > 0 && <GlassBadge variant="coral">{counts.critical} Critical</GlassBadge>}
          {counts.high > 0 && <GlassBadge variant="gold">{counts.high} High</GlassBadge>}
          <button
            type="button"
            onClick={loadExceptions}
            className="p-1.5 rounded-lg border border-white/[0.1] hover:bg-white/[0.04]"
            title="Refresh exceptions"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {exceptions.length === 0 ? (
        <div className="text-xs text-emerald-400">
          All clear — zero unmatched bank lines, cash variances, overdue loans, or audit discrepancies.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {exceptions.slice(0, 6).map((ex: any) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => router.push(ex.href)}
              className="text-left p-3 rounded-xl border border-white/[0.08] bg-white/[0.02] hover:border-[#DFC488]/50 transition flex items-start justify-between gap-3"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <GlassBadge
                    variant={
                      ex.severity === "CRITICAL"
                        ? "coral"
                        : ex.severity === "HIGH"
                        ? "gold"
                        : "neutral"
                    }
                    size="sm"
                  >
                    {ex.severity}
                  </GlassBadge>
                  <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {ex.title}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">{ex.detail}</p>
              </div>
              <ArrowRight size={14} className="text-[var(--text-tertiary)] shrink-0 mt-1" />
            </button>
          ))}
        </div>
      )}
    </GlassPanel>
  );
};
