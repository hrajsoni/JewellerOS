"use client";

import { useEffect, useState } from "react";

export function usePrefersReducedMotion(): {
  reducedMotion: boolean;
  isMobile: boolean;
  hydrated: boolean;
} {
  const [state, setState] = useState({
    reducedMotion: false,
    isMobile: false,
    hydrated: false,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;

    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobileMq = window.matchMedia("(max-width: 767px)");

    const update = () => {
      setState({
        reducedMotion: motionMq.matches,
        isMobile: mobileMq.matches,
        hydrated: true,
      });
    };

    update();
    motionMq.addEventListener("change", update);
    mobileMq.addEventListener("change", update);
    return () => {
      motionMq.removeEventListener("change", update);
      mobileMq.removeEventListener("change", update);
    };
  }, []);

  return state;
}
