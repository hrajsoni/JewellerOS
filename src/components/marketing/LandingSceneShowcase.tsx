"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calculator,
  Check,
  Crown,
  Layers,
  Lock,
  LogIn,
  Package,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { useAuth } from "../../modules/auth/AuthContext";

/**
 * Lightweight GPU intersection reveal wrapper.
 * Honors prefers-reduced-motion and avoids blocking initial hydration.
 */
export const CinemaReveal: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}> = ({ children, className = "", delayMs = 0 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: "0px 0px -24px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={`transition-all duration-500 ease-out will-change-transform ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
      } ${className}`}
    >
      {children}
    </div>
  );
};

/**
 * Full-bleed low-key Hero stage with Depth-of-Field background planes,
 * in-scene volumetric display typography, and scroll-reactive 3D counter rig.
 */
export const HeroCinemaStage: React.FC = () => {
  const { isAuthenticated, openLoginModal } = useAuth();
  const sectionRef = useRef<HTMLElement>(null);
  const [scrollDepth, setScrollDepth] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;

    let rafId = 0;
    const update = () => {
      rafId = 0;
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Progress 0 at top of page -> 1 as hero scrolls cleanly out
      const progress = Math.min(1, Math.max(0, -rect.top / Math.max(360, rect.height * 0.85)));
      setScrollDepth(progress);
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      id="hero"
      className="jb-cinema-stage relative min-h-[calc(100svh-4rem)] w-full flex flex-col justify-center overflow-hidden border-b border-white/10"
    >
      {/* Low-key architectural light grid + soft depth-of-field ambient planes */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 jb-cinema-grid opacity-70"
        style={{
          transform: `translate3d(0, ${scrollDepth * 36}px, 0) scale(${1 + scrollDepth * 0.04})`,
        }}
      />

      {/* Directional studio key-light rim + secondary emerald fill */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-[8%] w-[34rem] h-[34rem] rounded-full bg-[#e9c46a]/15 blur-[110px] jb-keylight-orb"
        style={{
          transform: `translate3d(${-scrollDepth * 28}px, ${scrollDepth * 44}px, 0)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 left-[-4%] w-[28rem] h-[28rem] rounded-full bg-[#22c55e]/10 blur-[120px]"
        style={{
          transform: `translate3d(${scrollDepth * 22}px, ${-scrollDepth * 24}px, 0)`,
        }}
      />

      {/* Depth-of-field defocused background telemetry chips (far optical plane) */}
      <div
        aria-hidden="true"
        className="hidden lg:block pointer-events-none absolute top-14 left-10 px-3.5 py-2 rounded-xl border border-white/10 bg-white/[0.03] blur-[1.4px] opacity-45 text-[11px] font-mono text-[#d4d8e3]"
        style={{
          transform: `translate3d(0, ${scrollDepth * -55}px, 0) rotate(-3deg)`,
        }}
      >
        HSN 711319 · CGST 1.5% + SGST 1.5% · AUTO GL
      </div>
      <div
        aria-hidden="true"
        className="hidden lg:block pointer-events-none absolute bottom-20 left-[12%] px-3.5 py-2 rounded-xl border border-[#e9c46a]/20 bg-[#e9c46a]/[0.04] blur-[1.6px] opacity-40 text-[11px] font-mono text-[#e9c46a]"
        style={{
          transform: `translate3d(0, ${scrollDepth * -70}px, 0) rotate(2deg)`,
        }}
      >
        SEC 186 CASH GUARD · RULE 159 PAN / FORM 97
      </div>

      {/* Main Full-Bleed Scene Container */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Focal In-Scene Typography & Actions */}
        <div
          className="lg:col-span-6 space-y-6 jb-page-enter"
          style={{
            transform: `translate3d(0, ${scrollDepth * -18}px, 0)`,
            opacity: Math.max(0.35, 1 - scrollDepth * 0.45),
          }}
        >
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full jb-cinema-chip text-xs font-semibold tracking-wide">
            <Sparkles size={13} />
            <span>JewelBill Showroom OS · Web Cloud + Native Android</span>
          </div>

          <h1 className="font-brand-house text-4xl sm:text-5xl lg:text-[3.65rem] font-bold tracking-tight leading-[1.06] jb-cinema-ink">
            Every gram, rupee &amp; showcase tray{" "}
            <span className="jb-cinema-gold drop-shadow-[0_0_24px_rgba(233,196,106,0.28)]">
              carved in precision.
            </span>
          </h1>

          <p className="text-sm sm:text-base jb-cinema-muted max-w-xl leading-relaxed">
            India&apos;s unified jewellery ERP crafted for retail showrooms and Sarafa houses —
            combining sub-20-second GST counter billing, HUID + bulk-weight vault custody,
            Karigar fine-gold ledgers, Girvi pledges, and real-time offline-safe Android sync.
          </p>

          {/* Hero Primary Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {isAuthenticated ? (
              <>
                <Link
                  href="/dashboard"
                  prefetch={true}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#e9c46a] text-[#111216] text-sm font-bold shadow-[0_12px_36px_-8px_rgba(233,196,106,0.55)] hover:brightness-105 transition-all"
                >
                  <span>Open Live Showroom</span>
                  <ArrowRight size={16} />
                </Link>
                <Link
                  href="/pos"
                  prefetch={true}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl border border-white/20 bg-white/[0.06] text-sm font-semibold jb-cinema-ink hover:bg-white/[0.12] transition-colors"
                >
                  <span>Counter POS</span>
                </Link>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={openLoginModal}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#e9c46a] text-[#111216] text-sm font-bold shadow-[0_12px_36px_-8px_rgba(233,196,106,0.55)] hover:brightness-105 transition-all cursor-pointer"
                >
                  <Sparkles size={15} />
                  <span>Start 30-Day Free Trial</span>
                  <ArrowRight size={16} />
                </button>
                <a
                  href="#login"
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl border border-white/20 bg-white/[0.06] text-sm font-semibold jb-cinema-ink hover:bg-white/[0.12] transition-colors"
                >
                  <LogIn size={15} />
                  <span>Sign In Directly</span>
                </a>
                <a
                  href="#architecture"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold jb-cinema-gold hover:underline"
                >
                  <span>Explore Exploded View ↓</span>
                </a>
              </>
            )}
          </div>

          {/* Sharp focal metrics strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3">
            {[
              { k: "Counter Speed", v: "< 20s GST Bill" },
              { k: "Compliance", v: "Sec 186 + Rule 159" },
              { k: "Hardware", v: "TSPL + ESC/POS" },
              { k: "Offline Engine", v: "Room + IndexedDB" },
            ].map((item) => (
              <div
                key={item.k}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 backdrop-blur-md"
              >
                <div className="text-[10px] uppercase tracking-wider jb-cinema-subtle font-semibold">
                  {item.k}
                </div>
                <div className="text-xs font-bold jb-cinema-ink mt-0.5 num-tabular">
                  {item.v}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 3D Floating Counter & Android Twin Scene (Scroll-Camera Responsive) */}
        <div
          className="lg:col-span-6 relative flex items-center justify-center"
          style={{ perspective: "1400px" }}
        >
          {/* Optical Foreground Glow Plane */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-4 rounded-3xl bg-gradient-to-tr from-[#e9c46a]/15 via-transparent to-[#4ade80]/10 blur-2xl opacity-75"
          />

          {/* Main 3D Stage Card */}
          <div
            className="relative w-full max-w-xl rounded-2xl jb-cinema-glass p-5 sm:p-6 space-y-4 transition-transform duration-150 ease-out jb-float-slow"
            style={{
              transform: `rotateY(${(-6 + scrollDepth * 10).toFixed(2)}deg) rotateX(${(4 - scrollDepth * 6).toFixed(2)}deg) translate3d(0, ${(scrollDepth * -20).toFixed(1)}px, 0)`,
            }}
          >
            {/* Studio Specular Rim Header */}
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#e9c46a] text-[#111216] flex items-center justify-center shadow-sm">
                  <Crown size={16} />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-widest jb-cinema-gold">
                    Focal Scene · Live Showroom Vault
                  </div>
                  <div className="text-sm font-bold jb-cinema-ink">
                    POS Counter + Bullion Engine
                  </div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#22c55e]/15 border border-[#4ade80]/30 jb-cinema-emerald text-[10px] font-bold tracking-wide">
                ONLINE · SYNCED
              </span>
            </div>

            {/* Live Rates Shelf */}
            <div className="grid grid-cols-3 gap-2.5 text-center">
              {[
                { label: "24K Gold /10g", price: "₹1,50,000", tone: "jb-cinema-ink" },
                { label: "22K Gold /10g", price: "₹1,37,500", tone: "jb-cinema-gold" },
                { label: "999 Silver /kg", price: "₹95,000", tone: "jb-cinema-ink" },
              ].map((rate) => (
                <div
                  key={rate.label}
                  className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5"
                >
                  <div className="text-[10px] jb-cinema-subtle">{rate.label}</div>
                  <div className={`text-xs sm:text-sm font-bold num-tabular mt-0.5 ${rate.tone}`}>
                    {rate.price}
                  </div>
                </div>
              ))}
            </div>

            {/* Sample Exploded Line Item & Statutory Verification */}
            <div className="rounded-xl jb-cinema-viewport border border-white/10 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 font-semibold jb-cinema-ink">
                <span className="truncate">22K Bridal Haram · HUID 9F3A1C</span>
                <span className="num-tabular shrink-0 jb-cinema-gold">24.850 g</span>
              </div>
              <div className="flex justify-between jb-cinema-muted">
                <span>Metal Value + Making (12%)</span>
                <span className="num-tabular">₹2,84,200</span>
              </div>
              <div className="flex justify-between jb-cinema-muted">
                <span>CGST 1.5% + SGST 1.5% (HSN 711319)</span>
                <span className="num-tabular">₹8,526</span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-white/10 font-bold jb-cinema-emerald">
                <span>RTGS / UPI · PAN Verified · GL Posted</span>
                <span className="num-tabular text-sm">₹2,92,726</span>
              </div>
            </div>

            {/* Foreground Floating Depth Chips */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] jb-cinema-muted">
              <span className="inline-flex items-center gap-1.5">
                <QrCode size={13} className="jb-cinema-gold" /> Code-128 Tag &amp; 80mm Receipt
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Smartphone size={13} className="jb-cinema-emerald" /> API 36 Android Companion
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Scroll Prompt */}
      <div className="relative z-10 pb-6 flex justify-center">
        <a
          href="#architecture"
          className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-white/15 bg-white/[0.04] text-[11px] font-semibold jb-cinema-muted hover:!text-white transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#e9c46a] animate-pulse" />
          <span>Scroll camera for Exploded Architecture</span>
        </a>
      </div>
    </section>
  );
};

interface ExplodedLayerSpec {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  badge: string;
  summary: string;
  highlights: string[];
  icon: React.ComponentType<{ size?: number; className?: string }>;
  accentClass: string;
}

const EXPLODED_LAYERS: ExplodedLayerSpec[] = [
  {
    id: "surface",
    code: "LAYER 01",
    title: "Counter POS & Android Touch Surface",
    subtitle: "Web Browser Workspace + Native Kotlin Compose App",
    badge: "< 20s Billing",
    summary:
      "Fast touchscreen & keyboard billing engineered so shop owners never wait for an accountant at the rush counter.",
    highlights: [
      "One-tap Chain / Ring / Earring / Nosepin presets & live 24K/22K/18K/Silver rates",
      "Camera & USB barcode scanning, ESC/POS thermal bills, and TSPL tag printing",
    ],
    icon: Calculator,
    accentClass: "text-[#e9c46a] border-[#e9c46a]/35 bg-[#e9c46a]/10",
  },
  {
    id: "statutory",
    code: "LAYER 02",
    title: "Indian Tax & Statutory Shield",
    subtitle: "Income-tax Act 2025 + CGST Rule 46(b) + GSTR-1 3.0.4",
    badge: "2026 Ready",
    summary:
      "Server-enforced compliance gates protect your showroom from cash penalties, missing PAN disclosures, and invalid GST invoice sequences.",
    highlights: [
      "Section 186 ₹2,00,000 cumulative daily cash guard across split bills",
      "Automatic Rule 159 / Form 97 PAN prompt & <=16-character FY tax series",
    ],
    icon: ShieldCheck,
    accentClass: "text-[#4ade80] border-[#4ade80]/35 bg-[#4ade80]/10",
  },
  {
    id: "custody",
    code: "LAYER 03",
    title: "Vault, Inventory & Sarafa Operations",
    subtitle: "Serialized HUID + Bulk Lots + Karigar + Girvi + Jangad",
    badge: "0.001g Custody",
    summary:
      "Every milligram in showcase trays, locker vaults, artisan workshops, and wholesale approval memos stays reconcilable at all times.",
    highlights: [
      "Serialized piece locking across counters + weighted bulk-lot deductions",
      "Fine-gold Karigar metal custody, Girvi interest schedules & Len-Den returns",
    ],
    icon: Package,
    accentClass: "text-sky-300 border-sky-400/35 bg-sky-400/10",
  },
  {
    id: "ledger",
    code: "LAYER 04",
    title: "Double-Entry Ledger & Offline Sync Core",
    subtitle: "Atomic Debit = Credit Journals + IndexedDB / Room Outbox",
    badge: "ACID + Idempotent",
    summary:
      "If the internet drops mid-sale, JewelBill stores provisional receipts safely offline and replays them with UUID idempotency locks.",
    highlights: [
      "Zero partial writes: invoice, stock deduction & GL posting commit atomically",
      "IST multi-shift denomination cash closing & immutable reversal vouchers",
    ],
    icon: WifiOff,
    accentClass: "text-violet-300 border-violet-400/35 bg-violet-400/10",
  },
  {
    id: "vault",
    code: "LAYER 05",
    title: "Multi-Tenant Security & SaaS Isolation",
    subtitle: "Tenant Scoped Vault + Ed25519 Signed Leases + Super Admin",
    badge: "Row Isolated",
    summary:
      "Strict business-level data isolation, role permissions for Owner/Manager/Accountant/Staff, and encrypted offline entitlement verification.",
    highlights: [
      "Per-staff salted bcrypt PINs, Email OTP verification & granular RBAC",
      "30-day self-serve trial onboarding + instant plan upgrades via Super Admin",
    ],
    icon: Lock,
    accentClass: "text-rose-300 border-rose-400/35 bg-rose-400/10",
  },
];

/**
 * Interactive Scroll-Camera & Exploded View Architecture Explorer.
 * Smoothly pulls layers apart in 3D space as the user scrolls or taps controls,
 * adapting cleanly from 1920px desktop sticky stage to 360px phone cards.
 */
export const ExplodedArchitectureStage: React.FC = () => {
  const containerRef = useRef<HTMLElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewMode, setViewMode] = useState<"auto" | "exploded" | "assembled">("auto");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) {
      setViewMode("exploded");
      return;
    }

    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const el = containerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const scrollable = Math.max(1, el.offsetHeight - window.innerHeight * 0.75);
        const passed = Math.min(scrollable, Math.max(0, window.innerHeight * 0.35 - rect.top));
        const pct = Math.min(1, Math.max(0, passed / scrollable));
        setScrollProgress(pct);

        if (viewMode === "auto") {
          const step = Math.min(
            EXPLODED_LAYERS.length - 1,
            Math.floor(pct * EXPLODED_LAYERS.length)
          );
          setActiveIndex(step);
        }
      });
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [viewMode]);

  const effectiveExplosion =
    viewMode === "assembled"
      ? 0
      : viewMode === "exploded"
      ? 1
      : Math.min(1, 0.25 + scrollProgress * 0.85);

  const activeLayer = EXPLODED_LAYERS[activeIndex];
  const ActiveIcon = activeLayer.icon;

  return (
    <section
      ref={containerRef}
      id="architecture"
      className="jb-cinema-stage relative border-b border-white/10 py-16 sm:py-24"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Section Heading + View Mode Controls */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest jb-cinema-gold">
              <Layers size={14} />
              <span>Scroll Camera · Exploded Stack Inspection</span>
            </div>
            <h2 className="font-brand-house text-2xl sm:text-4xl font-bold jb-cinema-ink">
              See how every layer inside JewelBill locks together without gaps.
            </h2>
            <p className="text-sm jb-cinema-muted">
              Scroll to pull the camera out into an exploded 5-layer architecture, or tap any
              layer directly below.
            </p>
          </div>

          <div className="inline-flex items-center p-1 rounded-xl border border-white/15 bg-white/[0.04] self-start">
            {(
              [
                { id: "auto", label: "Scroll Camera" },
                { id: "exploded", label: "Exploded" },
                { id: "assembled", label: "Assembled" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setViewMode(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  viewMode === opt.id
                    ? "bg-[#e9c46a] text-[#111216] shadow-sm"
                    : "jb-cinema-muted hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Desktop Split Camera Stage + Mobile/Tablet Accessible Stack */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left: Layer Story Selector List */}
          <div className="lg:col-span-5 space-y-3">
            {EXPLODED_LAYERS.map((layer, idx) => {
              const Icon = layer.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => {
                    setViewMode("exploded");
                    setActiveIndex(idx);
                  }}
                  className={`w-full text-left p-4 rounded-2xl border transition-all duration-300 cursor-pointer ${
                    isSelected
                      ? "jb-cinema-glass border-[#e9c46a]/50 scale-[1.01]"
                      : "border-white/10 bg-white/[0.025] hover:bg-white/[0.05] opacity-80 hover:opacity-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${layer.accentClass}`}
                      >
                        <Icon size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold tracking-widest uppercase jb-cinema-subtle">
                          {layer.code}
                        </div>
                        <div className="text-sm font-bold jb-cinema-ink truncate">
                          {layer.title}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-white/15 bg-white/[0.05] jb-cinema-muted shrink-0">
                      {layer.badge}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: 3D Exploded Camera Viewport + Focused Depth Detail */}
          <div className="lg:col-span-7 lg:sticky lg:top-24 space-y-5">
            {/* 3D Camera Stack */}
            <div
              className="relative rounded-3xl border border-white/10 jb-cinema-viewport p-5 sm:p-8 overflow-hidden"
              style={{ perspective: "1300px" }}
            >
              {/* Camera status bar */}
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono jb-cinema-subtle mb-5">
                <span className="truncate">CAM · 35MM F/1.8 · FOCUS: {activeLayer.code}</span>
                <span className="jb-cinema-gold shrink-0">
                  EXPLODED {Math.round(effectiveExplosion * 100)}%
                </span>
              </div>

              {/* Exploded Stack Planes (vertical flex on phones, true 3D CSS layers on sm+/tablet/desktop) */}
              <div
                className="relative mx-auto max-w-lg transition-transform duration-500 ease-out space-y-2.5 sm:space-y-0 jb-exploded-stage"
                style={
                  {
                    "--jb-stage-min-h": `${305 + Math.round(effectiveExplosion * 205)}px`,
                    "--jb-stage-tilt": `rotateX(${(10 + effectiveExplosion * 12).toFixed(1)}deg) rotateZ(${(-2 + effectiveExplosion * 2).toFixed(1)}deg)`,
                  } as React.CSSProperties
                }
              >
                {EXPLODED_LAYERS.map((layer, idx) => {
                  const Icon = layer.icon;
                  const isFocused = idx === activeIndex;
                  const yOffset = Math.round(idx * (44 + effectiveExplosion * 52));
                  const scale = isFocused ? 1.02 : 0.96;
                  const distanceFromFocus = Math.abs(idx - activeIndex);

                  return (
                    <div
                      key={layer.id}
                      onClick={() => {
                        setViewMode("exploded");
                        setActiveIndex(idx);
                      }}
                      className={`jb-exploded-layer rounded-2xl border px-4 py-3 cursor-pointer transition-all duration-500 ease-out ${
                        isFocused
                          ? "jb-cinema-glass border-[#e9c46a]/65 z-20"
                          : "jb-cinema-subcard border-white/10 z-10 hover:border-white/30"
                      }`}
                      style={
                        {
                          "--jb-layer-y": `${yOffset}px`,
                          "--jb-layer-z": `${isFocused ? 24 : -distanceFromFocus * 12}px`,
                          "--jb-layer-scale": `${scale}`,
                          opacity: isFocused ? 1 : Math.max(0.5, 0.9 - distanceFromFocus * 0.13),
                          filter:
                            !isFocused && effectiveExplosion > 0.2
                              ? `blur(${Math.min(1.4, distanceFromFocus * 0.45)}px)`
                              : "none",
                        } as React.CSSProperties
                      }
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${layer.accentClass}`}
                          >
                            <Icon size={15} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono jb-cinema-gold">
                              {layer.code}
                            </div>
                            <div className="text-xs sm:text-sm font-bold jb-cinema-ink truncate">
                              {layer.title}
                            </div>
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold jb-cinema-emerald shrink-0">
                          {isFocused ? "FOCUSED" : layer.badge}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Active Layer Inspector Drawer Card */}
            <div className="rounded-2xl jb-cinema-glass p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${activeLayer.accentClass}`}
                  >
                    <ActiveIcon size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-widest jb-cinema-gold">
                      {activeLayer.code} · {activeLayer.subtitle}
                    </div>
                    <h3 className="text-base font-bold jb-cinema-ink">{activeLayer.title}</h3>
                  </div>
                </div>
              </div>
              <p className="text-xs sm:text-sm jb-cinema-muted leading-relaxed">
                {activeLayer.summary}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {activeLayer.highlights.map((pt) => (
                  <div
                    key={pt}
                    className="flex items-start gap-2 rounded-xl bg-white/[0.04] border border-white/10 p-3 text-xs jb-cinema-ink"
                  >
                    <Check size={14} className="jb-cinema-emerald shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
