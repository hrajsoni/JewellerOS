"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDown } from "lucide-react";
import type { ChapterDef } from "./chapters.config";
import { useSceneStore } from "../three/useSceneStore";
import { CHAPTER_MEDIA_MAP, type LandingChapterId } from "../video/chapterMedia";
import { Chip, CTAButton, Eyebrow, SectionScrim } from "../ui/ShowroomUiPrimitives";

const EASE_LUXURY = [0.22, 1, 0.36, 1] as const;

export const ChapterSection: React.FC<{ chapter: ChapterDef }> = ({ chapter }) => {
  const prefersReduced = useReducedMotion();
  const tier = useSceneStore((s) => s.tier);
  const isHero = chapter.id === "entrance";
  const isMobileSheet = tier === "mobile";
  const chapterMedia = CHAPTER_MEDIA_MAP[chapter.id as LandingChapterId];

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
          ? `min-h-[100dvh] flex flex-col justify-end pb-16 ${isHero ? "bg-transparent" : "bg-[#0B0B0C]"}`
          : "min-h-[96svh] flex items-center py-20 bg-transparent"
      }`}
    >
      {/* Mobile Chapter Poster Still Behind Bottom Sheet (Hero continues using single fixed HeroVideo) */}
      {isMobileSheet && !isHero && chapterMedia?.posterSrc && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={chapterMedia.posterSrc}
          alt=""
          loading="lazy"
          decoding="async"
          className="md:hidden pointer-events-none select-none absolute inset-0 z-0 h-full w-full object-cover object-center"
        />
      )}

      {/* Text Contrast Scrim above video/poster background and below chapter text */}
      <SectionScrim side={chapter.side} isMobile={isMobileSheet} />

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
              className={`text-sm sm:text-base text-[#F4E9D8]/90 leading-relaxed ${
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
                className="inline-flex items-center gap-2 pt-3 text-xs font-semibold text-[#C8A45C]/95 hover:text-[#C8A45C] transition-colors w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C]"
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
