"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Sparkles, Send, CheckCircle2, Phone, ShieldCheck } from "lucide-react";

export default function PublicSharedCataloguePage() {
  const params = useParams();
  const token = String(params?.token || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`/api/public/catalogue/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j?.success) throw new Error(j?.error || "Catalogue link unavailable.");
        setData(j);
      })
      .catch((e) => setError(e?.message || "Catalogue unavailable"))
      .finally(() => setLoading(false));
  }, [token]);

  const handleEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`/api/public/catalogue/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stockItemId: selectedItemId || undefined,
          customerName: name,
          customerPhone: phone,
          message,
        }),
      });
      const j = await res.json();
      if (!res.ok || !j?.success) throw new Error(j?.error || "Enquiry failed");
      setSent(true);
    } catch (err: any) {
      setError(err?.message || "Could not submit enquiry.");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0c0c10] text-neutral-100 flex items-center justify-center p-6 text-sm">
        Loading curated jewellery showcase...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#0c0c10] text-neutral-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center space-y-2">
          <div className="text-lg font-semibold text-red-300">Catalogue Link Unavailable</div>
          <p className="text-xs text-neutral-300">{error || "Link expired or revoked."}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0c0c10] text-neutral-100 px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="rounded-2xl border border-amber-500/25 bg-gradient-to-br from-[#191610] to-[#0f0f15] p-6 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-amber-300">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Sparkles size={14} /> {data.showroom?.name} · {data.showroom?.city}
            </span>
            {data.showroom?.phone && (
              <span className="inline-flex items-center gap-1 text-neutral-300">
                <Phone size={12} /> {data.showroom.phone}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold">{data.catalogue?.title}</h1>
          {data.catalogue?.description && (
            <p className="text-sm text-neutral-300">{data.catalogue.description}</p>
          )}
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(data.items || []).map((item: any) => (
            <div
              key={item.id}
              className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-amber-300">
                  <span>{item.category}</span>
                  <span>
                    {item.metal} · {item.purityKey}
                  </span>
                </div>
                <div className="font-semibold text-sm">{item.title}</div>
                <div className="text-xs text-neutral-400 font-mono">
                  Gross: {Number(item.grossWeight).toFixed(3)}g · Net: {Number(item.netWeight).toFixed(3)}g
                </div>
                {item.huid && (
                  <div className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                    <ShieldCheck size={12} /> BIS HUID: {item.huid}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                {item.estimatedPriceInr ? (
                  <span className="font-mono font-bold text-amber-300 text-sm">
                    ₹{Number(item.estimatedPriceInr).toLocaleString("en-IN")} est.
                  </span>
                ) : (
                  <span className="text-xs text-neutral-400">Price on request</span>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedItemId(item.id)}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-medium hover:bg-amber-500/30"
                >
                  Enquire
                </button>
              </div>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 space-y-4">
          <h2 className="text-lg font-semibold">Request Showroom Callback / Reserve Viewing</h2>
          {sent ? (
            <div className="flex items-center gap-2 text-emerald-400 text-sm">
              <CheckCircle2 size={18} /> Enquiry submitted! Our showroom team will contact you shortly.
            </div>
          ) : (
            <form onSubmit={handleEnquiry} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <input
                required
                placeholder="Your Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl bg-black/40 border border-white/15 px-3 py-2"
              />
              <input
                required
                placeholder="Mobile / WhatsApp Number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="rounded-xl bg-black/40 border border-white/15 px-3 py-2"
              />
              <textarea
                placeholder="Preferred date or design query..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="sm:col-span-2 rounded-xl bg-black/40 border border-white/15 px-3 py-2"
              />
              <button
                type="submit"
                className="sm:col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-[#D4AF37] text-black font-semibold py-2.5"
              >
                <Send size={14} /> Send Showroom Enquiry
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
