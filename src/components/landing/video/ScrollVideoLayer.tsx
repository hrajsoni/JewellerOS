"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CHAPTER_MEDIA_MAP,
  CHAPTER_MEDIA_ORDER,
  VIDEO_STALL_TIMEOUT_MS,
  type LandingChapterId,
} from "./chapterMedia";
import { HeroVideo } from "./HeroVideo";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";
import { scrollState } from "../three/scrollState";
import { useSceneStore } from "../three/useSceneStore";
import { trackLandingEvent } from "../analytics";

interface ChapterVideoLayerProps {
  chapterId: LandingChapterId;
  isActive: boolean;
  isNearViewport: boolean;
  isMobile: boolean;
  reducedMotion: boolean;
  hydrated: boolean;
  registerLayerEl: (id: LandingChapterId, el: HTMLDivElement | null) => void;
}

const ChapterLayer: React.FC<ChapterVideoLayerProps> = ({
  chapterId,
  isActive,
  isNearViewport,
  isMobile,
  reducedMotion,
  hydrated,
  registerLayerEl,
}) => {
  const media = CHAPTER_MEDIA_MAP[chapterId];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeRef = useRef(isActive);
  useEffect(() => {
    activeRef.current = isActive;
  }, [isActive]);
  const stallTimerRef = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  // Mobile uses single hero video only; desktop plays nearby chapter video cleanly
  const allowChapterVideo =
    Boolean(media.videoSrc) && hydrated && !reducedMotion && !isMobile && !failed;
  const attachSrc = allowChapterVideo && isNearViewport;

  const clearStall = () => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!attachSrc) {
      setReady(false);
      const v = videoRef.current;
      if (v) {
        clearStall();
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    }
  }, [attachSrc]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    if (!attachSrc) {
      clearStall();
      v.pause();
      try {
        v.currentTime = 0;
      } catch {
        // Ignore seek error
      }
      return;
    }

    if (v.readyState >= 2) {
      setReady(true);
    }

    if (isActive) {
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {});
      }
      trackLandingEvent(
        "chapter_video_play",
        { chapter: chapterId },
        `chapter_video_play_${chapterId}`
      );
      if (!ready) {
        clearStall();
        stallTimerRef.current = window.setTimeout(() => {
          if (!videoRef.current || videoRef.current.readyState < 2) {
            setFailed(true);
          }
        }, VIDEO_STALL_TIMEOUT_MS);
      }
    } else {
      clearStall();
      v.pause();
      try {
        v.currentTime = 0;
      } catch {
        // Ignore seek error before load
      }
    }

    return () => clearStall();
  }, [isActive, attachSrc]);

  return (
    <div
      ref={(el) => registerLayerEl(chapterId, el)}
      className="absolute inset-0 overflow-hidden will-change-[opacity,transform]"
      style={{
        opacity: 0,
        transform: "scale(1.05) translateZ(0)",
        visibility: "hidden",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={media.posterSrc}
        alt=""
        loading={isNearViewport ? "eager" : "lazy"}
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover object-center select-none"
      />

      {allowChapterVideo && (
        <video
          ref={videoRef}
          src={attachSrc ? media.videoSrc : undefined}
          poster={media.posterSrc}
          muted
          loop
          playsInline
          preload={isActive ? "auto" : attachSrc ? "metadata" : "none"}
          onLoadedData={() => {
            clearStall();
            setReady(true);
          }}
          onCanPlay={() => {
            clearStall();
            setReady(true);
          }}
          onPlaying={() => {
            clearStall();
            setReady(true);
            const v = videoRef.current;
            if (v && !activeRef.current) {
              v.pause();
              try {
                v.currentTime = 0;
              } catch {
                // Ignore seek error
              }
            }
          }}
          onStalled={() => {
            if (isActive && !ready) {
              clearStall();
              stallTimerRef.current = window.setTimeout(() => {
                if (!videoRef.current || videoRef.current.readyState < 2) {
                  setFailed(true);
                }
              }, VIDEO_STALL_TIMEOUT_MS);
            }
          }}
          onError={() => {
            clearStall();
            setFailed(true);
          }}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-300 ${
            ready ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
};

/**
 * Single fixed full-bleed background layer behind all landing sections.
 * Reads scrollState.arrive/leave directly in rAF (zero additional scroll listeners,
 * zero per-frame React re-renders) to crossfade and subtly scale 1.05 -> 1.0.
 */
export const ScrollVideoLayer: React.FC = () => {
  const { reducedMotion, isMobile, hydrated } = usePrefersReducedMotion();
  const activeChapter = useSceneStore((s) => s.activeChapter);
  const layerElsRef = useRef<Record<string, HTMLDivElement | null>>({});

  const registerLayerEl = (id: LandingChapterId, el: HTMLDivElement | null) => {
    layerElsRef.current[id] = el;
  };

  const activeIdxRaw = CHAPTER_MEDIA_ORDER.indexOf(activeChapter as LandingChapterId);
  const activeIdx =
    activeIdxRaw !== -1
      ? activeIdxRaw
      : activeChapter === "proof"
      ? CHAPTER_MEDIA_ORDER.length - 1
      : 0;

  useEffect(() => {
    let rafId = 0;

    const applyVisuals = () => {
      for (let i = 0; i < CHAPTER_MEDIA_ORDER.length; i++) {
        const id = CHAPTER_MEDIA_ORDER[i];
        const el = layerElsRef.current[id];
        if (!el) continue;

        if (i === 0) {
          // Base entrance stays opaque behind next crossfade on desktop; mobile only shows HeroVideo behind Hero
          const leaveHero = scrollState.leave.entrance ?? 0;
          const scale = reducedMotion || isMobile ? 1 : 1.05 - 0.05 * (1 - leaveHero);
          el.style.opacity = "1";
          el.style.visibility = "visible";
          el.style.transform = `scale(${scale.toFixed(4)}) translateZ(0)`;
          continue;
        }

        if (isMobile) {
          el.style.opacity = "0";
          el.style.visibility = "hidden";
          continue;
        }

        const arrive = scrollState.arrive[id] ?? 0;
        const clamped = Math.max(0, Math.min(1, arrive));
        const scale = reducedMotion ? 1 : 1.05 - 0.05 * clamped;

        el.style.opacity = clamped.toFixed(3);
        el.style.visibility = clamped > 0.002 ? "visible" : "hidden";
        el.style.transform = `scale(${scale.toFixed(4)}) translateZ(0)`;
      }

      if (!reducedMotion && !isMobile) {
        rafId = window.requestAnimationFrame(applyVisuals);
      }
    };

    applyVisuals();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion, isMobile, activeChapter]);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#0B0B0C]"
    >
      {/* Layer 0: Hero Showroom Video + High-Priority Poster */}
      <div
        ref={(el) => registerLayerEl("entrance", el)}
        className="absolute inset-0 will-change-[opacity,transform]"
      >
        <HeroVideo
          active={activeChapter === "entrance"}
          reducedMotion={reducedMotion}
          hydrated={hydrated}
          isMobile={isMobile}
        />
      </div>

      {/* Layers 1..6: Desktop Scroll Crossfaded Chapters (omitted on mobile where each chapter uses its poster still) */}
      {!isMobile &&
        CHAPTER_MEDIA_ORDER.slice(1).map((chapterId, sliceIdx) => {
          const idx = sliceIdx + 1;
          return (
            <ChapterLayer
              key={chapterId}
              chapterId={chapterId}
              isActive={activeChapter === chapterId}
              isNearViewport={Math.abs(idx - activeIdx) <= 1}
              isMobile={isMobile}
              reducedMotion={reducedMotion}
              hydrated={hydrated}
              registerLayerEl={registerLayerEl}
            />
          );
        })}
    </div>
  );
};
