export const SCRUB_HERO = false;
export const VIDEO_STALL_TIMEOUT_MS = 3000;

export type LandingChapterId =
  | "entrance"
  | "counter"
  | "vault"
  | "karigar"
  | "girvi"
  | "backoffice"
  | "owner";

export interface ChapterMediaConfig {
  id: LandingChapterId;
  videoSrc?: string;
  videoSrcMobile?: string;
  posterSrc: string;
  alt: string;
}

export const CHAPTER_MEDIA_ORDER: readonly LandingChapterId[] = [
  "entrance",
  "counter",
  "vault",
  "karigar",
  "girvi",
  "backoffice",
  "owner",
] as const;

export const CHAPTER_MEDIA_MAP: Record<LandingChapterId, ChapterMediaConfig> = {
  entrance: {
    id: "entrance",
    videoSrc: "/videos/hero-showroom.mp4",
    videoSrcMobile: "/videos/hero-showroom-mobile.mp4",
    posterSrc: "/posters/hero-showroom.webp",
    alt: "Indian jewellery showroom interior with golden showcases",
  },
  counter: {
    id: "counter",
    videoSrc: "/videos/chapter-counter.mp4",
    posterSrc: "/posters/chapter-counter.webp",
    alt: "Glass jewellery counter with gold chain display tray",
  },
  vault: {
    id: "vault",
    videoSrc: "/videos/chapter-vault.mp4",
    posterSrc: "/posters/chapter-vault.webp",
    alt: "Steel showroom vault door opening to gold bullion shelves",
  },
  karigar: {
    id: "karigar",
    videoSrc: "/videos/chapter-karigar.mp4",
    posterSrc: "/posters/chapter-karigar.webp",
    alt: "Handcrafted gold bangles illuminated on artisan workbench",
  },
  girvi: {
    id: "girvi",
    posterSrc: "/posters/chapter-girvi.webp",
    alt: "Secure showroom pledge vault storage",
  },
  backoffice: {
    id: "backoffice",
    posterSrc: "/posters/chapter-backoffice.webp",
    alt: "Jewellery showroom counter and accounts workspace",
  },
  owner: {
    id: "owner",
    posterSrc: "/posters/chapter-owner.webp",
    alt: "Wide showroom view overlooking counters and display cases",
  },
};
