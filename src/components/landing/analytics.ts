export type LandingAnalyticsEvent =
  | "hero_3d_ready"
  | "hero_video_ready"
  | "chapter_video_play"
  | "chapter_view"
  | "feature_chip_click"
  | "cta_click"
  | "whatsapp_click"
  | "demo_form_start"
  | "demo_form_submit"
  | "tour_complete";

const firedOnceKeys = new Set<string>();

/**
 * Lightweight, PII-free analytics dispatcher for the JewelBill showroom landing flow.
 * Emits standard DOM custom events and pushes to window.dataLayer when present.
 */
export function trackLandingEvent(
  event: LandingAnalyticsEvent,
  payload: Record<string, string | number | boolean> = {},
  onceKey?: string
): void {
  if (typeof window === "undefined") return;
  if (onceKey) {
    if (firedOnceKeys.has(onceKey)) return;
    firedOnceKeys.add(onceKey);
  }

  const safePayload = {
    event,
    ...payload,
    ts: Date.now(),
  };

  try {
    window.dispatchEvent(new CustomEvent("jb:analytics", { detail: safePayload }));
    const w = window as unknown as { dataLayer?: Array<Record<string, unknown>> };
    if (Array.isArray(w.dataLayer)) {
      w.dataLayer.push(safePayload);
    }
  } catch {
    // Never break UI interactions if analytics transport fails
  }
}
