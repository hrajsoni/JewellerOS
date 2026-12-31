"use client";

import React, { useEffect, useState } from "react";
import { LifeBuoy, Megaphone, RefreshCw, Send } from "lucide-react";

export default function AdminSupportPage() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [annForm, setAnnForm] = useState({ title: "", message: "", severity: "INFO", endsDays: 14 });
  const [replyTarget, setReplyTarget] = useState<any>(null);
  const [replyText, setReplyText] = useState("");
  const [replyStatus, setReplyStatus] = useState("IN_PROGRESS");

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/support");
      if (res.ok) {
        const json = await res.json();
        setTickets(json.tickets || []);
        setAnnouncements(json.announcements || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_announcement", ...annForm }),
    });
    if (res.ok) {
      setAnnForm({ title: "", message: "", severity: "INFO", endsDays: 14 });
      loadData();
    }
  };

  const handleReplyTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget) return;
    const res = await fetch("/api/admin/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reply_ticket",
        ticketId: replyTarget.id,
        reply: replyText,
        status: replyStatus,
      }),
    });
    if (res.ok) {
      setReplyTarget(null);
      setReplyText("");
      loadData();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-amber-400" />
            Support Desk &amp; Platform Broadcasts
          </h1>
          <p className="text-xs text-slate-400">
            Respond to showroom support tickets and publish SaaS announcements across web and Android.
          </p>
        </div>
        <button
          onClick={loadData}
          className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs text-slate-200 border border-slate-700"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-amber-400" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-amber-400" />
            Publish Platform Announcement
          </h2>
          <form onSubmit={handlePublishAnnouncement} className="space-y-3 text-xs">
            <input
              required
              placeholder="Announcement Headline"
              value={annForm.title}
              onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
              className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100"
            />
            <textarea
              required
              rows={2}
              placeholder="Broadcast message shown on showroom dashboards..."
              value={annForm.message}
              onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })}
              className="w-full p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={annForm.severity}
                onChange={(e) => setAnnForm({ ...annForm, severity: e.target.value })}
                className="p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100"
              >
                <option value="INFO">Info Banner</option>
                <option value="WARNING">Maintenance Warning</option>
                <option value="CRITICAL">Critical Alert</option>
              </select>
              <input
                type="number"
                min={1}
                value={annForm.endsDays}
                onChange={(e) => setAnnForm({ ...annForm, endsDays: Number(e.target.value) })}
                className="p-2 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 font-mono"
              />
            </div>
            <button type="submit" className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg">
              Publish Broadcast
            </button>
          </form>
          <div className="divide-y divide-slate-800 text-xs">
            {announcements.map((a) => (
              <div key={a.id} className="py-2">
                <div className="font-semibold text-slate-200">{a.title} ({a.severity})</div>
                <div className="text-slate-400">{a.message}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Merchant Support Queue ({tickets.length})</h2>
          <div className="divide-y divide-slate-800 text-xs max-h-[420px] overflow-y-auto">
            {tickets.length === 0 ? (
              <p className="text-slate-500 py-6 text-center">No support tickets queued.</p>
            ) : (
              tickets.map((t) => (
                <div key={t.id} className="py-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-100">{t.subject}</div>
                    <div className="text-[11px] text-slate-400">
                      {t.business?.name || t.businessId} · {t.status} · {t.priority}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTarget(t);
                      setReplyStatus(t.status === "OPEN" ? "IN_PROGRESS" : t.status);
                    }}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded border border-slate-700 shrink-0"
                  >
                    Reply
                  </button>
                </div>
              ))
            )}
          </div>
          {replyTarget && (
            <form onSubmit={handleReplyTicket} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
              <div className="font-semibold text-amber-300">Reply to: {replyTarget.subject}</div>
              <textarea
                rows={2}
                required
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Write admin response..."
                className="w-full p-2 bg-slate-900 border border-slate-800 rounded text-slate-100"
              />
              <div className="flex items-center justify-between gap-2">
                <select
                  value={replyStatus}
                  onChange={(e) => setReplyStatus(e.target.value)}
                  className="p-1.5 bg-slate-900 border border-slate-800 rounded text-slate-200"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
                <button type="submit" className="px-3 py-1.5 bg-emerald-500 text-slate-950 font-bold rounded flex items-center gap-1">
                  <Send className="w-3 h-3" /> Send Reply
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
