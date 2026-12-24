"use client";

import React, { useState, useEffect, useCallback } from "react";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassButton } from "../glass/GlassButton";
import {
  getOutboxItems,
  getOfflineInvoices,
  processOutbox,
  retryOutboxMutation,
  discardOutboxMutation,
  clearBusinessOfflineData,
} from "../../lib/offline/syncManager";
import type { LocalSyncOutboxItem, LocalOfflineInvoice } from "../../lib/offline/db";
import { formatINR } from "../../lib/formatters";
import {
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Trash2,
  WifiOff,
  ShieldAlert,
} from "lucide-react";

export interface SyncConsoleModalProps {
  isOpen: boolean;
  onClose: () => void;
  businessId: string;
  businessName: string;
  onSyncCompleted?: () => void;
}

export const SyncConsoleModal: React.FC<SyncConsoleModalProps> = ({
  isOpen,
  onClose,
  businessId,
  businessName,
  onSyncCompleted,
}) => {
  const [outboxItems, setOutboxItems] = useState<LocalSyncOutboxItem[]>([]);
  const [offlineInvoices, setOfflineInvoices] = useState<LocalOfflineInvoice[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadLocalRecords = useCallback(async () => {
    if (!businessId) return;
    const [items, invs] = await Promise.all([
      getOutboxItems(undefined, undefined, businessId),
      getOfflineInvoices(undefined, undefined, businessId),
    ]);
    setOutboxItems(items);
    setOfflineInvoices(invs);
  }, [businessId]);

  useEffect(() => {
    if (isOpen) {
      setStatusMessage(null);
      void loadLocalRecords();
    }
  }, [isOpen, loadLocalRecords]);

  const handleSyncAll = async () => {
    setIsSyncing(true);
    setStatusMessage(null);
    try {
      const res = await processOutbox({ businessId, force: true });
      await loadLocalRecords();
      if (res.authExpired) {
        setStatusMessage(res.error || "Session expired. Please sign in again to sync.");
      } else if (res.syncedCount > 0) {
        setStatusMessage(`Synced ${res.syncedCount} queued transaction(s) cleanly.`);
        onSyncCompleted?.();
      } else if (res.error) {
        setStatusMessage(res.error);
      } else if (res.processedCount === 0) {
        setStatusMessage("No pending queued items require syncing.");
      } else {
        setStatusMessage("Checked outbox items. Review any flagged conflicts or failures below.");
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRetryItem = async (id: string) => {
    const ok = await retryOutboxMutation(id, businessId);
    if (!ok) {
      setStatusMessage("This entry cannot be retried automatically (check conflict or payload integrity).");
      return;
    }
    await handleSyncAll();
  };

  const handleDiscardItem = async (id: string) => {
    await discardOutboxMutation(id, businessId);
    await loadLocalRecords();
    onSyncCompleted?.();
    setStatusMessage("Removed local conflicting/discarded draft from offline queue.");
  };

  const handleClearAllOffline = async () => {
    const unsyncedCount = outboxItems.filter((i) => i.status !== "SYNCED").length;
    if (
      unsyncedCount > 0 &&
      typeof window !== "undefined" &&
      !window.confirm(
        `${unsyncedCount} queued/conflicted offline invoice(s) for ${businessName} have NOT synced to the server yet. Clearing local offline storage will permanently lose unsynced drafts. Continue?`
      )
    ) {
      return;
    }
    await clearBusinessOfflineData(businessId);
    await loadLocalRecords();
    onSyncCompleted?.();
    setStatusMessage(`Cleared offline cache for ${businessName}.`);
  };

  const invoiceByKey = new Map<string, LocalOfflineInvoice>();
  for (const inv of offlineInvoices) {
    if (inv.idempotencyKey) invoiceByKey.set(inv.idempotencyKey, inv);
  }

  const attentionCount = outboxItems.filter((i) => i.status !== "SYNCED").length;

  return (
    <GlassDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Offline Sync & Conflict Console"
      description={`Local outbox queue partitioned strictly for ${businessName}`}
      maxWidth="lg"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
          <div className="text-xs text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text-primary)]">{outboxItems.length}</span>{" "}
            total local record(s) ·{" "}
            <span className={attentionCount > 0 ? "text-amber-500 font-semibold" : "text-emerald-500 font-semibold"}>
              {attentionCount} needing sync/attention
            </span>
          </div>
          <div className="flex items-center gap-2">
            <GlassButton
              variant="secondary"
              size="sm"
              onClick={handleClearAllOffline}
              icon={<Trash2 size={13} />}
            >
              Clear Showroom Cache
            </GlassButton>
            <GlassButton
              variant="primary"
              size="sm"
              onClick={handleSyncAll}
              loading={isSyncing}
              icon={<RefreshCw size={13} />}
            >
              Sync Queue Now
            </GlassButton>
          </div>
        </div>

        {statusMessage && (
          <div className="px-3 py-2 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]">
            {statusMessage}
          </div>
        )}

        {outboxItems.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-xs text-[var(--text-secondary)]">
            <CheckCircle2 size={24} className="mx-auto text-emerald-500" />
            <p className="font-semibold text-[var(--text-primary)]">All Local Transactions Synced</p>
            <p>No offline bills or pending conflicts exist for this showroom.</p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
            {outboxItems.map((item) => {
              let parsed: any = {};
              try {
                parsed = JSON.parse(item.payloadJson);
              } catch {
                parsed = {};
              }
              const linkedInv = invoiceByKey.get(item.idempotencyKey);
              const provisionalNo = linkedInv?.provisionalNumber || parsed?.provisionalNumber || "PROV-LOCAL";
              const officialNo = linkedInv?.officialInvoiceNumber || parsed?.officialInvoiceNumber;
              const grandTotal = Number(linkedInv?.grandTotal || parsed?.grandTotal || 0);

              const badgeStyle =
                item.status === "SYNCED"
                  ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                  : item.status === "CONFLICT"
                  ? "bg-red-500/15 text-red-500 border-red-500/30"
                  : item.status === "AUTH_EXPIRED"
                  ? "bg-amber-500/15 text-amber-500 border-amber-500/30"
                  : item.status === "FAILED"
                  ? "bg-red-500/10 text-red-400 border-red-500/25"
                  : "bg-sky-500/15 text-sky-400 border-sky-500/30";

              return (
                <div
                  key={item.id}
                  className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-secondary)]/70 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[var(--text-primary)]">
                          {officialNo ? `${provisionalNo} → ${officialNo}` : provisionalNo}
                        </span>
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${badgeStyle}`}>
                          {item.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {linkedInv?.customerName || parsed?.customerName || "Walk-in Customer"} ·{" "}
                        <span className="font-mono font-semibold">{formatINR(grandTotal)}</span> · Attempts:{" "}
                        {item.attempts}
                      </p>
                      <p className="text-[10px] font-mono text-[var(--text-tertiary)] truncate">
                        Key: {item.idempotencyKey}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(item.status === "FAILED" || item.status === "AUTH_EXPIRED" || item.status === "QUEUED") && (
                        <GlassButton
                          variant="secondary"
                          size="sm"
                          onClick={() => handleRetryItem(item.id)}
                          icon={<Clock size={12} />}
                        >
                          Retry
                        </GlassButton>
                      )}
                      {item.status !== "SYNCED" && (
                        <GlassButton
                          variant="ghost"
                          size="sm"
                          className="text-red-400 hover:bg-red-500/10"
                          onClick={() => handleDiscardItem(item.id)}
                          icon={<Trash2 size={12} />}
                        >
                          Discard
                        </GlassButton>
                      )}
                    </div>
                  </div>

                  {item.lastError && (
                    <div className="flex items-start gap-1.5 text-[11px] px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400">
                      {item.status === "AUTH_EXPIRED" ? (
                        <ShieldAlert size={13} className="shrink-0 mt-0.5" />
                      ) : item.status === "QUEUED" ? (
                        <WifiOff size={13} className="shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      )}
                      <span>{item.lastError}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </GlassDialog>
  );
};
