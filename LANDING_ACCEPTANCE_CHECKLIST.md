# JewelBill Landing Page — Scroll-Synced Video Acceptance Checklist

Post-deploy verification checklist for the JewelBill showroom landing page (`/`) replacing the R3F 3D canvas with the scroll-synced video and WebP poster system.

---

## 1. Media Asset Inventory & Prep Confirmation

Copied (originals at `E:\GTA V\New folder (2)\` left untouched) and extracted frames via `ffmpeg` (`Gyan.FFmpeg` v9.1, zero extraction errors):

| Role / Chapter | Path | Format | Exact Size (Bytes) | Status |
|---|---|---|---|---|
| `entrance` video | `public/videos/hero-showroom.mp4` | MP4 (1280×720 H.264, watermark-free) | 6,410,659 | Verified on disk |
| `counter` video | `public/videos/chapter-counter.mp4` | MP4 (1280×720 H.264, watermark-free) | 1,548,116 | Verified on disk |
| `vault` video | `public/videos/chapter-vault.mp4` | MP4 (1280×720 H.264, watermark-free) | 2,156,431 | Verified on disk |
| `karigar` video | `public/videos/chapter-karigar.mp4` | MP4 (1280×720 H.264, watermark-free) | 2,058,080 | Verified on disk |
| `entrance` poster | `public/posters/hero-showroom.webp` | WebP (extracted @ 9s) | 46,978 | Visually clean (non-black) |
| `counter` poster | `public/posters/chapter-counter.webp` | WebP (extracted @ 6s) | 23,104 | Visually clean (non-black) |
| `vault` poster | `public/posters/chapter-vault.webp` | WebP (extracted @ 5s) | 42,984 | Visually clean (non-black) |
| `karigar` poster | `public/posters/chapter-karigar.webp` | WebP (extracted @ 4s) | 45,422 | Visually clean (non-black) |
| `girvi` poster | `public/posters/chapter-girvi.webp` | WebP (copy of `chapter-vault.webp`) | 42,984 | Verified on disk |
| `backoffice` poster | `public/posters/chapter-backoffice.webp` | WebP (copy of `chapter-counter.webp`) | 23,104 | Verified on disk |
| `owner` poster | `public/posters/chapter-owner.webp` | WebP (copy of `hero-showroom.webp`) | 46,978 | Verified on disk |

> Total processed video size: 12,173,286 bytes (~11.6 MiB). Total poster size: 271,554 bytes (~265 KiB).

---

## 2. Files Added, Modified, and Moved

### Created
- `src/components/landing/video/chapterMedia.ts` (`SCRUB_HERO = false`, 7-chapter media map)
- `src/components/landing/video/usePrefersReducedMotion.ts`
- `src/components/landing/video/HeroVideo.tsx`
- `src/components/landing/video/ScrollVideoLayer.tsx`
- `src/app/(landing)/layout.tsx` (`themeColor: "#0B0B0C"`, `data-theme="dark"` wrapper)
- `src/app/(landing)/page.tsx` (moved from `src/app/page.tsx`)

### Modified
- `src/components/landing/LandingShell.tsx` (mounts `<ScrollVideoLayer />`; unmounts `<ShowroomCanvas />`, `<MobileSequence />`, `<ReducedGallery />`; improves footer link contrast & focus rings)
- `src/components/landing/chapters/ChapterSection.tsx` (transparent desktop chapter background over `<ScrollVideoLayer />`; mobile poster still on non-hero sections; removes diorama fallback card)
- `src/components/landing/ui/ShowroomUiPrimitives.tsx` (`SectionScrim` desktop `rgba(11,11,12,0.85) -> transparent` & mobile bottom-to-top scrim; visible `focus-visible` rings)
- `src/components/landing/ShowroomLoader.tsx` (fast dismissal on `canvasReady` / poster load with 700ms cap)
- `src/components/landing/StickyCta.tsx` (removed 3D `Explode` control; added focus rings)
- `src/components/landing/Nav.tsx` (removed theme-switcher from forced-dark landing navbar; added focus rings)
- `src/components/landing/ScrollProgressProvider.tsx` (`max-width: 767px` mobile alignment; removed `hero_3d_ready`)
- `src/components/landing/proof/DemoForm.tsx` & `src/components/landing/proof/FAQ.tsx` (`focus-visible` rings)
- `src/components/landing/analytics.ts` (added `hero_video_ready` and `chapter_video_play`)
- `src/app/layout.tsx` & `src/context/ShowroomContext.tsx` (scopes `/` to `<html data-theme="dark">` without overwriting `localStorage` ERP theme preferences)
- `tests/master_plan_hardening.test.ts` (media map & disk asset checks)

### Removed / Unmounted
- Deleted `src/app/page.tsx` (moved to `src/app/(landing)/page.tsx`)
- Unmounted `<ShowroomCanvas />` (all files under `src/components/landing/three/` kept in repo, unmounted)

---

## 3. Acceptance Checklist (Pre-Deploy Verified vs Post-Deploy Sign-Off)

Tick each box against your live Vercel deployment URL after pushing/deploying:

- [ ] **1. Hero visibility under 1.5s & no blank dark rectangle**
  - *Local `next start` Playwright result:* Poster/Hero visible in **425ms** post-DOMContentLoaded (780ms total nav), `<html data-theme="dark">`, `<meta name="theme-color" content="#0B0B0C">`, poster loaded + video `readyState=4`.
  - *Post-deploy check:* Open `/` in an incognito Desktop tab over normal broadband; confirm Hero poster & H1 render immediately with zero blank screen.

- [ ] **2. Smooth crossfade between videos & poster-only chapters (1 video at a time, no black frames)**
  - *Local `next start` Playwright result:* Verified crossfade through `#entrance` → `#counter` → `#vault` → `#karigar` → `#girvi`; `playingCount` was strictly `1` on `#counter` and `#vault`, and `0` on `#girvi`.
  - *Post-deploy check:* Scroll steadily through all 7 chapters (`#entrance` through `#owner`) and verify smooth opacity/scale transitions with no flash of black.

- [ ] **3. Pause & reset to `0` on chapter exit; re-entry plays from `0`**
  - *Local `next start` Playwright result:* Verified `#entrance` (`hero-showroom.mp4`) paused with `currentTime: 0` at `#counter`; `#counter` (`chapter-counter.mp4`) paused with `currentTime: 0` at `#vault` and resumed playing on scrolling back up to `#counter`.
  - *Post-deploy check:* Scroll down to `#vault`, then back up to `#counter`, confirming `#counter` restarts smoothly from frame `0`.

- [ ] **4. Reduced motion (`prefers-reduced-motion: reduce`) loads posters only (0 `.mp4` network requests)**
  - *Local `next start` Playwright result:* Confirmed `0` `<video>` elements rendered, **0 `.mp4` network requests** intercepted, `hero-showroom.webp` loaded cleanly, and full copy/CTAs visible.
  - *Post-deploy check:* Enable "Reduce motion" in OS/DevTools Rendering tab, hard-reload `/`, and confirm Network tab shows zero `.mp4` transfers.

- [ ] **5. Mobile (`< 768px`) single hero video, bottom-sheet chapters, chapter poster stills, sticky bar**
  - *Local `next start` Playwright result:* At `390×844`, DOM had strictly **1 `<video>`** (`object-position: 50% 50%`), `overflowX: false`, `#counter` poster still `chapter-counter.webp` loaded behind bottom-sheet, and sticky bottom bar showed `WhatsApp` + `Book demo`.
  - *Post-deploy check:* Test on a physical Android/iOS phone; tap both `WhatsApp` and `Book demo` sticky buttons.

- [ ] **6. Lighthouse Mobile (Performance ≥ 85, Accessibility ≥ 95)**
  - *Local automated check:* `@axe-core/playwright` (`wcag2a`, `wcag2aa`) passed with **0 violations** (`0` critical/serious/moderate/minor) on both Desktop (`1440×900`) and Mobile (`390×844`).
  - *Post-deploy check:* Run Chrome DevTools Lighthouse Mobile audit (or PageSpeed Insights) on the deployed Vercel URL — verify **Performance ≥ 85** and **Accessibility ≥ 95** (note: CDN gzip/Edge caching and real Neon DB latency apply in production, not local `next start`).

- [ ] **7. Zero console errors & zero WebGL `<canvas>` context on landing**
  - *Local `next start` Playwright result:* Verified `document.querySelectorAll('canvas').length === 0`, zero console errors, zero page errors, zero 4xx/5xx asset responses.
  - *Post-deploy check:* Inspect Chrome DevTools Console and verify WebGL is absent and `0` runtime errors appear during scroll.

- [ ] **8. Missing / failed video gracefully falls back to poster**
  - *Local `next start` Playwright result:* Aborting `**/videos/*.mp4` in Chromium kept `hero-showroom.webp` (`naturalWidth > 0`) and H1 intact with zero uncaught errors.
  - *Post-deploy check:* Block `*.mp4` in Chrome DevTools Network Request Blocking, reload `/`, and verify poster renders cleanly without layout jump or infinite retries.

- [ ] **9. Keyboard operability & visible focus rings across CTAs, chips, FAQ & Demo Form**
  - *Local `next start` Playwright result:* Verified `Tab` focus traversal and added explicit `focus-visible:ring-[#C8A45C]` rings across navbar, skip link, chips, CTAs, sticky pill, FAQ accordions, footer links, and demo form controls.
  - *Post-deploy check:* Tab from address bar through Hero CTAs, feature chips, FAQ items, and Demo Form submission without using a mouse.

- [ ] **10. Claim guardrails intact (`chapters.config.ts`, `ProofSection.tsx`, `FAQ.tsx`)**
  - *Automated check:* Confirmed zero unguarded phrasing (`100% GST compliant`, `staff cannot see accounts`, `complete double-entry ledger`, `zero stock loss`) in `tests/master_plan_hardening.test.ts` and repo search.
  - *Post-deploy check:* Spot-check landing copy on counter, vault, karigar, backoffice, proof, and FAQ sections.
