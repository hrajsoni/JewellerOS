"use client";

import React from "react";
import { ArrowRight, Layers, MessageCircle, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { SHOWROOM_CHAPTERS } from "./chapters/chapters.config";
import { useSceneStore } from "./three/useSceneStore";
import { trackLandingEvent } from "./analytics";

const WHATSAPP_URL =
  "https://wa.me/919999999999?text=Hi%20JewelBill%20team%2C%20I%20would%20like%20a%2020-minute%20showroom%20demo.";

export const StickyCta: React.FC = () => {
  const activeChapter = useSceneStore((s) => s.activeChapter);
  const exploded = useSceneStore((s) => s.exploded);
  const setExploded = useSceneStore((s) => s.setExploded);
  const tourActive = useSceneStore((s) => s.tourActive);
  const setTourActive = useSceneStore((s) => s.setTourActive);
  const audioEnabled = useSceneStore((s) => s.audioEnabled);
  const toggleAudio = useSceneStore((s) => s.toggleAudio);
  const tier = useSceneStore((s) => s.tier);

  const visible = activeChapter !== "entrance";
  const currentDef = SHOWROOM_CHAPTERS.find((c) => c.id === activeChapter);

  return (
    <>
      {/* Fixed Top-Right Chapter HUD Indicator (never overlaps bottom StickyCta) */}
      {currentDef && currentDef.displayIndex > 0 && (
        <div
          aria-live="polite"
          className="hidden md:flex fixed top-24 right-6 lg:right-10 z-30 items-center gap-2 font-mono text-xs tracking-widest text-[#F4E9D8]/85 bg-[#0B0B0C]/75 border border-[#C8A45C]/30 px-3.5 py-1.5 rounded-full backdrop-blur-md shadow-lg"
        >
          <span className="text-[#C8A45C] font-bold">
            {String(currentDef.displayIndex).padStart(2, "0")}
          </span>
          <span className="text-white/40">/</span>
          <span>06</span>
        </div>
      )}

      {/* Desktop Right-Edge Interactive Room Navigation Rail */}
      <nav
        aria-label="Showroom room rail"
        className="hidden xl:flex fixed right-6 top-1/2 -translate-y-1/2 z-30 flex-col items-end gap-2"
      >
        {SHOWROOM_CHAPTERS.map((ch) => {
          const isCur = ch.id === activeChapter;
          return (
            <a
              key={ch.id}
              href={`#${ch.id}`}
              aria-label={ch.eyebrow}
              title={ch.eyebrow}
              className="group flex items-center gap-2 py-0.5"
            >
              <span
                className={`text-[10px] font-mono uppercase tracking-wider transition-opacity ${
                  isCur
                    ? "opacity-100 text-[#C8A45C] font-bold"
                    : "opacity-0 group-hover:opacity-100 text-[#F4E9D8]/75"
                }`}
              >
                {ch.id}
              </span>
              <span
                className={`block rounded-full transition-all ${
                  isCur
                    ? "w-2.5 h-2.5 bg-[#C8A45C] shadow-[0_0_10px_#C8A45C]"
                    : "w-1.5 h-1.5 bg-white/30 group-hover:bg-[#C8A45C]/80"
                }`}
              />
            </a>
          );
        })}
      </nav>
      {/* Desktop Bottom-Right Showroom Controls + Book Demo Pill */}
      {visible && (
        <div className="hidden md:flex fixed bottom-6 right-6 z-40 items-center gap-2 p-1.5 rounded-2xl bg-[#0B0B0C]/88 border border-[#C8A45C]/30 shadow-2xl backdrop-blur-xl">
          {tier === "desktop" && (
            <button
              type="button"
              onClick={() => setExploded(!exploded)}
              title="Toggle 3D exploded object inspection"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                exploded
                  ? "bg-[#C8A45C]/20 text-[#C8A45C] border border-[#C8A45C]/40"
                  : "text-[#F4E9D8]/80 hover:text-[#F4E9D8]"
              }`}
            >
              <Layers size={14} />
              <span>{exploded ? "Assemble" : "Explode"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setTourActive(!tourActive)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#F4E9D8]/80 hover:text-[#C8A45C] transition-colors cursor-pointer"
          >
            {tourActive ? <Pause size={14} /> : <Play size={14} />}
            <span>{tourActive ? "Pause" : "Tour"}</span>
          </button>

          <button
            type="button"
            onClick={toggleAudio}
            aria-label={audioEnabled ? "Mute showroom chime" : "Enable gentle showroom chime"}
            className="p-2 rounded-xl text-[#F4E9D8]/70 hover:text-[#C8A45C] transition-colors cursor-pointer"
          >
            {audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>

          <a
            href="#demo"
            onClick={() =>
              trackLandingEvent("cta_click", {
                source: "sticky_desktop",
                chapter: activeChapter,
                label: "Book demo",
              })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C8A45C] text-[#0B0B0C] text-xs font-bold hover:brightness-110 transition-all"
          >
            <span>Book demo</span>
            <ArrowRight size={13} />
          </a>
        </div>
      )}

      {/* Mobile Sticky Bottom Conversion Bar (WhatsApp + Book demo with safe-area padding) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-white/15 bg-[#0B0B0C]/94 backdrop-blur-xl px-4 pt-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] flex items-center gap-2.5">
        <a
          href={WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackLandingEvent("whatsapp_click", { source: "mobile_sticky_bar" })}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[#197A56] bg-[#0F3D2E]/80 text-[#F4E9D8] text-xs font-semibold"
        >
          <MessageCircle size={15} className="text-[#4ADE80]" />
          <span>WhatsApp</span>
        </a>
        <a
          href="#demo"
          onClick={() =>
            trackLandingEvent("cta_click", {
              source: "mobile_sticky_bar",
              chapter: activeChapter,
              label: "Book demo",
            })
          }
          className="flex-[1.3] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8A45C] text-[#0B0B0C] text-xs font-bold shadow-sm"
        >
          <span>Book demo</span>
          <ArrowRight size={14} />
        </a>
      </div>
    </>
  );
};
