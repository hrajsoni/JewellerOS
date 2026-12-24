"use client";

import React, { useEffect, useState } from "react";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassBadge } from "../glass/GlassBadge";
import { formatINR } from "../../lib/formatters";
import { TrendingUp, Download, RefreshCw, Package } from "lucide-react";

export const DemandAnalyticsPanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<any>(null);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/reports/analytics");
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Analytics unavailable");
      setReport(json.report);
    } catch (e: any) {
      setError(e?.message || "Failed to load analytics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <TrendingUp size={16} className="text-[#DFC488]" />
          Demand, Inventory Ageing &amp; Working-Capital Analytics
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/reports/analytics?format=csv"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.12] text-xs text-[var(--text-primary)]"
          >
            <Download size={13} /> Export Analytics CSV
          </a>
          <button
            type="button"
            onClick={loadAnalytics}
            className="p-1.5 rounded-lg border border-white/[0.12]"
            title="Refresh"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {error && <div className="text-xs text-amber-400">{error}</div>}

      {report && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <GlassPanel className="p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Explainable Reorder &amp; Replenishment Suggestions
            </div>
            {(report.replenishmentSuggestions || []).length === 0 ? (
              <div className="text-xs text-emerald-400">
                All active jewellery categories maintain healthy cover vs 90-day velocity.
              </div>
            ) : (
              <div className="space-y-2">
                {report.replenishmentSuggestions.map((r: any, idx: number) => (
                  <div key={idx} className="p-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--text-primary)]">{r.category}</span>
                      <GlassBadge variant="gold">Suggest +{r.suggestedReorderUnits} pcs</GlassBadge>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1">{r.explanation}</p>
                  </div>
                ))}
              </div>
            )}
          </GlassPanel>

          <GlassPanel className="p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Stock Ageing Buckets &amp; Slow-Moving Exposure
            </div>
            <div className="space-y-1.5 text-xs">
              {(report.stockAgeingBuckets || []).map((b: any) => (
                <div
                  key={b.bucket}
                  className="flex items-center justify-between p-2 rounded-lg bg-white/[0.02] border border-white/[0.06]"
                >
                  <span className="text-[var(--text-primary)]">{b.bucket}</span>
                  <span className="font-mono text-[var(--text-secondary)]">
                    {b.pieceCount} pcs · {Number(b.netWeightGrams).toFixed(2)}g
                  </span>
                </div>
              ))}
            </div>
            {(report.slowMovingItems || []).length > 0 && (
              <div className="pt-2 text-[11px] text-amber-300 flex items-center gap-1.5">
                <Package size={12} /> {report.slowMovingItems.length} ornaments sitting &gt;180 days
              </div>
            )}
          </GlassPanel>

          <GlassPanel className="p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Metal Working-Capital Tied Up
            </div>
            <div className="space-y-1.5 text-xs">
              {(report.workingCapitalExposure || []).map((w: any, idx: number) => (
                <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-white/[0.02]">
                  <span>
                    {w.metal} ({w.purityKey})
                  </span>
                  <span className="font-mono">
                    {Number(w.stockNetGrams).toFixed(2)}g · {formatINR(w.estimatedMarketValueInr)}
                  </span>
                </div>
              ))}
            </div>
          </GlassPanel>

          <GlassPanel className="p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              90-Day Sales Velocity by Category
            </div>
            <div className="space-y-1.5 text-xs">
              {(report.salesVelocityByCategory || []).map((v: any) => (
                <div key={v.category} className="flex items-center justify-between p-2 rounded-lg bg-white/[0.02]">
                  <span>{v.category}</span>
                  <span className="font-mono">
                    {v.soldLast90dUnits} pcs ({v.monthlyVelocityUnits}/mo) · {formatINR(v.revenueLast90dInr)}
                  </span>
                </div>
              ))}
            </div>
          </GlassPanel>
        </div>
      )}
    </div>
  );
};
