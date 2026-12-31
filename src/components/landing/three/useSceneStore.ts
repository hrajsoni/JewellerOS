import { create } from "zustand";
import type { ObjectId } from "../chapters/chapters.config";

export type DeviceTier = "desktop" | "mobile" | "reduced";

interface SceneStore {
  activeChapter: string;
  highlight: ObjectId | null;
  exploded: boolean;
  canvasReady: boolean;
  loaderDismissed: boolean;
  tourActive: boolean;
  audioEnabled: boolean;
  tier: DeviceTier;
  dpr: number;
  setActiveChapter: (id: string) => void;
  setHighlight: (id: ObjectId | null) => void;
  setExploded: (v: boolean) => void;
  setCanvasReady: (v: boolean) => void;
  dismissLoader: () => void;
  setTourActive: (v: boolean) => void;
  toggleAudio: () => void;
  setTier: (t: DeviceTier) => void;
  setDpr: (dpr: number) => void;
}

export const useSceneStore = create<SceneStore>((set) => ({
  activeChapter: "entrance",
  highlight: null,
  exploded: false,
  canvasReady: false,
  loaderDismissed: false,
  tourActive: false,
  audioEnabled: false,
  tier: "desktop",
  dpr: 1.5,
  setActiveChapter: (id) =>
    set((state) => (state.activeChapter === id ? state : { activeChapter: id })),
  setHighlight: (highlight) => set({ highlight }),
  setExploded: (exploded) => set({ exploded }),
  setCanvasReady: (canvasReady) => set({ canvasReady }),
  dismissLoader: () => set({ loaderDismissed: true }),
  setTourActive: (tourActive) => set({ tourActive }),
  toggleAudio: () => set((state) => ({ audioEnabled: !state.audioEnabled })),
  setTier: (tier) => set({ tier }),
  setDpr: (dpr) => set({ dpr }),
}));
