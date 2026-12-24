"use client";

import React, { useEffect, useState } from "react";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { formatINR } from "../../lib/formatters";
import {
  Landmark,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";

export const BankReconciliationPanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lines, setLines] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [accountCode, setAccountCode] = useState<"1020" | "1030">("1020");
  const [csvText, setCsvText] = useState("");
  const [selectedTargets, setSelectedTargets] = useState<Record<string, string>>({});

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/accounts/bank-reconcile");
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to load bank statement queue.");
      setLines(json.lines || []);
      setCandidates(json.candidates || []);
      setSummary(json.summary || null);
    } catch (e: any) {
      setError(e?.message || "Failed to load bank statement data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/accounts/bank-reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import_csv", accountCode, csvText }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "CSV import failed");
      const r = json.result;
      setFeedback(
        `Imported ${r.insertedCount} new lines (${r.skippedDuplicateCount} duplicates skipped). Auto-matched: ${r.autoMatchSummary?.matchedCount || 0}.`
      );
      setCsvText("");
      await loadData();
    } catch (e: any) {
      setFeedback(e?.message || "Import error");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmMatch = async (lineId: string) => {
    const picked = selectedTargets[lineId];
    if (!picked) return;
    const [targetType, targetId] = picked.split("::");
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/accounts/bank-reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm_match",
          statementLineId: lineId,
          targetType,
          targetId,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Match confirmation failed");
      setFeedback("Statement line matched cleanly.");
      await loadData();
    } catch (e: any) {
      setFeedback(e?.message || "Failed to confirm match.");
    } finally {
      setBusy(false);
    }
  };

  const handleLineAction = async (
    lineId: string,
    action: "bank_fee_adjustment" | "mark_disputed"
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/accounts/bank-reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          statementLineId: lineId,
          notes:
            action === "bank_fee_adjustment"
              ? "Bank/MDR Gateway Charge Adjustment"
              : "Marked disputed by showroom finance review",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Action failed");
      setFeedback(action === "bank_fee_adjustment" ? "Bank fee GL adjustment posted." : "Line flagged as disputed.");
      await loadData();
    } catch (e: any) {
      setFeedback(e?.message || "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <GlassPanel className="p-4 space-y-3">
          <div className="text-sm font-semibold flex items-center gap-2 text-[var(--text-primary)]">
            <Landmark size={16} className="text-[#DFC488]" />
            Import Bank / UPI Statement CSV
          </div>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAccountCode("1020")}
              className={`px-3 py-1.5 rounded-lg border ${
                accountCode === "1020"
                  ? "border-[#DFC488] bg-[#C5A059]/15 text-[#DFC488]"
                  : "border-white/[0.1] text-[var(--text-secondary)]"
              }`}
            >
              Bank Current (1020)
            </button>
            <button
              type="button"
              onClick={() => setAccountCode("1030")}
              className={`px-3 py-1.5 rounded-lg border ${
                accountCode === "1030"
                  ? "border-[#DFC488] bg-[#C5A059]/15 text-[#DFC488]"
                  : "border-white/[0.1] text-[var(--text-secondary)]"
              }`}
            >
              Merchant UPI (1030)
            </button>
          </div>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileUpload}
            className="text-xs text-[var(--text-secondary)]"
          />
          <textarea
            rows={4}
            placeholder="Or paste CSV rows: Date,Narration,Ref No,Credit,Debit"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-lg bg-black/30 border border-white/[0.1] p-2 text-xs font-mono text-[var(--text-primary)]"
          />
          <div className="flex items-center gap-2">
            <GlassButton size="sm" variant="primary" onClick={handleImportCsv} disabled={busy || !csvText.trim()}>
              <Upload size={13} className="mr-1.5" /> Import & Auto-Match
            </GlassButton>
            <GlassButton size="sm" variant="secondary" onClick={loadData} disabled={loading}>
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            </GlassButton>
          </div>
          {feedback && (
            <div className="p-2 rounded-lg bg-white/[0.04] text-xs text-[#DFC488]">{feedback}</div>
          )}
        </GlassPanel>

        <GlassPanel className="p-4 lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles size={15} className="text-emerald-400" />
              Reconciliation Queue ({summary?.totalLines || 0} lines)
            </div>
            {summary && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <GlassBadge variant="emerald">{summary.matched} Matched</GlassBadge>
                <GlassBadge variant="gold">{summary.suggested + summary.partial} Suggested/Partial</GlassBadge>
                <GlassBadge variant="coral">
                  {summary.unmatched + summary.ambiguous + summary.disputed} Action Required
                </GlassBadge>
              </div>
            )}
          </div>

          {error && <div className="text-xs text-red-400">{error}</div>}

          <div className="overflow-x-auto max-h-[360px]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] text-[var(--text-tertiary)] sticky top-0 bg-[var(--surface-primary)]">
                <tr>
                  <th className="py-2 pr-2">Date / Ref</th>
                  <th className="py-2 px-2">Narration</th>
                  <th className="py-2 px-2 text-right">Amount</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 pl-2">Match / Resolve</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {lines.map((line) => (
                  <tr key={line.id}>
                    <td className="py-2 pr-2 font-mono">
                      <div>{new Date(line.txnDate).toISOString().slice(0, 10)}</div>
                      <div className="text-[10px] text-[var(--text-tertiary)]">
                        {line.referenceNumber || "NO_REF"} ({line.direction})
                      </div>
                    </td>
                    <td className="py-2 px-2 text-[var(--text-secondary)] max-w-[220px] truncate">
                      {line.narration}
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-semibold text-[var(--text-primary)]">
                      {formatINR(Number(line.amount))}
                      {Number(line.matchedAmount) > 0 && Number(line.matchedAmount) < Number(line.amount) && (
                        <div className="text-[10px] text-emerald-400">
                          Matched: {formatINR(Number(line.matchedAmount))}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2">
                      <GlassBadge
                        variant={
                          line.status === "MATCHED"
                            ? "emerald"
                            : line.status === "SUGGESTED" || line.status === "PARTIAL"
                            ? "gold"
                            : "coral"
                        }
                      >
                        {line.status === "MATCHED" ? (
                          <CheckCircle2 size={11} className="mr-1 inline" />
                        ) : (
                          <AlertTriangle size={11} className="mr-1 inline" />
                        )}
                        {line.status}
                      </GlassBadge>
                    </td>
                    <td className="py-2 pl-2">
                      {line.status !== "MATCHED" ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={selectedTargets[line.id] || ""}
                            onChange={(e) =>
                              setSelectedTargets((prev) => ({ ...prev, [line.id]: e.target.value }))
                            }
                            className="max-w-[180px] rounded bg-black/40 border border-white/[0.1] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                          >
                            <option value="">Select ledger entry...</option>
                            {candidates
                              .filter((c) => c.direction === line.direction)
                              .map((c) => (
                                <option
                                  key={`${c.targetType}:${c.targetId}`}
                                  value={`${c.targetType}::${c.targetId}`}
                                >
                                  ₹{c.amount} · {c.label}
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy || !selectedTargets[line.id]}
                            onClick={() => handleConfirmMatch(line.id)}
                            className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[11px] hover:bg-emerald-500/30 disabled:opacity-40"
                          >
                            Match
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleLineAction(line.id, "bank_fee_adjustment")}
                            className="px-2 py-1 rounded bg-white/[0.06] text-[var(--text-secondary)] text-[11px]"
                          >
                            Bank Fee
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleLineAction(line.id, "mark_disputed")}
                            className="px-2 py-1 rounded bg-red-500/15 text-red-300 text-[11px]"
                          >
                            Dispute
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[var(--text-tertiary)]">
                          {line.matches?.[0]?.matchMethod || "Reconciled"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
};
