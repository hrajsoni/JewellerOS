import React from "react";
import { Check, ShieldCheck } from "lucide-react";

const PROOF_BULLETS = [
  "Web + offline Android workflows built for counter interruptions and trade exhibitions.",
  "Permission-aware access controls, designed for counter, karigar, and owner roles.",
  "Ledger-first workflows designed for reconciliation across billing, cash closing, and receipts.",
  "GST-ready billing workflows and structured tax documents aligned with HSN 7113.",
  "Full data ownership with JSON snapshots, backup routines, and audit-friendly records.",
];

export const ProofSection: React.FC = () => {
  return (
    <section
      id="proof"
      data-chapter="proof"
      aria-labelledby="proof-title"
      className="relative z-10 border-t border-white/10 bg-[#0B0B0C]/95 backdrop-blur-md py-16 sm:py-24"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12 space-y-8">
        <div className="max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#C8A45C]">
            <ShieldCheck size={14} />
            <span>Trust &amp; Architectural Guardrails</span>
          </div>
          <h2
            id="proof-title"
            className="font-brand-house text-2xl sm:text-4xl font-bold text-[#F4E9D8]"
          >
            Built for the realities of an Indian jewellery shop.
          </h2>
          <p className="text-sm text-[#F4E9D8]/75">
            Practical, auditable workflows shaped around actual showroom counters, strongrooms, and
            Sarafa trade customs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PROOF_BULLETS.map((bullet) => (
            <div
              key={bullet}
              className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5"
            >
              <div className="w-6 h-6 rounded-full bg-[#0F3D2E] border border-[#197A56] text-[#4ADE80] flex items-center justify-center shrink-0 mt-0.5">
                <Check size={13} />
              </div>
              <p className="text-sm text-[#F4E9D8]/90 leading-relaxed">{bullet}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
