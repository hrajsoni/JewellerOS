"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";

const FAQ_ITEMS = [
  {
    q: "Does it work offline?",
    a: "The Android app is designed for offline showroom work and queues provisional bills locally to sync when back online.",
  },
  {
    q: "Can I use it on Android?",
    a: "Yes — native Android (Kotlin Compose) is part of the product alongside the web workspace, sharing the same showroom vault and workflows.",
  },
  {
    q: "Does it handle old gold and GST?",
    a: "JewelBill supports old-gold exchange deduction workflows and GST-ready billing documents with CGST, SGST, and IGST tax splits.",
  },
  {
    q: "Can staff see accounts?",
    a: "Access is designed around role permissions for owners, managers, cashiers, and sales staff. During your 20-minute demo, we walk through the exact role setup for your shop.",
  },
];

export const FAQ: React.FC = () => {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section
      id="faq"
      aria-labelledby="faq-title"
      className="relative z-10 border-t border-white/10 bg-[#0B0B0C] py-16 sm:py-20"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        <div className="lg:col-span-5 space-y-2">
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#C8A45C]">
            Common Questions
          </div>
          <h2 id="faq-title" className="font-brand-house text-2xl sm:text-3xl font-bold text-[#F4E9D8]">
            Straight answers before you step inside.
          </h2>
          <p className="text-sm text-[#F4E9D8]/70">
            Have a custom Sarafa workflow question? Ask us live during your 20-minute showroom
            walkthrough.
          </p>
        </div>

        <div className="lg:col-span-7 space-y-3">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openIdx === idx;
            const panelId = `faq-panel-${idx}`;
            const btnId = `faq-btn-${idx}`;
            return (
              <div
                key={item.q}
                className="rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden"
              >
                <button
                  id={btnId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 text-sm font-semibold text-[#F4E9D8] hover:text-[#C8A45C] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C8A45C]"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    size={16}
                    className={`text-[#C8A45C] shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={btnId}
                    className="px-5 pb-4 text-xs sm:text-sm text-[#F4E9D8]/80 leading-relaxed border-t border-white/[0.06] pt-3"
                  >
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
