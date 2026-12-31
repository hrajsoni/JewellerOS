"use client";

import React from "react";
import { useSceneStore } from "../three/useSceneStore";

/**
 * Calm static ambient backdrop shown automatically when prefers-reduced-motion is enabled.
 * Keeps every chapter readable with zero continuous motion loops.
 */
export const ReducedGallery: React.FC = () => {
  const tier = useSceneStore((s) => s.tier);
  if (tier !== "reduced") return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none"
      style={{
        background:
          "radial-gradient(920px 540px at 72% 34%, rgba(200,164,92,0.14), transparent 62%), radial-gradient(740px 460px at 20% 70%, rgba(15,61,46,0.18), transparent 65%), #0B0B0C",
      }}
    />
  );
};
