"use client";

import React, { useState, useEffect, useRef } from "react";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassButton } from "../glass/GlassButton";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassBadge } from "../glass/GlassBadge";
import {
  StockAuditSession,
  StockItem,
  JewelleryCategory,
} from "../../modules/inventory/types";
import {
  getUniqueTrayLocations,
  startStockAudit,
  scanBarcodeInAudit,
  reconcileStockAudit,
} from "../../modules/inventory/store";
import { useAuth } from "../../modules/auth/AuthContext";
import {
  Barcode,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  ShieldCheck,
  Clock,
  Download,
  Send,
  FileCheck2,
} from "lucide-react";

interface StockAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStockUpdated: (newStock: StockItem[]) => void;
}

interface ServerAuditScanRow {
  id: string;
  stockItemId?: string | null;
  barcode: string;
  sku?: string | null;
  title: string;
  trayLocation?: string | null;
  isBulkLot?: boolean;
  expectedNetWeight: number | string;
  expectedPieces: number;
  measuredNetWeight?: number | string | null;
  measuredPieces?: number | null;
  weightVariance: number | string;
  scanCount: number;
  scanResult:
    | "PENDING"
    | "FOUND"
    | "MISSING"
    | "UNEXPECTED"
    | "DUPLICATE_SCAN"
    | "BULK_VARIANCE"
    | "SOLD_DURING_AUDIT"
    | "TRANSFERRED_DURING_AUDIT";
  adjustmentApproved?: boolean;
  resolutionNote?: string | null;
}

interface ServerAuditSession {
  id: string;
  auditNumber: string;
  trayLocation: string;
  category?: string | null;
  status: "IN_PROGRESS" | "PENDING_REVIEW" | "APPROVED" | "CANCELLED";
  expectedCount: number;
  scannedCount: number;
  missingCount: number;
  unexpectedCount: number;
  expectedTotalNetGrams: number | string;
  measuredTotalNetGrams: number | string;
  netVarianceGrams: number | string;
  startedByName?: string | null;
  reconciliationGlVoucher?: string | null;
  items: ServerAuditScanRow[];
}

export const StockAuditModal: React.FC<StockAuditModalProps> = ({
  isOpen,
  onClose,
  onStockUpdated,
}) => {
  const { user } = useAuth();
  const [trays, setTrays] = useState<string[]>([]);
  const [selectedTray, setSelectedTray] = useState<string>("ALL");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [serverSession, setServerSession] = useState<ServerAuditSession | null>(null);
  const [recentSessions, setRecentSessions] = useState<ServerAuditSession[]>([]);
  const [offlineSession, setOfflineSession] = useState<StockAuditSession | null>(null);
  const [scanInput, setScanInput] = useState<string>("");
  const [measuredWeightInput, setMeasuredWeightInput] = useState<string>("");
  const [measuredPiecesInput, setMeasuredPiecesInput] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [lastScannedFeedback, setLastScannedFeedback] = useState<{
    message: string;
    type: "success" | "warning" | "error";
  } | null>(null);

  const barcodeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTrays(getUniqueTrayLocations(user?.businessId));
    setServerSession(null);
    setOfflineSession(null);
    setLastScannedFeedback(null);
    setMeasuredWeightInput("");
    setMeasuredPiecesInput("");

    fetch("/api/stock/audit")
      .then((r) => r.json())
      .then((data) => {
        if (data?.success && Array.isArray(data.sessions)) {
          setRecentSessions(data.sessions.slice(0, 5));
        }
      })
      .catch(() => {});
  }, [isOpen, user?.businessId]);

  useEffect(() => {
    const active =
      serverSession?.status === "IN_PROGRESS" || offlineSession?.status === "in_progress";
    if (active) {
      barcodeInputRef.current?.focus();
    }
  }, [serverSession, offlineSession]);

  if (!isOpen) return null;

  const canApprove =
    user?.role === "OWNER" || user?.role === "ADMIN" || user?.role === "MANAGER";

  const handleStartAudit = async () => {
    setBusy(true);
    setLastScannedFeedback(null);
    try {
      const res = await fetch("/api/stock/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          trayLocation: selectedTray,
          category: selectedCategory,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Failed to start server audit session");
      }
      setServerSession(json.session);
      setLastScannedFeedback({
        message: `Audit ${json.session.auditNumber} started (${json.session.expectedCount} expected items locked in immutable snapshot).`,
        type: "success",
      });
    } catch {
      const newSession = startStockAudit(
        selectedTray,
        selectedCategory,
        user?.fullName || "Showroom Operator",
        user?.businessId
      );
      setOfflineSession(newSession);
      setLastScannedFeedback({
        message: `Offline local audit started for ${selectedTray} (${newSession.expectedCount} items expected).`,
        type: "warning",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanInput.trim();
    if (!code) return;

    if (serverSession) {
      setBusy(true);
      try {
        const res = await fetch("/api/stock/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "scan",
            sessionId: serverSession.id,
            barcode: code,
            ...(measuredWeightInput ? { measuredNetWeight: Number(measuredWeightInput) } : {}),
            ...(measuredPiecesInput ? { measuredPieces: Number(measuredPiecesInput) } : {}),
          }),
        });
        const json = await res.json();
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || "Scan failed");
        }
        setServerSession(json.session);
        setScanInput("");
        setMeasuredWeightInput("");
        setMeasuredPiecesInput("");

        if (json.isDuplicate) {
          setLastScannedFeedback({
            message: `Duplicate scan flagged: ${code} was already counted.`,
            type: "warning",
          });
        } else if (json.isUnexpected) {
          setLastScannedFeedback({
            message: `Unexpected/surplus barcode detected: ${code}.`,
            type: "warning",
          });
        } else if (json.outcomeTag === "BULK_VARIANCE") {
          setLastScannedFeedback({
            message: `Bulk weight variance detected on ${code} (${Number(
              json.scanItem?.weightVariance || 0
            ).toFixed(3)}g).`,
            type: "warning",
          });
        } else if (
          json.outcomeTag === "SOLD_DURING_AUDIT" ||
          json.outcomeTag === "TRANSFERRED_DURING_AUDIT"
        ) {
          setLastScannedFeedback({
            message: `${code} marked ${json.outcomeTag.replaceAll("_", " ")} (concurrent movement preserved).`,
            type: "success",
          });
        } else {
          setLastScannedFeedback({
            message: `Verified: ${json.scanItem?.title} (${Number(
              json.scanItem?.measuredNetWeight ?? json.scanItem?.expectedNetWeight ?? 0
            ).toFixed(3)}g)`,
            type: "success",
          });
        }
      } catch (err: any) {
        setLastScannedFeedback({
          message: err?.message || "Failed to record audit scan.",
          type: "error",
        });
      } finally {
        setBusy(false);
      }
      return;
    }

    if (offlineSession) {
      const res = scanBarcodeInAudit(offlineSession, code);
      setOfflineSession(res.updatedSession);
      setScanInput("");
      setLastScannedFeedback({
        message: res.isAlreadyScanned
          ? `Already scanned: ${res.matchedItem?.barcode}`
          : res.isSurplus
          ? `Surplus item: ${code}`
          : `Verified: ${res.matchedItem?.name}`,
        type: res.isAlreadyScanned || res.isSurplus ? "warning" : "success",
      });
    }
  };

  const handleSubmitForReview = async () => {
    if (!serverSession) return;
    setBusy(true);
    try {
      const res = await fetch("/api/stock/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit",
          sessionId: serverSession.id,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Submit failed");
      setServerSession(json.session);
      setLastScannedFeedback({
        message: `Audit submitted for Owner/Manager approval (${json.session.missingCount} missing, ${json.session.unexpectedCount} unexpected).`,
        type: "success",
      });
    } catch (err: any) {
      setLastScannedFeedback({
        message: err?.message || "Failed to submit audit for review.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleApproveServerAudit = async (missingAction: "flag_missing" | "keep_unchanged") => {
    if (!serverSession) return;
    setBusy(true);
    try {
      const res = await fetch("/api/stock/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          sessionId: serverSession.id,
          missingAction,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || "Approval failed");
      setServerSession(json.session);

      // Refresh stock list in parent if available
      try {
        const stockRes = await fetch("/api/stock?limit=100");
        const stockJson = await stockRes.json();
        if (stockJson?.items) onStockUpdated(stockJson.items);
      } catch {}

      setLastScannedFeedback({
        message:
          missingAction === "flag_missing"
            ? `Approved & Reconciled (${json.adjustedItems?.length || 0} stock & metal custody adjustments posted${
                json.glVoucher ? `, GL ${json.glVoucher}` : ""
              }).`
            : "Approved with records preserved unchanged.",
        type: "success",
      });
    } catch (err: any) {
      setLastScannedFeedback({
        message: err?.message || "Audit approval blocked.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOfflineReconcile = (missingAction: "flag_missing" | "keep_unchanged") => {
    if (!offlineSession) return;
    const res = reconcileStockAudit(
      offlineSession,
      missingAction,
      {
        id: user?.id || "operator",
        fullName: user?.fullName || "Staff",
        role: user?.role || "OWNER",
      },
      user?.businessId
    );
    setOfflineSession(res.reconciledSession);
    onStockUpdated(res.updatedStock);
    setLastScannedFeedback({
      message:
        missingAction === "flag_missing"
          ? `Offline audit finalized: ${offlineSession.missingCount} missing items flagged.`
          : `Offline audit completed: records unchanged.`,
      type: "success",
    });
  };

  const CATEGORIES: JewelleryCategory[] = [
    "Chains",
    "Bangles & Kadas",
    "Rings",
    "Necklaces & Sets",
    "Earrings & Jhumkas",
    "Mangalsutras",
    "Pendants",
    "Coins & Bullion",
    "Silver Articles & Payal",
    "Other",
  ];

  const renderBadge = (scanResult: ServerAuditScanRow["scanResult"]) => {
    switch (scanResult) {
      case "FOUND":
        return <GlassBadge variant="emerald">Found</GlassBadge>;
      case "DUPLICATE_SCAN":
        return <GlassBadge variant="gold">Duplicate</GlassBadge>;
      case "BULK_VARIANCE":
        return <GlassBadge variant="gold">Weight Variance</GlassBadge>;
      case "SOLD_DURING_AUDIT":
        return <GlassBadge variant="gold">Sold During Audit</GlassBadge>;
      case "TRANSFERRED_DURING_AUDIT":
        return <GlassBadge variant="gold">Moved During Audit</GlassBadge>;
      case "UNEXPECTED":
        return <GlassBadge variant="coral">Unexpected</GlassBadge>;
      case "MISSING":
        return <GlassBadge variant="coral">Missing</GlassBadge>;
      default:
        return (
          <GlassBadge variant="neutral">
            <Clock size={11} className="mr-1 inline" /> Pending
          </GlassBadge>
        );
    }
  };

  return (
    <GlassDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Physical Stock Audit & Custody Reconciliation"
      description="Capture immutable tray snapshots, scan barcodes & bulk lot weights, review discrepancies, and post approved GL/custody adjustments."
      maxWidth="xl"
    >
      <div className="space-y-5">
        {!serverSession && !offlineSession && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <GlassSelect
                label="Select Tray / Display Showcase"
                value={selectedTray}
                onChange={(val) => setSelectedTray(val)}
                options={[
                  { value: "ALL", label: "Showroom All Trays & Vaults", badge: "All" },
                  ...trays.map((t) => ({ value: t, label: t })),
                ]}
              />

              <GlassSelect
                label="Category Filter"
                value={selectedCategory}
                onChange={(val) => setSelectedCategory(val)}
                options={[
                  { value: "ALL", label: "All Categories", badge: "All" },
                  ...CATEGORIES.map((c) => ({ value: c, label: c })),
                ]}
              />
            </div>

            <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06] flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
                <ShieldCheck size={16} className="text-[#DFC488]" />
                <span>
                  Audit Mode: <strong className="text-[var(--text-primary)]">Server Snapshot + Blind Scan</strong>.
                  Auditor: {user?.fullName} ({user?.role})
                </span>
              </div>
              <GlassButton variant="primary" size="md" disabled={busy} onClick={handleStartAudit}>
                {busy ? "Creating Snapshot..." : "Start Stock Audit"}
              </GlassButton>
            </div>

            {recentSessions.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider font-semibold text-[var(--text-tertiary)]">
                  Recent Audit Sessions
                </div>
                <div className="space-y-1.5">
                  {recentSessions.map((rs) => (
                    <div
                      key={rs.id}
                      className="flex items-center justify-between p-2.5 rounded-lg border border-white/[0.08] bg-white/[0.02] text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          {rs.auditNumber}
                        </span>
                        <span className="ml-2 text-[var(--text-secondary)]">
                          {rs.trayLocation} · {rs.scannedCount}/{rs.expectedCount} found
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <GlassBadge
                          variant={
                            rs.status === "APPROVED"
                              ? "emerald"
                              : rs.status === "PENDING_REVIEW"
                              ? "gold"
                              : "neutral"
                          }
                        >
                          {rs.status}
                        </GlassBadge>
                        <GlassButton
                          size="sm"
                          variant="ghost"
                          onClick={() => setServerSession(rs)}
                        >
                          Open
                        </GlassButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {serverSession && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-sm text-[var(--text-primary)]">
                  {serverSession.auditNumber}
                </span>
                <GlassBadge
                  variant={
                    serverSession.status === "APPROVED"
                      ? "emerald"
                      : serverSession.status === "PENDING_REVIEW"
                      ? "gold"
                      : "silver"
                  }
                >
                  {serverSession.status}
                </GlassBadge>
                <span className="text-[var(--text-tertiary)]">
                  Expected: {Number(serverSession.expectedTotalNetGrams).toFixed(3)}g · Counted:{" "}
                  {Number(serverSession.measuredTotalNetGrams).toFixed(3)}g · Variance:{" "}
                  <strong
                    className={
                      Number(serverSession.netVarianceGrams) === 0
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }
                  >
                    {Number(serverSession.netVarianceGrams).toFixed(3)}g
                  </strong>
                </span>
              </div>
              <a
                href={`/api/stock/audit?sessionId=${encodeURIComponent(serverSession.id)}&format=csv`}
                className="inline-flex items-center gap-1.5 text-xs text-[#DFC488] hover:underline"
              >
                <Download size={13} /> Export Discrepancy CSV
              </a>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] text-center">
                <div className="text-[10px] uppercase font-semibold text-[var(--text-tertiary)]">
                  Expected Pieces
                </div>
                <div className="text-xl font-bold font-mono text-[var(--text-primary)] mt-0.5">
                  {serverSession.expectedCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-center">
                <div className="text-[10px] uppercase font-semibold text-emerald-400">
                  Verified
                </div>
                <div className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
                  {serverSession.scannedCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-center">
                <div className="text-[10px] uppercase font-semibold text-amber-400">
                  Unscanned / Missing
                </div>
                <div className="text-xl font-bold font-mono text-amber-400 mt-0.5">
                  {serverSession.missingCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-center">
                <div className="text-[10px] uppercase font-semibold text-purple-400">
                  Unexpected / Surplus
                </div>
                <div className="text-xl font-bold font-mono text-purple-400 mt-0.5">
                  {serverSession.unexpectedCount}
                </div>
              </div>
            </div>

            {serverSession.status === "IN_PROGRESS" && (
              <form onSubmit={handleScanSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-2">
                <div className="relative md:col-span-6">
                  <input
                    ref={barcodeInputRef}
                    type="text"
                    placeholder="Scan barcode tag or type SKU..."
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    className="w-full bg-black/60 border-2 border-[#C5A059] rounded-xl px-4 py-2.5 text-sm font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none"
                    autoFocus
                  />
                  <Barcode size={16} className="absolute right-3 top-3 text-[#DFC488] opacity-80" />
                </div>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  placeholder="Measured Net g (bulk)"
                  value={measuredWeightInput}
                  onChange={(e) => setMeasuredWeightInput(e.target.value)}
                  className="md:col-span-3 bg-white/[0.04] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                />
                <input
                  type="number"
                  step="1"
                  min="0"
                  placeholder="Pieces"
                  value={measuredPiecesInput}
                  onChange={(e) => setMeasuredPiecesInput(e.target.value)}
                  className="md:col-span-1 bg-white/[0.04] border border-white/[0.12] rounded-xl px-2 py-2 text-xs font-mono text-[var(--text-primary)]"
                />
                <GlassButton
                  variant="primary"
                  size="md"
                  type="submit"
                  disabled={busy}
                  className="md:col-span-2"
                >
                  Verify
                </GlassButton>
              </form>
            )}

            {lastScannedFeedback && (
              <div
                className={`p-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                  lastScannedFeedback.type === "success"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                    : lastScannedFeedback.type === "warning"
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
                    : "bg-red-500/10 border-red-500/30 text-red-400"
                }`}
              >
                {lastScannedFeedback.type === "success" ? (
                  <CheckCircle2 size={15} className="shrink-0" />
                ) : (
                  <AlertTriangle size={15} className="shrink-0" />
                )}
                <span>{lastScannedFeedback.message}</span>
              </div>
            )}

            <div className="border border-white/[0.08] rounded-xl overflow-hidden max-h-[260px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.04] text-[var(--text-secondary)] border-b border-white/[0.08] sticky top-0">
                  <tr>
                    <th className="p-2.5">Result</th>
                    <th className="p-2.5">Barcode / SKU</th>
                    <th className="p-2.5">Ornament</th>
                    <th className="p-2.5 text-right">Exp / Meas Net</th>
                    <th className="p-2.5 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {serverSession.items.map((item) => (
                    <tr key={item.id} className="hover:bg-white/[0.02]">
                      <td className="p-2.5">{renderBadge(item.scanResult)}</td>
                      <td className="p-2.5 font-mono text-[var(--text-primary)]">
                        <div>{item.barcode}</div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">
                          {item.sku || item.trayLocation}
                        </div>
                      </td>
                      <td className="p-2.5 text-[var(--text-secondary)]">
                        <div>{item.title}</div>
                        {item.resolutionNote && (
                          <div className="text-[10px] text-[var(--text-tertiary)]">
                            {item.resolutionNote}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 text-right font-mono text-[var(--text-primary)]">
                        {Number(item.expectedNetWeight).toFixed(3)}g /{" "}
                        {item.measuredNetWeight !== null && item.measuredNetWeight !== undefined
                          ? `${Number(item.measuredNetWeight).toFixed(3)}g`
                          : "—"}
                      </td>
                      <td className="p-2.5 text-right font-mono text-amber-400">
                        {Number(item.weightVariance).toFixed(3)}g
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
              <GlassButton
                variant="ghost"
                size="sm"
                onClick={() => setServerSession(null)}
              >
                <RotateCcw size={14} className="mr-1.5" /> Back / New Audit
              </GlassButton>

              <div className="flex flex-wrap items-center gap-2">
                {serverSession.status === "IN_PROGRESS" && (
                  <GlassButton
                    variant="primary"
                    size="sm"
                    disabled={busy}
                    onClick={handleSubmitForReview}
                  >
                    <Send size={13} className="mr-1.5" /> Submit Count for Review
                  </GlassButton>
                )}

                {serverSession.status === "PENDING_REVIEW" && canApprove && (
                  <>
                    <GlassButton
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleApproveServerAudit("keep_unchanged")}
                    >
                      Approve (No Adjustment)
                    </GlassButton>
                    <GlassButton
                      variant="primary"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleApproveServerAudit("flag_missing")}
                    >
                      <FileCheck2 size={13} className="mr-1.5" /> Approve & Reconcile Discrepancies
                    </GlassButton>
                  </>
                )}

                {serverSession.status === "PENDING_REVIEW" && !canApprove && (
                  <span className="text-xs text-amber-400">
                    Waiting for Owner / Manager review to approve adjustments.
                  </span>
                )}

                {serverSession.status === "APPROVED" && (
                  <GlassButton variant="primary" size="sm" onClick={onClose}>
                    Done & Close Audit
                  </GlassButton>
                )}
              </div>
            </div>
          </div>
        )}

        {offlineSession && (
          <div className="space-y-4">
            <form onSubmit={handleScanSubmit} className="flex gap-2">
              <input
                ref={barcodeInputRef}
                type="text"
                placeholder="Offline scan barcode or SKU..."
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                className="flex-1 bg-black/60 border-2 border-[#C5A059] rounded-xl px-4 py-2.5 text-sm font-mono text-[var(--text-primary)]"
                autoFocus
              />
              <GlassButton variant="primary" size="md" type="submit">
                Verify
              </GlassButton>
            </form>
            <div className="flex justify-between">
              <GlassButton variant="ghost" size="sm" onClick={() => setOfflineSession(null)}>
                Reset
              </GlassButton>
              <GlassButton
                variant="primary"
                size="sm"
                onClick={() => handleOfflineReconcile("flag_missing")}
              >
                Finalize Offline Audit ({offlineSession.missingCount} missing)
              </GlassButton>
            </div>
          </div>
        )}
      </div>
    </GlassDialog>
  );
};
