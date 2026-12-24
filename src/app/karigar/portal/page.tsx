"use client";

import React, { useEffect, useState } from "react";
import { Hammer, CheckCircle2, RefreshCw } from "lucide-react";

export default function KarigarWorkshopPortalPage() {
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [portal, setPortal] = useState<any>(null);
  const [stageNote, setStageNote] = useState("");

  const loadPortal = async (tok: string) => {
    if (!tok.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/karigar/portal?token=${encodeURIComponent(tok.trim())}`);
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Portal access denied.");
      setPortal(json);
    } catch (e: any) {
      setError(e?.message || "Failed to load artisan portal.");
      setPortal(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const qTok = new URLSearchParams(window.location.search).get("token") || "";
    if (qTok) {
      setToken(qTok);
      loadPortal(qTok);
    }
  }, []);

  const handleStageUpdate = async (
    jobCardId: string,
    stage: "casting" | "filing_polishing" | "stone_setting" | "hallmarking_ready" | "ready_for_pickup"
  ) => {
    setFeedback(null);
    try {
      const res = await fetch("/api/karigar/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-karigar-token": token },
        body: JSON.stringify({ jobCardId, stage, note: stageNote || undefined }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Stage update failed.");
      setFeedback(`Updated job stage to ${stage.replaceAll("_", " ")}.`);
      setStageNote("");
      await loadPortal(token);
    } catch (e: any) {
      setFeedback(e?.message || "Failed to update job stage.");
    }
  };

  return (
    <div className="min-h-screen bg-[#0c0c10] text-neutral-100 p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="rounded-2xl border border-amber-500/25 bg-[#151310] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Hammer size={20} className="text-amber-300" />
              Artisan Workshop Portal (कारीगर पोर्टल)
            </h1>
            {portal && (
              <button
                type="button"
                onClick={() => loadPortal(token)}
                className="p-1.5 rounded-lg border border-white/10"
              >
                <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <input
              placeholder="Paste Workshop Access Token..."
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="flex-1 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => loadPortal(token)}
              className="px-4 py-2 rounded-xl bg-[#D4AF37] text-black text-xs font-semibold"
            >
              Open Portal
            </button>
          </div>
          {error && <div className="text-xs text-red-400">{error}</div>}
          {feedback && <div className="text-xs text-emerald-400">{feedback}</div>}
        </div>

        {portal && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="text-neutral-400">Workshop</div>
                <div className="font-bold text-sm mt-0.5">{portal.karigar?.name}</div>
                <div className="text-neutral-400">{portal.showroomName}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="text-neutral-400">Fine Gold Custody</div>
                <div className="font-bold font-mono text-amber-300 text-base mt-0.5">
                  {Number(portal.karigar?.pureGoldBalanceGrams || 0).toFixed(3)} g
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="text-neutral-400">Fine Silver Custody</div>
                <div className="font-bold font-mono text-base mt-0.5">
                  {Number(portal.karigar?.pureSilverBalance || 0).toFixed(3)} g
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <input
                placeholder="Optional stage note (e.g., Polishing done, ready for HUID)..."
                value={stageNote}
                onChange={(e) => setStageNote(e.target.value)}
                className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs"
              />
              {(portal.jobCards || []).map((jc: any) => (
                <div
                  key={jc.id}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-sm">
                      {jc.jobNumber} · {jc.title}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 uppercase">
                      {jc.status}
                    </span>
                  </div>
                  <div className="text-neutral-400">
                    Metal: {jc.metal} ({jc.targetPurity}) · Issued Fine: {Number(jc.issuedFineWeightGrams).toFixed(3)}g ·
                    Expected Net: {Number(jc.expectedNetWeightGrams).toFixed(3)}g
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(
                      [
                        "casting",
                        "filing_polishing",
                        "stone_setting",
                        "hallmarking_ready",
                        "ready_for_pickup",
                      ] as const
                    ).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleStageUpdate(jc.id, st)}
                        className="px-2.5 py-1 rounded-lg border border-white/15 hover:border-amber-400/50 text-[11px]"
                      >
                        <CheckCircle2 size={11} className="inline mr-1" />
                        {st.replaceAll("_", " ")}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
