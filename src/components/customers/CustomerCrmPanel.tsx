"use client";

import React, { useEffect, useState } from "react";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassButton } from "../glass/GlassButton";
import { Gift, Award, CheckCircle2, RefreshCw } from "lucide-react";

export const CustomerCrmPanel: React.FC<{ customers: any[] }> = ({ customers }) => {
  const [occasions, setOccasions] = useState<any[]>([]);
  const [followUps, setFollowUps] = useState<any[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [timelineData, setTimelineData] = useState<any>(null);
  const [pointsDelta, setPointsDelta] = useState("100");
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadCrm = async () => {
    try {
      const res = await fetch("/api/customers/crm?daysAhead=30");
      const j = await res.json();
      if (j?.success) {
        setOccasions(j.occasions || []);
        setFollowUps(j.pendingFollowUps || []);
      }
    } catch {}
  };

  useEffect(() => {
    loadCrm();
  }, []);

  const loadTimeline = async (cid: string) => {
    setSelectedCustomerId(cid);
    if (!cid) {
      setTimelineData(null);
      return;
    }
    const res = await fetch(`/api/customers/crm?customerId=${encodeURIComponent(cid)}`);
    const j = await res.json();
    if (j?.success) setTimelineData(j);
  };

  const handleLoyalty = async (txnType: "EARN" | "REDEEM") => {
    if (!selectedCustomerId) return;
    setFeedback(null);
    const res = await fetch("/api/customers/crm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "loyalty_adjust",
        customerId: selectedCustomerId,
        deltaPoints: Number(pointsDelta || 0),
        txnType,
        notes: `${txnType} from CRM workbench`,
      }),
    });
    const j = await res.json();
    if (!res.ok || !j?.success) {
      setFeedback(j?.error || "Loyalty update failed");
      return;
    }
    setFeedback(`Loyalty points updated: balance ${j.customer?.loyaltyPoints ?? 0} pts`);
    await loadTimeline(selectedCustomerId);
  };

  return (
    <GlassPanel className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-sm flex items-center gap-2 text-[var(--text-primary)]">
          <Gift size={16} className="text-[#DFC488]" />
          Customer 360 CRM, Occasion Reminders &amp; Loyalty
        </div>
        <button
          type="button"
          onClick={loadCrm}
          className="p-1.5 rounded-lg border border-white/[0.1]"
          title="Refresh CRM"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="space-y-2">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-tertiary)]">
            Upcoming Birthdays &amp; Anniversaries (30 Days)
          </div>
          {occasions.length === 0 ? (
            <p className="text-[var(--text-tertiary)]">No upcoming consented occasions in the next 30 days.</p>
          ) : (
            occasions.slice(0, 5).map((o, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-2 rounded-lg bg-white/[0.02] border border-white/[0.06]"
              >
                <span>
                  {o.name} · {o.occasionType} (in {o.daysUntil}d)
                </span>
                <GlassBadge variant={o.eligibleForCampaign ? "emerald" : "neutral"}>
                  {o.eligibleForCampaign ? "Consent Verified" : "Opted Out"}
                </GlassBadge>
              </div>
            ))
          )}

          {followUps.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="text-[11px] uppercase font-semibold text-[var(--text-tertiary)]">
                Pending Follow-ups ({followUps.length})
              </div>
              {followUps.slice(0, 3).map((fu) => (
                <div key={fu.id} className="flex items-center justify-between p-2 rounded-lg bg-white/[0.02]">
                  <span>
                    <CheckCircle2 size={11} className="inline mr-1 text-[#DFC488]" />
                    {fu.title} ({fu.customer?.name})
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                    {new Date(fu.dueDate).toISOString().slice(0, 10)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="text-[11px] uppercase font-semibold text-[var(--text-tertiary)]">
            Customer 360 Timeline &amp; Loyalty Ledger
          </div>
          <select
            value={selectedCustomerId}
            onChange={(e) => loadTimeline(e.target.value)}
            className="w-full rounded-xl bg-black/30 border border-white/[0.1] px-3 py-2 text-[var(--text-primary)]"
          >
            <option value="">Select customer to inspect 360 history...</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.phone})
              </option>
            ))}
          </select>

          {timelineData && (
            <div className="space-y-2 p-3 rounded-xl border border-white/[0.08] bg-white/[0.02]">
              <div className="flex items-center justify-between">
                <GlassBadge variant="gold">{timelineData.segment}</GlassBadge>
                <span className="font-mono text-emerald-400 flex items-center gap-1">
                  <Award size={12} /> {timelineData.customer?.loyaltyPoints || 0} pts
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  value={pointsDelta}
                  onChange={(e) => setPointsDelta(e.target.value)}
                  className="w-24 rounded bg-black/40 border border-white/[0.1] px-2 py-1 font-mono"
                />
                <GlassButton size="sm" variant="primary" onClick={() => handleLoyalty("EARN")}>
                  Award Pts
                </GlassButton>
                <GlassButton size="sm" variant="secondary" onClick={() => handleLoyalty("REDEEM")}>
                  Redeem Pts
                </GlassButton>
              </div>
              {feedback && <div className="text-[11px] text-[#DFC488]">{feedback}</div>}
              <div className="max-h-28 overflow-y-auto space-y-1">
                {(timelineData.timeline || []).slice(0, 6).map((ev: any) => (
                  <div key={ev.id} className="text-[11px] text-[var(--text-secondary)] flex justify-between gap-2">
                    <span className="truncate">
                      <strong>{ev.eventType}:</strong> {ev.title}
                    </span>
                    <span className="font-mono text-[10px] shrink-0">{ev.timestamp.slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </GlassPanel>
  );
};
