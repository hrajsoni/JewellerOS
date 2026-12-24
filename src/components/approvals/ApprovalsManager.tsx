"use client";

import React, { useEffect, useState } from "react";
import { GlassPanel } from "@/components/glass/GlassPanel";
import { GlassButton } from "@/components/glass/GlassButton";
import { GlassBadge } from "@/components/glass/GlassBadge";
import { useAuth } from "@/modules/auth/AuthContext";
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
  RefreshCw,
} from "lucide-react";

export const ApprovalsManager: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const canManagePolicies = hasPermission("MANAGE_EMPLOYEES");
  const canDecide = hasPermission("VIEW_OWNER_REPORTS");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [policies, setPolicies] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);

  const loadInbox = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/approvals");
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Failed to load approvals");
      setPolicies(json.policies || []);
      setRequests(json.requests || []);
    } catch (e: any) {
      setError(e?.message || "Failed to load approvals");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInbox();
  }, []);

  const handleDecision = async (requestId: string, decision: "APPROVE" | "REJECT") => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "decide",
          requestId,
          decision,
          reviewNote: `${decision} by ${user?.fullName || "Owner"}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Decision failed");
      setFeedback(`Request marked ${json.request?.status || decision}.`);
      await loadInbox();
    } catch (e: any) {
      setFeedback(e?.message || "Decision failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicy = async (pol: any) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_policy",
          actionType: pol.actionType,
          isEnabled: pol.isEnabled,
          thresholdValue: Number(pol.thresholdValue),
          requireDualApproval: Boolean(pol.requireDualApproval),
          approverRoles: pol.approverRoles,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Policy update failed");
      setFeedback(`Saved policy for ${pol.actionType}.`);
      await loadInbox();
    } catch (e: any) {
      setFeedback(e?.message || "Policy update failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] flex items-center gap-2">
            <ShieldAlert size={22} className="text-[#DFC488]" />
            Approvals & Exception Governance
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Owner & manager review queue with configurable thresholds and separation-of-duties enforcement.
          </p>
        </div>
        <GlassButton size="sm" variant="secondary" onClick={loadInbox} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin mr-1.5" : "mr-1.5"} />
          Refresh
        </GlassButton>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-xs">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-xl border border-[#DFC488]/30 bg-[#C5A059]/10 text-[#DFC488] text-xs">
          {feedback}
        </div>
      )}

      <GlassPanel className="p-5 space-y-3">
        <div className="font-semibold text-sm text-[var(--text-primary)]">
          Approval Inbox ({requests.length})
        </div>
        {requests.length === 0 ? (
          <p className="text-xs text-[var(--text-tertiary)]">No approval requests in queue.</p>
        ) : (
          <div className="space-y-2.5">
            {requests.map((req) => (
              <div
                key={req.id}
                className="p-3.5 rounded-xl border border-white/[0.08] bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <GlassBadge variant="gold">{req.actionType}</GlassBadge>
                    <GlassBadge
                      variant={
                        req.status === "EXECUTED" || req.status === "APPROVED"
                          ? "emerald"
                          : req.status === "REJECTED"
                          ? "coral"
                          : "neutral"
                      }
                    >
                      {req.status}
                    </GlassBadge>
                    <span className="font-semibold text-[var(--text-primary)]">{req.summary}</span>
                  </div>
                  <div className="text-[var(--text-secondary)]">
                    Reason: {req.reason} · Value: <span className="font-mono">{req.requestedValue}</span> ·
                    Requested by {req.requestedByName || req.requestedById} ({req.requestedByRole || "STAFF"})
                  </div>
                </div>
                {req.status === "PENDING" && canDecide && (
                  <div className="flex items-center gap-2 shrink-0">
                    <GlassButton
                      size="sm"
                      variant="primary"
                      disabled={busy}
                      onClick={() => handleDecision(req.id, "APPROVE")}
                    >
                      <CheckCircle2 size={13} className="mr-1" /> Approve & Execute
                    </GlassButton>
                    <GlassButton
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => handleDecision(req.id, "REJECT")}
                    >
                      <XCircle size={13} className="mr-1" /> Reject
                    </GlassButton>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassPanel>

      <GlassPanel className="p-5 space-y-3">
        <div className="font-semibold text-sm text-[var(--text-primary)] flex items-center gap-2">
          <SlidersHorizontal size={15} className="text-[#DFC488]" />
          Configurable Threshold Policies
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.08] text-[var(--text-tertiary)]">
              <tr>
                <th className="py-2 pr-3">Action Type</th>
                <th className="py-2 px-3">Enabled</th>
                <th className="py-2 px-3">Threshold Limit</th>
                <th className="py-2 px-3">Approver Roles</th>
                <th className="py-2 pl-3 text-right">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {policies.map((pol, idx) => (
                <tr key={pol.actionType}>
                  <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{pol.actionType}</td>
                  <td className="py-2 px-3">
                    <input
                      type="checkbox"
                      checked={Boolean(pol.isEnabled)}
                      disabled={!canManagePolicies}
                      onChange={(e) => {
                        const next = [...policies];
                        next[idx] = { ...pol, isEnabled: e.target.checked };
                        setPolicies(next);
                      }}
                    />
                  </td>
                  <td className="py-2 px-3">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={!canManagePolicies}
                      value={pol.thresholdValue}
                      onChange={(e) => {
                        const next = [...policies];
                        next[idx] = { ...pol, thresholdValue: e.target.value };
                        setPolicies(next);
                      }}
                      className="w-28 rounded bg-black/30 border border-white/[0.1] px-2 py-1 font-mono text-[var(--text-primary)]"
                    />
                  </td>
                  <td className="py-2 px-3 text-[var(--text-secondary)]">
                    {(pol.approverRoles || []).join(", ")}
                  </td>
                  <td className="py-2 pl-3 text-right">
                    {canManagePolicies && (
                      <GlassButton
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => handleSavePolicy(pol)}
                      >
                        Update
                      </GlassButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassPanel>
    </div>
  );
};
