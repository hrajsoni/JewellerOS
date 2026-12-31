"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CHAPTER_MEDIA_MAP,
  SCRUB_HERO,
  VIDEO_STALL_TIMEOUT_MS,
} from "./chapterMedia";
import { scrollState } from "../three/scrollState";
import { trackLandingEvent } from "../analytics";

interface HeroVideoProps {
  active: boolean;
  reducedMotion: boolean;
  hydrated: boolean;
  isMobile: boolean;
}

export const HeroVideo: React.FC<HeroVideoProps> = ({
  active,
  reducedMotion,
  hydrated,
  isMobile,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const posterRef = useRef<HTMLImageElement | null>(null);
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const stallTimerRef = useRef<number | null>(null);

  const media = CHAPTER_MEDIA_MAP.entrance;
  const resolvedVideoSrc = isMobile
    ? media.videoSrcMobile ?? (media.videoSrc?.includes("-mobile") ? media.videoSrc : undefined)
    : media.videoSrc;
  const shouldRenderVideo =
    hydrated && !reducedMotion && !videoFailed && Boolean(resolvedVideoSrc);

  const markHeroReady = (source: "poster" | "video") => {
    void import("../three/useSceneStore").then(({ useSceneStore }) => {
      useSceneStore.getState().setCanvasReady(true);
    });
    trackLandingEvent(
      "hero_video_ready",
      { source, mobile: isMobile, reducedMotion },
      "hero_video_ready"
    );
  };

  const clearStallTimer = () => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  const armStallTimer = () => {
    clearStallTimer();
    stallTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2) {
        setVideoFailed(true);
      }
    }, VIDEO_STALL_TIMEOUT_MS);
  };

  // Mark hero ready immediately when cached poster is already complete on mount
  useEffect(() => {
    if (posterRef.current?.complete) {
      markHeroReady("poster");
    }
  }, []);

  // Emit hero_video_ready once when reduced-motion shows poster immediately
  useEffect(() => {
    if (hydrated && (reducedMotion || videoFailed)) {
      markHeroReady("poster");
    }
  }, [hydrated, reducedMotion, videoFailed, isMobile]);

  // Play only when Hero is active; pause + reset currentTime=0 when exited
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !shouldRenderVideo) return;

    if (active) {
      if (!SCRUB_HERO) {
        const playPromise = v.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {
            // Browser blocked autoplay; poster remains seamlessly visible
          });
        }
      }
      if (!videoReady) {
        armStallTimer();
      }
    } else {
      clearStallTimer();
      v.pause();
      try {
        v.currentTime = 0;
      } catch {
        // Ignore seek error before metadata load
      }
    }

    return () => clearStallTimer();
  }, [active, shouldRenderVideo]);

  // Optional disabled scrub path behind SCRUB_HERO = false
  useEffect(() => {
    if (!SCRUB_HERO || !shouldRenderVideo) return;
    let rafId = 0;
    const scrub = () => {
      const v = videoRef.current;
      if (v && v.duration && Number.isFinite(v.duration)) {
        const p = scrollState.leave.entrance ?? 0;
        v.currentTime = Math.min(v.duration - 0.05, p * v.duration * 0.5);
      }
      rafId = window.requestAnimationFrame(scrub);
    };
    rafId = window.requestAnimationFrame(scrub);
    return () => window.cancelAnimationFrame(rafId);
  }, [shouldRenderVideo]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#0B0B0C]">
      {/* High-priority SSR poster still: immediate Hero paint without layout shift */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={posterRef}
        src={media.posterSrc}
        alt=""
        fetchPriority="high"
        decoding="async"
        onLoad={() => markHeroReady("poster")}
        className="absolute inset-0 h-full w-full object-cover object-center select-none"
      />

      {shouldRenderVideo && (
        <video
          ref={videoRef}
          src={resolvedVideoSrc}
          poster={media.posterSrc}
          autoPlay={active}
          muted
          loop
          playsInline
          preload="metadata"
          onCanPlay={() => {
            clearStallTimer();
            setVideoReady(true);
            markHeroReady("video");
          }}
          onPlaying={() => {
            clearStallTimer();
            setVideoReady(true);
            markHeroReady("video");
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
            if (!videoReady) armStallTimer();
          }}
          onWaiting={() => {
            if (!videoReady) armStallTimer();
          }}
          onError={() => {
            clearStallTimer();
            setVideoFailed(true);
          }}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-500 ${
            videoReady ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
};
