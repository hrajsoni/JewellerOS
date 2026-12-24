"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Wrench, CheckCircle2, Clock } from "lucide-react";

const MILESTONES = [
  { key: "received", label: "Received at Counter" },
  { key: "with_karigar", label: "In Artisan Workshop" },
  { key: "ready_for_delivery", label: "Ready for Pickup" },
  { key: "delivered", label: "Delivered to Customer" },
];

export default function PublicRepairTrackingPage() {
  const params = useParams();
  const token = String(params?.token || "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [repair, setRepair] = useState<any>(null);

  useEffect(() => {
    if (!token) return;
    fetch(`/api/public/repair/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j?.success) throw new Error(j?.error || "Tracking code not found.");
        setRepair(j.repair);
      })
      .catch((e) => setError(e?.message || "Repair tracking unavailable"))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0c0c10] text-neutral-100 flex items-center justify-center p-6 text-sm">
        Checking repair status...
      </div>
    );
  }

  if (error || !repair) {
    return (
      <div className="min-h-screen bg-[#0c0c10] text-neutral-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center space-y-2">
          <div className="text-lg font-semibold text-red-300">Tracking Link Invalid</div>
          <p className="text-xs text-neutral-300">{error}</p>
        </div>
      </div>
    );
  }

  const activeIdx = MILESTONES.findIndex((m) => m.key === repair.status);

  return (
    <div className="min-h-screen bg-[#0c0c10] text-neutral-100 flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-2xl border border-white/10 bg-white/[0.03] p-6 space-y-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs text-amber-300 font-semibold flex items-center gap-1.5">
              <Wrench size={14} /> {repair.showroom?.name}
            </div>
            <h1 className="text-xl font-bold mt-1">Repair {repair.repairNumber}</h1>
            <p className="text-xs text-neutral-400">
              {repair.ornamentName} · {Number(repair.intakeGrossWeight).toFixed(3)}g
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 text-xs font-semibold uppercase">
            {String(repair.status || "").replaceAll("_", " ")}
          </span>
        </div>

        <div className="space-y-3">
          {MILESTONES.map((step, idx) => {
            const done = activeIdx >= idx;
            return (
              <div
                key={step.key}
                className={`p-3 rounded-xl border flex items-center justify-between text-sm ${
                  done
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-white/10 bg-white/[0.02] text-neutral-400"
                }`}
              >
                <span className="flex items-center gap-2">
                  {done ? <CheckCircle2 size={15} /> : <Clock size={15} />}
                  {step.label}
                </span>
                {done && idx === activeIdx && <span className="text-[11px] font-semibold">Current</span>}
              </div>
            );
          })}
        </div>

        <div className="rounded-xl border border-white/10 bg-black/30 p-3 text-xs space-y-1 text-neutral-300">
          <div>Customer: {repair.customerFirstName} ({repair.maskedPhone})</div>
          <div>
            Promised Delivery:{" "}
            {repair.deliveryPromiseDate
              ? new Date(repair.deliveryPromiseDate).toLocaleDateString("en-IN")
              : "TBD"}
          </div>
          {repair.publicNotes && <div>Notes: {repair.publicNotes}</div>}
        </div>
      </div>
    </div>
  );
}
