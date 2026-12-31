/**
 * Mutable, zero-re-render scroll state shared between ScrollProgressProvider and
 * Three.js useFrame / MobileSequence canvas loops.
 */
export const scrollState = {
  /** Normalized document scroll progress 0..1 */
  t: 0,
  /** Viewport centers corresponding to [loader, ...SHOWROOM_CHAPTERS, proof] */
  centers: [] as number[],
  /** Arrival progress 0..1 per chapter id */
  arrive: {} as Record<string, number>,
  /** Departure progress 0..1 per chapter id */
  leave: {} as Record<string, number>,
};

export function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}
