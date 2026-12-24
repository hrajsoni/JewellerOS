"use client";

import React, { useEffect, useState } from "react";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { Share2, Trash2, ExternalLink } from "lucide-react";

export const ShareCataloguePanel: React.FC = () => {
  const [catalogues, setCatalogues] = useState<any[]>([]);
  const [enquiries, setEnquiries] = useState<any[]>([]);
  const [stockOptions, setStockOptions] = useState<any[]>([]);
  const [title, setTitle] = useState("Bridal & Festive Collection");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showPrices, setShowPrices] = useState(true);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [shareRes, stkRes] = await Promise.all([
        fetch("/api/catalogue/share"),
        fetch("/api/stock?limit=30"),
      ]);
      const shareJson = await shareRes.json();
      const stkJson = await stkRes.json();
      if (shareJson?.success) {
        setCatalogues(shareJson.catalogues || []);
        setEnquiries(shareJson.enquiries || []);
      }
      if (stkJson?.items) {
        setStockOptions(stkJson.items);
      }
    } catch {}
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setFeedback(null);
    try {
      const res = await fetch("/api/catalogue/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          title,
          itemIds: selectedIds,
          showPrices,
          showAvailability: true,
          expiresInDays: 14,
        }),
      });
      const j = await res.json();
      if (!res.ok || !j?.success) throw new Error(j?.error || "Share failed");
      const url = `${window.location.origin}/catalogue/share/${j.shareToken}`;
      setCreatedUrl(url);
      setFeedback("Shareable customer catalogue link generated cleanly (costs & margins redacted).");
      await loadData();
    } catch (err: any) {
      setFeedback(err?.message || "Could not create share link.");
    }
  };

  const handleRevoke = async (catalogueId: string) => {
    await fetch("/api/catalogue/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke", catalogueId }),
    });
    await loadData();
  };

  return (
    <GlassPanel className="p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="font-semibold text-sm flex items-center gap-2 text-[var(--text-primary)]">
          <Share2 size={16} className="text-[#DFC488]" />
          Shareable Digital Catalogue Links (WhatsApp Ready)
        </div>
        <span className="text-xs text-[var(--text-tertiary)]">
          {enquiries.length} customer enquiries
        </span>
      </div>

      <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Collection Title"
          className="rounded-xl bg-black/30 border border-white/[0.1] px-3 py-2 text-[var(--text-primary)]"
        />
        <label className="flex items-center gap-2 text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={showPrices}
            onChange={(e) => setShowPrices(e.target.checked)}
          />
          Show Estimated Retail Price (Costs Always Redacted)
        </label>
        <GlassButton type="submit" size="sm" variant="primary" disabled={selectedIds.length === 0}>
          Generate Share Link ({selectedIds.length} selected)
        </GlassButton>
      </form>

      {stockOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
          {stockOptions.slice(0, 15).map((s) => {
            const picked = selectedIds.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() =>
                  setSelectedIds((prev) =>
                    picked ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                  )
                }
                className={`px-2.5 py-1 rounded-lg border text-[11px] ${
                  picked
                    ? "border-[#DFC488] bg-[#C5A059]/20 text-[#DFC488]"
                    : "border-white/[0.08] text-[var(--text-secondary)]"
                }`}
              >
                {s.title} ({Number(s.netWeight).toFixed(2)}g)
              </button>
            );
          })}
        </div>
      )}

      {createdUrl && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs flex items-center justify-between gap-2">
          <span className="font-mono text-emerald-300 truncate">{createdUrl}</span>
          <a
            href={createdUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-emerald-200 underline shrink-0"
          >
            Preview <ExternalLink size={12} />
          </a>
        </div>
      )}
      {feedback && !createdUrl && <div className="text-xs text-[#DFC488]">{feedback}</div>}

      {catalogues.length > 0 && (
        <div className="space-y-1.5 text-xs">
          {catalogues.slice(0, 5).map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between p-2 rounded-lg bg-white/[0.02] border border-white/[0.06]"
            >
              <div>
                <span className="font-semibold text-[var(--text-primary)]">{c.title}</span>
                <span className="ml-2 text-[var(--text-tertiary)]">
                  Views: {c.viewCount} · Preview: {c.tokenPreview}...
                </span>
              </div>
              <div className="flex items-center gap-2">
                <GlassBadge variant={c.isRevoked ? "coral" : "emerald"}>
                  {c.isRevoked ? "Revoked" : "Active"}
                </GlassBadge>
                {!c.isRevoked && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(c.id)}
                    className="text-red-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 size={11} /> Revoke
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </GlassPanel>
  );
};
