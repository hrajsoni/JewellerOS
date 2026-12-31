"use client";

import React, { useEffect, useRef } from "react";
import { clamp01, scrollState } from "./three/scrollState";
import { useSceneStore, type DeviceTier } from "./three/useSceneStore";
import { trackLandingEvent } from "./analytics";

function hasWebGLSupport(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGL2RenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl"))
    );
  } catch {
    return false;
  }
}

function detectDeviceTier(): DeviceTier {
  if (typeof window === "undefined") return "desktop";
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return "reduced";
  }
  const isSmallScreen = window.matchMedia?.("(max-width: 768px)").matches;
  const lowCores =
    typeof navigator !== "undefined" &&
    typeof navigator.hardwareConcurrency === "number" &&
    navigator.hardwareConcurrency <= 2;
  if (isSmallScreen || lowCores || !hasWebGLSupport()) {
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
    if (detected !== "desktop") {
      trackLandingEvent("hero_3d_ready", { tier: detected }, `hero_ready_${detected}`);
    }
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

  // Guided 90-second automatic showroom tour dolly controller
  useEffect(() => {
    if (!tourActive || typeof window === "undefined") return;

    let rafId = 0;
    let lastTime = performance.now();
    const ownerEl = document.getElementById("owner");
    const targetTop = ownerEl
      ? Math.max(0, ownerEl.getBoundingClientRect().top + window.scrollY - 60)
      : Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

    const stopTour = () => setTourActive(false);

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const curY = window.scrollY;
      if (curY >= targetTop - 4) {
        setTourActive(false);
        return;
      }
      // Smooth steady showroom walk ~260px/s
      window.scrollTo({ top: curY + dt * 260, behavior: "instant" as ScrollBehavior });
      rafId = window.requestAnimationFrame(step);
    };

    window.addEventListener("wheel", stopTour, { passive: true, once: true });
    window.addEventListener("touchstart", stopTour, { passive: true, once: true });
    rafId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("wheel", stopTour);
      window.removeEventListener("touchstart", stopTour);
    };
  }, [tourActive, setTourActive]);

  return <>{children}</>;
}
