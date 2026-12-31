"use client";

import React, { useEffect, useState } from "react";
import { Crown } from "lucide-react";
import { useSceneStore } from "./three/useSceneStore";

/**
 * 0. Preloader — "The Shutter Opens"
 * Hard capped at 2.5 seconds; dismisses early if WebGL scene is ready or on Skip intro.
 */
export const ShowroomLoader: React.FC = () => {
  const canvasReady = useSceneStore((s) => s.canvasReady);
  const tier = useSceneStore((s) => s.tier);
  const loaderDismissed = useSceneStore((s) => s.loaderDismissed);
  const dismissLoader = useSceneStore((s) => s.dismissLoader);
  const [progress, setProgress] = useState(18);

  useEffect(() => {
    if (loaderDismissed) return;
    if (
      tier === "reduced" ||
      (typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
    ) {
      dismissLoader();
      return;
    }

    const tickTimer = window.setInterval(() => {
      setProgress((prev) => Math.min(96, prev + 25));
    }, 120);

    // Fast hard ceiling: never block hero visibility > 0.7s
    const maxCapTimer = window.setTimeout(() => {
      setProgress(100);
      dismissLoader();
    }, 700);

    return () => {
      window.clearInterval(tickTimer);
      window.clearTimeout(maxCapTimer);
    };
  }, [loaderDismissed, tier, dismissLoader]);

  useEffect(() => {
    if (!loaderDismissed && (canvasReady || tier === "mobile")) {
      const quickTimer = window.setTimeout(() => {
        setProgress(100);
        dismissLoader();
      }, 120);
      return () => window.clearTimeout(quickTimer);
    }
  }, [canvasReady, tier, loaderDismissed, dismissLoader]);

  if (loaderDismissed) return null;

  return (
    <div
      role="status"
      aria-label="Opening the showroom"
      className="fixed inset-0 z-50 bg-[#0B0B0C] text-[#F4E9D8] flex flex-col items-center justify-center p-6 transition-opacity duration-500"
    >
      <div className="max-w-xs w-full text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-[#C8A45C] text-[#0B0B0C] flex items-center justify-center mx-auto shadow-[0_0_32px_rgba(200,164,92,0.35)]">
          <Crown size={22} />
        </div>
        <div className="space-y-1.5">
          <div className="font-brand-house text-xl font-bold tracking-wide text-[#F4E9D8]">
            JewelBill
          </div>
          <p className="text-xs tracking-widest uppercase text-[#C8A45C]">
            Opening the showroom&hellip;
          </p>
        </div>

        <div className="h-[2px] w-full bg-white/15 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#C8A45C] transition-all duration-200 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>

        <button
          type="button"
          onClick={dismissLoader}
          className="text-[11px] font-semibold text-[#F4E9D8]/80 hover:text-[#C8A45C] underline underline-offset-4 transition-colors cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]"
        >
          Skip intro
        </button>
      </div>
    </div>
  );
};
