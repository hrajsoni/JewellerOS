"use client";

import React, { useState } from "react";
import { ArrowRight, Play, Pause } from "lucide-react";
import type { ChipDef } from "../chapters/chapters.config";
import { useSceneStore } from "../three/useSceneStore";
import { trackLandingEvent } from "../analytics";

export const SectionScrim: React.FC<{
  side: "left" | "right" | "center";
  isMobile?: boolean;
}> = ({ side, isMobile = false }) => {
  const gradClass = isMobile
    ? "bg-[linear-gradient(0deg,rgba(11,11,12,0.92)_0%,rgba(11,11,12,0.68)_48%,rgba(11,11,12,0.20)_100%)]"
    : side === "right"
    ? "bg-[linear-gradient(270deg,rgba(11,11,12,0.85)_0%,rgba(11,11,12,0.62)_38%,rgba(11,11,12,0.16)_72%,transparent_100%)]"
    : side === "center"
    ? "bg-[linear-gradient(0deg,rgba(11,11,12,0.88)_0%,rgba(11,11,12,0.65)_48%,rgba(11,11,12,0.32)_100%)]"
    : "bg-[linear-gradient(90deg,rgba(11,11,12,0.85)_0%,rgba(11,11,12,0.62)_38%,rgba(11,11,12,0.16)_72%,transparent_100%)]";

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-[1] ${gradClass}`}
    />
  );
};

export const Eyebrow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="inline-flex items-center gap-2 text-[11px] sm:text-xs font-bold uppercase tracking-[0.2em] text-[#C8A45C]">
    <span className="w-4 h-[1px] bg-[#C8A45C]/70" />
    <span>{children}</span>
  </div>
);

export const ChapterIndex: React.FC<{ index: number; total?: number }> = ({
  index,
  total = 6,
}) => {
  if (index <= 0) return null;
  const formatted = String(index).padStart(2, "0");
  const formattedTotal = String(total).padStart(2, "0");

  return (
    <div
      aria-hidden="true"
      className="hidden md:flex items-center gap-2 absolute top-24 right-6 lg:right-12 font-mono text-xs tracking-widest text-[#F4E9D8]/70 bg-[#0B0B0C]/65 border border-[#C8A45C]/25 px-3 py-1 rounded-full backdrop-blur-md"
    >
      <span className="text-[#C8A45C] font-bold">{formatted}</span>
      <span>/</span>
      <span>{formattedTotal}</span>
    </div>
  );
};

export const Chip: React.FC<{ chip: ChipDef; chapterId: string }> = ({ chip, chapterId }) => {
  const setHighlight = useSceneStore((s) => s.setHighlight);
  const highlight = useSceneStore((s) => s.highlight);
  const [openTip, setOpenTip] = useState(false);

  const isHighlighted = Boolean(chip.objectId && highlight === chip.objectId);

  return (
    <div role="listitem" className="relative inline-flex flex-col items-start">
      <button
        type="button"
        onMouseEnter={() => chip.objectId && setHighlight(chip.objectId)}
        onMouseLeave={() => setHighlight(null)}
        onFocus={() => chip.objectId && setHighlight(chip.objectId)}
        onBlur={() => {
          setHighlight(null);
          setOpenTip(false);
        }}
        onClick={() => {
          if (chip.objectId) {
            setHighlight(chip.objectId);
          }
          setOpenTip((v) => !v);
          trackLandingEvent("feature_chip_click", {
            chapter: chapterId,
            objectId: chip.objectId || "none",
            label: chip.label,
          });
        }}
        className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-200 border whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C] ${
          isHighlighted
            ? "bg-[#C8A45C] text-[#0B0B0C] border-[#C8A45C] shadow-[0_0_20px_rgba(200,164,92,0.45)]"
            : "bg-[#0B0B0C]/75 text-[#F4E9D8] border-[#C8A45C]/35 hover:border-[#C8A45C] hover:bg-[#C8A45C]/15"
        }`}
      >
        {chip.label}
      </button>

      {openTip && (
        <div
          role="note"
          className="mt-1.5 max-w-xs rounded-lg bg-[#121318]/95 border border-[#C8A45C]/40 px-3 py-2 text-[11px] leading-snug text-[#F4E9D8] shadow-xl z-30"
        >
          {chip.tooltip}
        </div>
      )}
    </div>
  );
};

export const CTAButton: React.FC<{
  href: string;
  label: string;
  chapterId: string;
  variant?: "primary" | "ghost";
  action?: "tour";
}> = ({ href, label, chapterId, variant = "primary", action }) => {
  const tourActive = useSceneStore((s) => s.tourActive);
  const setTourActive = useSceneStore((s) => s.setTourActive);

  if (action === "tour") {
    return (
      <button
        type="button"
        onClick={() => {
          const next = !tourActive;
          setTourActive(next);
          trackLandingEvent("cta_click", {
            source: "tour_button",
            chapter: chapterId,
            label,
          });
        }}
        className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-[#F4E9D8]/25 bg-[#0B0B0C]/65 text-xs sm:text-sm font-semibold text-[#F4E9D8] hover:border-[#C8A45C] hover:text-[#C8A45C] transition-colors cursor-pointer backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C]"
      >
        {tourActive ? <Pause size={15} /> : <Play size={15} />}
        <span>{tourActive ? "Pause Showroom Tour" : label}</span>
      </button>
    );
  }

  return (
    <a
      href={href}
      onClick={() =>
        trackLandingEvent("cta_click", {
          source: variant,
          chapter: chapterId,
          label,
        })
      }
      className={
        variant === "primary"
          ? "inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#C8A45C] text-[#0B0B0C] text-xs sm:text-sm font-bold shadow-[0_10px_28px_-6px_rgba(200,164,92,0.5)] hover:brightness-110 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4E9D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C]"
          : "inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#C8A45C] hover:underline underline-offset-4 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C]"
      }
    >
      <span>{label}</span>
      <ArrowRight size={15} />
    </a>
  );
};
