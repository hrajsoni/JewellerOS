"use client";

import React, { useEffect, useState } from "react";
import { GlassCard } from "@/components/glass/GlassCard";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassBadge } from "@/components/glass/GlassBadge";
import {
  Scale,
  ArrowLeftRight,
  Download,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";

interface CustodyBucket {
  ownershipType: "BUSINESS_OWNED" | "CUSTOMER_OWNED";
  custodyLocation: string;
  metal: "GOLD" | "SILVER";
  grossGrams: number;
  netGrams: number;
  fineGrams: number;
}

interface CustodyReconciliationRow {
  bucket: string;
  metal: "GOLD" | "SILVER";
  ownershipType: string;
  ledgerFineGrams: number;
  operationalFineGrams: number;
  varianceGrams: number;
  status: "MATCHED" | "VARIANCE";
}

export const MetalCustodyManager: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<any>(null);
  const [reconciliation, setReconciliation] = useState<CustodyReconciliationRow[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [transferForm, setTransferForm] = useState({
    fromLocation: "VAULT",
    toLocation: "SHOWCASE",
    metal: "GOLD",
    purityKey: "22K",
    grossWeight: "",
    netWeight: "",
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadLedger = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/metal-ledger?limit=80");
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Failed to load precious-metal ledger.");
      }
      setSummary(json.summary);
      setReconciliation(json.reconciliation || []);
      setMovements(json.movements || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load metal ledger.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLedger();
  }, []);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/metal-ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "transfer",
          fromLocation: transferForm.fromLocation,
          toLocation: transferForm.toLocation,
          metal: transferForm.metal,
          purityKey: transferForm.purityKey,
          grossWeight: Number(transferForm.grossWeight || transferForm.netWeight),
          netWeight: Number(transferForm.netWeight),
          notes: transferForm.notes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Custody transfer failed.");
      }
      setFeedback("Internal custody transfer recorded cleanly.");
      setTransferForm((p) => ({ ...p, grossWeight: "", netWeight: "", notes: "" }));
      await loadLedger();
    } catch (err: any) {
      setFeedback(err?.message || "Custody transfer failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async (movementId: string) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/metal-ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reverse",
          movementId,
          reason: "Supervisor reversal from Metal Custody Ledger",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Reversal failed.");
      }
      setFeedback("Custody movement reversed immutably.");
      await loadLedger();
    } catch (err: any) {
      setFeedback(err?.message || "Reversal failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Scale className="text-[#D4AF37]" size={24} />
            Precious-Metal Custody Ledger
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Fine-weight custody across Vault, Showcase, Karigar, Wholesale Memo, Scrap, Girvi, and Repair benches.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/metal-ledger?format=csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/[0.12] text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.04]"
          >
            <Download size={14} /> Export CSV
          </a>
          <GlassButton size="sm" variant="secondary" onClick={loadLedger} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin mr-1.5" : "mr-1.5"} />
            Refresh
          </GlassButton>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-sm">
          {error}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <GlassCard className="p-4">
            <div className="text-xs text-[var(--text-tertiary)] uppercase">Business-Owned Gold</div>
            <div className="text-2xl font-bold font-mono text-[#D4AF37] mt-1">
              {Number(summary.businessOwnedTotals?.goldFineGrams || 0).toFixed(3)} g
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-1">
              Net: {Number(summary.businessOwnedTotals?.goldNetGrams || 0).toFixed(3)} g (24K eq)
            </div>
          </GlassCard>

          <GlassCard className="p-4">
            <div className="text-xs text-[var(--text-tertiary)] uppercase">Business-Owned Silver</div>
            <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-1">
              {Number(summary.businessOwnedTotals?.silverFineGrams || 0).toFixed(3)} g
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-1">
              Net: {Number(summary.businessOwnedTotals?.silverNetGrams || 0).toFixed(3)} g
            </div>
          </GlassCard>

          <GlassCard className="p-4">
            <div className="text-xs text-[var(--text-tertiary)] uppercase">Customer Custody Gold (Girvi/Repair)</div>
            <div className="text-2xl font-bold font-mono text-emerald-400 mt-1">
              {Number(summary.customerOwnedTotals?.goldFineGrams || 0).toFixed(3)} g
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-1">
              Segregated non-inventory custody
            </div>
          </GlassCard>

          <GlassCard className="p-4">
            <div className="text-xs text-[var(--text-tertiary)] uppercase">External Sold Outflow</div>
            <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-1">
              {Number(summary.externalFlowTotals?.soldGoldFineGrams || 0).toFixed(3)} g
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-1">
              Silver Sold: {Number(summary.externalFlowTotals?.soldSilverFineGrams || 0).toFixed(3)} g
            </div>
          </GlassCard>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <GlassCard className="p-5 space-y-4">
          <div className="font-semibold text-sm flex items-center gap-2 text-[var(--text-primary)]">
            <ArrowLeftRight size={16} className="text-[#D4AF37]" />
            Vault / Showcase Custody Transfer
          </div>
          <form onSubmit={handleTransfer} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-tertiary)]">From Location</span>
                <select
                  value={transferForm.fromLocation}
                  onChange={(e) => setTransferForm({ ...transferForm, fromLocation: e.target.value })}
                  className="w-full rounded-lg bg-white/[0.04] border border-white/[0.12] px-2.5 py-2 text-[var(--text-primary)]"
                >
                  <option value="VAULT">VAULT</option>
                  <option value="SHOWCASE">SHOWCASE</option>
                  <option value="MELTING_SCRAP">MELTING_SCRAP</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-tertiary)]">To Location</span>
                <select
                  value={transferForm.toLocation}
                  onChange={(e) => setTransferForm({ ...transferForm, toLocation: e.target.value })}
                  className="w-full rounded-lg bg-white/[0.04] border border-white/[0.12] px-2.5 py-2 text-[var(--text-primary)]"
                >
                  <option value="SHOWCASE">SHOWCASE</option>
                  <option value="VAULT">VAULT</option>
                  <option value="MELTING_SCRAP">MELTING_SCRAP</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-tertiary)]">Metal</span>
                <select
                  value={transferForm.metal}
                  onChange={(e) =>
                    setTransferForm({
                      ...transferForm,
                      metal: e.target.value,
                      purityKey: e.target.value === "SILVER" ? "999" : "22K",
                    })
                  }
                  className="w-full rounded-lg bg-white/[0.04] border border-white/[0.12] px-2.5 py-2 text-[var(--text-primary)]"
                >
                  <option value="GOLD">GOLD</option>
                  <option value="SILVER">SILVER</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-tertiary)]">Purity</span>
                <input
                  value={transferForm.purityKey}
                  onChange={(e) => setTransferForm({ ...transferForm, purityKey: e.target.value })}
                  className="w-full rounded-lg bg-white/[0.04] border border-white/[0.12] px-2.5 py-2 text-[var(--text-primary)]"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-tertiary)]">Net Weight (g)</span>
                <input
                  type="number"
                  step="0.001"
                  required
                  value={transferForm.netWeight}
                  onChange={(e) => setTransferForm({ ...transferForm, netWeight: e.target.value })}
                  className="w-full rounded-lg bg-white/[0.04] border border-white/[0.12] px-2.5 py-2 font-mono text-[var(--text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-tertiary)]">Gross Weight (g)</span>
                <input
                  type="number"
                  step="0.001"
                  value={transferForm.grossWeight}
                  onChange={(e) => setTransferForm({ ...transferForm, grossWeight: e.target.value })}
                  placeholder="Optional"
                  className="w-full rounded-lg bg-white/[0.04] border border-white/[0.12] px-2.5 py-2 font-mono text-[var(--text-primary)]"
                />
              </label>
            </div>
            <input
              value={transferForm.notes}
              onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
              placeholder="Transfer reference note..."
              className="w-full rounded-lg bg-white/[0.04] border border-white/[0.12] px-2.5 py-2 text-[var(--text-primary)]"
            />
            {feedback && (
              <div className="text-xs text-[#DFC488] bg-white/[0.04] p-2 rounded-lg">{feedback}</div>
            )}
            <GlassButton variant="primary" size="sm" type="submit" disabled={submitting}>
              {submitting ? "Posting..." : "Post Balanced Transfer"}
            </GlassButton>
          </form>
        </GlassCard>

        <GlassCard className="p-5 lg:col-span-2 space-y-3">
          <div className="font-semibold text-sm flex items-center gap-2 text-[var(--text-primary)]">
            <ShieldCheck size={16} className="text-emerald-400" />
            Ledger vs Operational Sub-Ledger Reconciliation
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-white/[0.08] text-[var(--text-tertiary)]">
                <tr>
                  <th className="py-2 pr-3">Bucket</th>
                  <th className="py-2 px-3">Ownership</th>
                  <th className="py-2 px-3">Metal</th>
                  <th className="py-2 px-3 text-right">Ledger Fine (g)</th>
                  <th className="py-2 px-3 text-right">Operational Fine (g)</th>
                  <th className="py-2 pl-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {reconciliation.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-3 text-[var(--text-primary)]">{row.bucket}</td>
                    <td className="py-2 px-3 text-[var(--text-secondary)]">{row.ownershipType}</td>
                    <td className="py-2 px-3">{row.metal}</td>
                    <td className="py-2 px-3 text-right font-mono">{row.ledgerFineGrams.toFixed(3)}</td>
                    <td className="py-2 px-3 text-right font-mono">{row.operationalFineGrams.toFixed(3)}</td>
                    <td className="py-2 pl-3 text-right">
                      {row.status === "MATCHED" ? (
                        <GlassBadge variant="emerald">MATCHED</GlassBadge>
                      ) : (
                        <GlassBadge variant="gold">
                          <AlertTriangle size={11} className="mr-1 inline" />
                          {row.varianceGrams.toFixed(3)}g
                        </GlassBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>
      </div>

      {summary?.buckets && summary.buckets.length > 0 && (
        <GlassCard className="p-5 space-y-3">
          <div className="font-semibold text-sm text-[var(--text-primary)]">
            Custody Location Breakdown
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
            {(summary.buckets as CustodyBucket[]).map((b, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl border border-white/[0.08] bg-white/[0.02] text-xs"
              >
                <div className="font-semibold text-[var(--text-primary)]">{b.custodyLocation}</div>
                <div className="text-[10px] text-[var(--text-tertiary)]">
                  {b.ownershipType} · {b.metal}
                </div>
                <div className="text-sm font-mono font-bold text-[#DFC488] mt-1">
                  {b.fineGrams.toFixed(3)} g fine
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      <GlassCard className="p-5 space-y-3">
        <div className="font-semibold text-sm text-[var(--text-primary)]">
          Recent Custody Movements (Immutable Audit Trail)
        </div>
        <div className="overflow-x-auto max-h-[340px]">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-white/[0.08] text-[var(--text-tertiary)] sticky top-0 bg-[var(--surface-elevated)]">
              <tr>
                <th className="py-2 pr-3">Kind</th>
                <th className="py-2 px-3">Location</th>
                <th className="py-2 px-3">Ownership</th>
                <th className="py-2 px-3">Metal / Purity</th>
                <th className="py-2 px-3 text-right">Fine Delta (g)</th>
                <th className="py-2 px-3">Source</th>
                <th className="py-2 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{m.movementKind}</td>
                  <td className="py-2 px-3 text-[var(--text-secondary)]">{m.custodyLocation}</td>
                  <td className="py-2 px-3">
                    <GlassBadge variant={m.ownershipType === "CUSTOMER_OWNED" ? "emerald" : "neutral"}>
                      {m.ownershipType}
                    </GlassBadge>
                  </td>
                  <td className="py-2 px-3">
                    {m.metal} ({m.purityKey})
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-mono font-semibold ${
                      Number(m.fineWeightDelta) >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {Number(m.fineWeightDelta) >= 0 ? "+" : ""}
                    {Number(m.fineWeightDelta).toFixed(3)}g
                  </td>
                  <td className="py-2 px-3 text-[var(--text-tertiary)]">
                    {m.sourceType}: {m.notes || m.sourceId}
                  </td>
                  <td className="py-2 pl-3 text-right">
                    {m.movementKind !== "REVERSAL" && (
                      <button
                        type="button"
                        onClick={() => handleReverse(m.id)}
                        disabled={submitting}
                        className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:underline"
                      >
                        <RotateCcw size={11} /> Reverse
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
};
