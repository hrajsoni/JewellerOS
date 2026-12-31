"use client";

import React, { useEffect, useRef } from "react";
import { clamp01, scrollState } from "./three/scrollState";
import { useSceneStore, type DeviceTier } from "./three/useSceneStore";
import { trackLandingEvent } from "./analytics";

function detectDeviceTier(): DeviceTier {
  if (typeof window === "undefined") return "desktop";
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return "reduced";
  }
  const isSmallScreen = window.matchMedia?.("(max-width: 767px)").matches;
  const lowCores =
    typeof navigator !== "undefined" &&
    typeof navigator.hardwareConcurrency === "number" &&
    navigator.hardwareConcurrency <= 2;
  if (isSmallScreen || lowCores) {
    return "mobile";
  }
  return "desktop";
}

function playShowroomChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(528, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.02, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Ignore audio context blocks cleanly
  }
}

export function ScrollProgressProvider({ children }: { children: React.ReactNode }) {
  const setActiveChapter = useSceneStore((s) => s.setActiveChapter);
  const setTier = useSceneStore((s) => s.setTier);
  const tourActive = useSceneStore((s) => s.tourActive);
  const setTourActive = useSceneStore((s) => s.setTourActive);
  const lastChapterRef = useRef<string>("entrance");

  useEffect(() => {
    const detected = detectDeviceTier();
    setTier(detected);
  }, [setTier]);

  // Measure DOM section centers and run 1 lightweight rAF scroll sync loop
  useEffect(() => {
    if (typeof window === "undefined") return;

    let rafId = 0;
    let sections: HTMLElement[] = [];

    const collectAndMeasure = () => {
      sections = Array.from(document.querySelectorAll<HTMLElement>("[data-chapter]"));
      const vh = window.innerHeight || 1;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);

      scrollState.centers = sections.map((el) => {
        const rect = el.getBoundingClientRect();
        const centerY = rect.top + window.scrollY + rect.height / 2;
        return clamp01((centerY - vh / 2) / maxScroll);
      });
    };

    const tick = () => {
      rafId = 0;
      const vh = window.innerHeight || 1;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
      const t = clamp01(window.scrollY / maxScroll);
      scrollState.t = t;

      const c = scrollState.centers;
      let nextActive = sections[0]?.dataset.chapter || "entrance";
      let bestDist = Infinity;

      for (let i = 0; i < sections.length; i++) {
        const id = sections[i].dataset.chapter;
        if (!id) continue;
        const prev = i === 0 ? 0 : c[i - 1] ?? 0;
        const cur = c[i] ?? 1;
        const next = i === sections.length - 1 ? 1 : c[i + 1] ?? 1;

        scrollState.arrive[id] =
          i === 0 ? 1 : clamp01((t - prev) / Math.max(1e-4, cur - prev));
        scrollState.leave[id] = clamp01((t - cur) / Math.max(1e-4, next - cur));

        const dist = Math.abs(t - cur);
        if (dist < bestDist) {
          bestDist = dist;
          nextActive = id;
        }
      }

      if (t >= 0.9) {
        trackLandingEvent(
          "tour_complete",
          { tier: useSceneStore.getState().tier },
          "tour_complete_once"
        );
      }

      if (nextActive !== lastChapterRef.current) {
        lastChapterRef.current = nextActive;
        setActiveChapter(nextActive);
        trackLandingEvent("chapter_view", { chapter: nextActive, t: Number(t.toFixed(2)) });
        if (useSceneStore.getState().audioEnabled) {
          playShowroomChime();
        }
      }
    };

    const scheduleTick = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    collectAndMeasure();
    tick();
    document.fonts?.ready.then(() => {
      collectAndMeasure();
      tick();
    });

    window.addEventListener("scroll", scheduleTick, { passive: true });
    window.addEventListener("resize", collectAndMeasure, { passive: true });
    window.addEventListener("orientationchange", collectAndMeasure, { passive: true });

    return () => {
      window.removeEventListener("scroll", scheduleTick);
      window.removeEventListener("resize", collectAndMeasure);
      window.removeEventListener("orientationchange", collectAndMeasure);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [setActiveChapter]);

  // Guided showroom tour: smoothly glide to each chapter and pause so visitors can read comfortably
  useEffect(() => {
    if (!tourActive || typeof window === "undefined") return;

    const CHAPTER_IDS = ["counter", "vault", "karigar", "girvi", "backoffice", "owner"];
    const GLIDE_MS = 1200;
    const DWELL_MS = 4500;
    const reduced = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    const getChapterTargets = () => {
      const vh = window.innerHeight || 1;
      return CHAPTER_IDS.map((id) => {
        const el = document.getElementById(id);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        const centerOffset = rect.height > vh ? 0 : (vh - rect.height) / 2;
        return Math.max(0, Math.round(rect.top + window.scrollY - centerOffset));
      }).filter((y): y is number => y !== null);
    };

    const targets = getChapterTargets();
    if (targets.length === 0) {
      setTourActive(false);
      return;
    }

    const startY = window.scrollY;
    let stepIndex = targets.findIndex((y) => y > startY + 60);
    if (stepIndex === -1) stepIndex = 0;

    let cancelled = false;
    let rafId = 0;
    let dwellTimer = 0;

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const stopTour = () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (dwellTimer) window.clearTimeout(dwellTimer);
      setTourActive(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "PageDown" ||
        e.key === "PageUp" ||
        e.key === " "
      ) {
        stopTour();
      }
    };

    const advanceToNext = (idx: number) => {
      if (cancelled) return;
      if (idx >= targets.length) {
        setTourActive(false);
        return;
      }

      const fromY = window.scrollY;
      const toY = targets[idx];
      const glideStart = performance.now();
      const duration = reduced ? 1 : GLIDE_MS;

      const animateGlide = (now: number) => {
        if (cancelled) return;
        const p = Math.min(1, (now - glideStart) / duration);
        const eased = easeInOutCubic(p);
        window.scrollTo({
          top: fromY + (toY - fromY) * eased,
          behavior: "instant" as ScrollBehavior,
        });

        if (p < 1) {
          rafId = window.requestAnimationFrame(animateGlide);
        } else {
          // Pause cleanly on this feature chapter so the user has time to read & watch the clip
          dwellTimer = window.setTimeout(() => {
            advanceToNext(idx + 1);
          }, DWELL_MS);
        }
      };

      rafId = window.requestAnimationFrame(animateGlide);
    };

    window.addEventListener("wheel", stopTour, { passive: true, once: true });
    window.addEventListener("touchstart", stopTour, { passive: true, once: true });
    window.addEventListener("keydown", onKeyDown);
    advanceToNext(stepIndex);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (dwellTimer) window.clearTimeout(dwellTimer);
      window.removeEventListener("wheel", stopTour);
      window.removeEventListener("touchstart", stopTour);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [tourActive, setTourActive]);

  return <>{children}</>;
}
