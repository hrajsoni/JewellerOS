"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDown } from "lucide-react";
import type { ChapterDef } from "./chapters.config";
import { useSceneStore } from "../three/useSceneStore";
import { Chip, CTAButton, Eyebrow, SectionScrim } from "../ui/ShowroomUiPrimitives";

const EASE_LUXURY = [0.22, 1, 0.36, 1] as const;

export const ChapterSection: React.FC<{ chapter: ChapterDef }> = ({ chapter }) => {
  const prefersReduced = useReducedMotion();
  const tier = useSceneStore((s) => s.tier);
  const canvasReady = useSceneStore((s) => s.canvasReady);
  const isHero = chapter.id === "entrance";
  const isMobileSheet = tier === "mobile";
  const showFallbackPoster = tier === "reduced" || (tier === "desktop" && !canvasReady);

  const alignClass =
    chapter.side === "right"
      ? "lg:col-start-8 lg:col-span-5"
      : chapter.side === "center"
      ? "lg:col-start-3 lg:col-span-8 lg:text-center lg:items-center"
      : "lg:col-span-5";

  const motionInitial = prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 22 };
  const motionWhileInView = { opacity: 1, y: 0 };

  return (
    <section
      id={chapter.id}
      data-chapter={chapter.id}
      aria-labelledby={`${chapter.id}-title`}
      className={`relative w-full overflow-x-clip ${
        isMobileSheet
          ? "min-h-[100dvh] flex flex-col justify-end pb-16"
          : "min-h-[96svh] flex items-center py-20"
      }`}
    >
      {/* Text Contrast Scrim over transparent 3D backdrop */}
      {!isMobileSheet && <SectionScrim side={chapter.side} />}

      {/* Static Showroom Diorama Backdrop when Reduced-Motion or before WebGL mounts */}
      {!isMobileSheet && showFallbackPoster && (
        <div
          aria-hidden="true"
          className={`pointer-events-none hidden lg:flex absolute inset-y-0 ${
            chapter.side === "right" ? "left-12" : "right-12"
          } items-center justify-center z-0`}
        >
          <div className="w-[420px] h-[320px] rounded-3xl border border-[#C8A45C]/30 bg-gradient-to-br from-[#15171F]/90 via-[#0F3D2E]/30 to-[#0B0B0C]/95 p-6 shadow-2xl flex flex-col justify-between backdrop-blur-md">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#C8A45C]">
              <span>SHOWROOM DIORAMA</span>
              <span>{chapter.eyebrow}</span>
            </div>
            <div className="my-auto flex flex-col items-center justify-center gap-3 text-center">
              <div className="w-24 h-24 rounded-full border-2 border-[#C8A45C]/65 bg-radial from-[#C8A45C]/25 to-transparent flex items-center justify-center shadow-[0_0_40px_rgba(200,164,92,0.28)]">
                <div className="w-12 h-12 rounded-full border border-[#F4E9D8]/60 bg-[#0F3D2E]/70" />
              </div>
              <div className="font-brand-house text-lg text-[#F4E9D8]">
                {chapter.chips[0]?.label}
              </div>
            </div>
            <div className="flex justify-between text-[10px] font-mono text-[#F4E9D8]/60 border-t border-white/10 pt-2">
              <span>CAM Z: {chapter.camera.position[2]}m</span>
              <span>INTERIOR SHOWCASE</span>
            </div>
          </div>
        </div>
      )}

      <div className="relative z-10 w-full max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
          <motion.div
            initial={motionInitial}
            whileInView={motionWhileInView}
            viewport={{ amount: isMobileSheet ? 0.25 : 0.4, once: false }}
            transition={{ duration: prefersReduced ? 0.01 : 0.65, ease: EASE_LUXURY }}
            className={`col-span-1 ${alignClass} flex flex-col gap-4 ${
              isMobileSheet
                ? "rounded-t-3xl border border-[#C8A45C]/30 bg-[#0B0B0C]/92 backdrop-blur-xl p-5 shadow-[0_-16px_48px_rgba(0,0,0,0.75)]"
                : "max-w-xl"
            }`}
          >
            <div className={chapter.side === "center" && !isMobileSheet ? "mx-auto" : ""}>
              <Eyebrow>{chapter.eyebrow}</Eyebrow>
            </div>

            {isHero ? (
              <h1
                id={`${chapter.id}-title`}
                className="font-brand-house text-3xl sm:text-5xl lg:text-[3.4rem] font-bold tracking-tight leading-[1.08] text-[#F4E9D8]"
              >
                {chapter.title}
              </h1>
            ) : (
              <h2
                id={`${chapter.id}-title`}
                className="font-brand-house text-2xl sm:text-4xl font-bold tracking-tight leading-[1.12] text-[#F4E9D8]"
              >
                {chapter.title}
              </h2>
            )}

            <p
              className={`text-sm sm:text-base text-[#F4E9D8]/80 leading-relaxed ${
                chapter.side === "center" && !isMobileSheet ? "mx-auto max-w-2xl" : ""
              }`}
            >
              {chapter.subtitle}
            </p>

            {/* Interactive Feature Chips (horizontally scrollable on small phones) */}
            <div
              role="list"
              aria-label={`${chapter.eyebrow} capabilities`}
              className={`flex gap-2 ${
                isMobileSheet
                  ? "overflow-x-auto pb-1 -mx-1 px-1"
                  : `flex-wrap ${chapter.side === "center" ? "justify-center" : ""}`
              }`}
            >
              {chapter.chips.map((chip) => (
                <Chip key={chip.label} chip={chip} chapterId={chapter.id} />
              ))}
            </div>

            {/* Chapter Actions */}
            <div
              className={`flex flex-wrap items-center gap-3 pt-1 ${
                chapter.side === "center" && !isMobileSheet ? "justify-center" : ""
              }`}
            >
              <CTAButton
                href={chapter.cta.href}
                label={chapter.cta.label}
                chapterId={chapter.id}
                variant="primary"
              />
              {chapter.secondaryCta && (
                <CTAButton
                  href={chapter.secondaryCta.href}
                  label={chapter.secondaryCta.label}
                  chapterId={chapter.id}
                  variant="ghost"
                  action={chapter.secondaryCta.action}
                />
              )}
            </div>

            {isHero && !isMobileSheet && (
              <a
                href="#counter"
                className="inline-flex items-center gap-2 pt-3 text-xs font-semibold text-[#C8A45C]/90 hover:text-[#C8A45C] transition-colors w-fit"
              >
                <ArrowDown size={14} className="animate-bounce" />
                <span>Scroll to step inside</span>
              </a>
            )}
          </motion.div>
        </div>
      </div>
    </section>
  );
};
