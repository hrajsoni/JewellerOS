"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import { AppShell } from "../../components/layout/AppShell";
import { InvoicesRegistry } from "../../components/invoicing/InvoicesRegistry";
import { useShowroom } from "../../context/ShowroomContext";

const TaxInvoiceModal = dynamic(
  () => import("../../components/invoicing/TaxInvoiceModal").then((m) => m.TaxInvoiceModal),
  { ssr: false }
);
import { useRouter } from "next/navigation";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { GlassButton } from "../../components/glass/GlassButton";
import { GlassInput } from "../../components/glass/GlassInput";
import { GlassPanel } from "../../components/glass/GlassPanel";
import {
  neonApi,
  PageInfo,
  mergeCursorPageItems,
  createAsyncRequestState,
  reduceAsyncRequestState,
  executeWithRetryState,
} from "../../lib/neonApi";
import { AlertTriangle, ChevronDown, RefreshCw, Search, Receipt } from "lucide-react";

type StatusFilter = "all" | "paid" | "partial" | "pending";

function InvoicesContent() {
  const router = useRouter();
  const { activeTenant, activeBranchId, invoices: contextInvoices } = useShowroom();
  const [selectedInvoice, setSelectedInvoice] = useState<FinalizedInvoice | null>(null);

  const [serverQuery, setServerQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [pagedInvoices, setPagedInvoices] = useState<FinalizedInvoice[]>([]);
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const [fetchState, dispatchFetch] = React.useReducer(
    reduceAsyncRequestState<FinalizedInvoice[]>,
    undefined,
    () => createAsyncRequestState<FinalizedInvoice[]>(null)
  );

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(serverQuery.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [serverQuery]);

  const loadInvoicesPage = useCallback(
    async (options?: { cursor?: string | null; append?: boolean; isRetry?: boolean }) => {
      if (!activeTenant.id) return;
      const append = Boolean(options?.append && options?.cursor);

      if (!append) {
        abortRef.current?.abort();
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        abortRef.current = ctrl;

        const res = await executeWithRetryState<FinalizedInvoice[]>({
          isRetry: options?.isRetry,
          slowThresholdMs: 2500,
          signal: ctrl?.signal,
          onStateChange: (action) => dispatchFetch(action),
          fetcher: async (signal) => {
            const pageRes = await neonApi.fetchInvoicesPage({
              tenantId: activeTenant.id,
              branchId: activeBranchId,
              limit: 25,
              q: debouncedQuery || undefined,
              status: statusFilter === "all" ? undefined : statusFilter,
              signal,
            });
            if (!pageRes.ok) {
              return { ok: false, error: pageRes.error };
            }
            setPageInfo(pageRes.data.pageInfo);
            return { ok: true, data: pageRes.data.invoices || [] };
          },
        });

        if (res.ok) {
          setPagedInvoices(res.data);
        }
        return;
      }

      setLoadingMore(true);
      try {
        const pageRes = await neonApi.fetchInvoicesPage({
          tenantId: activeTenant.id,
          branchId: activeBranchId,
          cursor: options?.cursor,
          limit: 25,
          q: debouncedQuery || undefined,
          status: statusFilter === "all" ? undefined : statusFilter,
        });
        if (pageRes.ok) {
          setPageInfo(pageRes.data.pageInfo);
          setPagedInvoices((prev) =>
            mergeCursorPageItems(prev, pageRes.data.invoices || [], false)
          );
        }
      } finally {
        setLoadingMore(false);
      }
    },
    [activeTenant.id, activeBranchId, debouncedQuery, statusFilter]
  );

  useEffect(() => {
    void loadInvoicesPage();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadInvoicesPage]);

  // Merge any freshly created local/confirmed context invoices on the unfiltered first view
  const displayedInvoices =
    !debouncedQuery && statusFilter === "all" && contextInvoices.length > 0
      ? mergeCursorPageItems(contextInvoices, pagedInvoices, false)
      : pagedInvoices;

  const isEmpty = !fetchState.loading && !fetchState.error && displayedInvoices.length === 0;

  return (
    <div className="space-y-4">
      {/* Server-side Search, Status Filter & Pagination Controls */}
      <GlassPanel className="p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex-1 max-w-md">
          <GlassInput
            placeholder="Server search by Bill No, Customer, or Phone..."
            prefixSymbol={<Search size={14} />}
            value={serverQuery}
            onChange={(e) => setServerQuery(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["all", "paid", "partial", "pending"] as StatusFilter[]).map((status) => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border transition-colors ${
                statusFilter === status
                  ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold-border)] text-[var(--accent-gold-text)]"
                  : "bg-[var(--surface-secondary)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {status}
            </button>
          ))}

          <GlassButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} className={fetchState.loading ? "animate-spin" : ""} />}
            onClick={() => void loadInvoicesPage({ isRetry: true })}
            disabled={fetchState.loading}
          >
            Refresh
          </GlassButton>
        </div>
      </GlassPanel>

      {/* Error & Retry State */}
      {fetchState.error && (
        <GlassPanel className="p-4 border-[var(--accent-coral-border)] bg-[var(--accent-coral-soft)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={16} className="text-[var(--accent-coral)] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[var(--accent-coral)]">
                Failed to load invoices from server
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                {fetchState.error}
              </p>
            </div>
          </div>
          <GlassButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} />}
            onClick={() => void loadInvoicesPage({ isRetry: true })}
          >
            Retry
          </GlassButton>
        </GlassPanel>
      )}

      {/* Loading Indicator */}
      {fetchState.loading && (
        <GlassPanel className="p-4 flex items-center gap-3 text-xs text-[var(--text-secondary)]">
          <div className="w-4 h-4 rounded-full border-2 border-[var(--accent-gold)] border-t-transparent animate-spin shrink-0" />
          <span>
            {fetchState.slow
              ? "Slow network detected — still fetching paginated invoices from cloud..."
              : "Loading paginated showroom invoices..."}
          </span>
        </GlassPanel>
      )}

      {/* Empty State */}
      {isEmpty ? (
        <GlassPanel className="p-8 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-[var(--surface-secondary)] border border-[var(--border-subtle)] flex items-center justify-center mx-auto text-[var(--text-tertiary)]">
            <Receipt size={18} />
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {debouncedQuery || statusFilter !== "all"
                ? "No matching invoices found on server"
                : "No invoices recorded yet"}
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              {debouncedQuery || statusFilter !== "all"
                ? "Try clearing your search query or switching the settlement status filter."
                : "Create your first counter tax bill from the POS terminal."}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            {(debouncedQuery || statusFilter !== "all") && (
              <GlassButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setServerQuery("");
                  setDebouncedQuery("");
                  setStatusFilter("all");
                }}
              >
                Clear Filters
              </GlassButton>
            )}
            <GlassButton
              variant="primary"
              size="sm"
              onClick={() => router.push("/pos")}
            >
              New Counter Bill
            </GlassButton>
          </div>
        </GlassPanel>
      ) : (
        <>
          <InvoicesRegistry
            invoices={displayedInvoices}
            onSelectInvoice={(inv) => setSelectedInvoice(inv)}
            onCreateNewBill={() => router.push("/pos")}
          />

          {/* Cursor Pagination Footer */}
          {pageInfo && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1 pt-1">
              <span className="text-xs text-[var(--text-secondary)]">
                Showing <strong className="text-[var(--text-primary)]">{displayedInvoices.length}</strong>{" "}
                of <strong className="text-[var(--text-primary)]">{pageInfo.totalCount}</strong>{" "}
                server invoices
              </span>

              {pageInfo.hasMore && pageInfo.nextCursor && (
                <GlassButton
                  variant="secondary"
                  size="sm"
                  icon={<ChevronDown size={14} />}
                  onClick={() =>
                    void loadInvoicesPage({
                      cursor: pageInfo.nextCursor,
                      append: true,
                    })
                  }
                  disabled={loadingMore}
                >
                  {loadingMore ? "Loading Next Page..." : "Load More Invoices"}
                </GlassButton>
              )}
            </div>
          )}
        </>
      )}

      {selectedInvoice && (
        <TaxInvoiceModal
          isOpen={!!selectedInvoice}
          onClose={() => setSelectedInvoice(null)}
          invoice={selectedInvoice}
          shopDetails={{
            name: activeTenant.businessName,
            address: activeTenant.address,
            phone: activeTenant.phone,
            gstin: activeTenant.gstin,
          }}
        />
      )}
    </div>
  );
}

export default function InvoicesPage() {
  return (
    <AppShell>
      <InvoicesContent />
    </AppShell>
  );
}
