"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, Crown, Menu, X } from "lucide-react";
import { useAuth } from "../../modules/auth/AuthContext";
import { useShowroom } from "../../context/ShowroomContext";
import { ThemeSelector } from "../glass/ThemeSelector";
import { scrollState } from "./three/scrollState";
import { useSceneStore } from "./three/useSceneStore";
import { trackLandingEvent } from "./analytics";

const LoginModal = dynamic(
  () => import("../auth/LoginModal").then((m) => m.LoginModal),
  { ssr: false }
);

export const ShowroomNav: React.FC = () => {
  const { isAuthenticated, isLoginModalOpen, openLoginModal } = useAuth();
  const { theme, setThemeMode } = useShowroom();
  const activeChapter = useSceneStore((s) => s.activeChapter);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const checkScroll = () => {
      setScrolled(scrollState.t > 0.03 || window.scrollY > 36);
    };
    checkScroll();
    window.addEventListener("scroll", checkScroll, { passive: true });
    return () => window.removeEventListener("scroll", checkScroll);
  }, []);

  const navLinks = [
    { label: "Product", href: "#entrance", activeId: "entrance" },
    { label: "Showroom tour", href: "#counter", activeId: "counter" },
    { label: "Modules", href: "#vault", activeId: "vault" },
    { label: "Security", href: "#proof", activeId: "proof" },
    { label: "Pricing", href: "#pricing", activeId: "pricing" },
  ];

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-40 h-[72px] transition-all duration-300 ${
          scrolled
            ? "bg-[#0B0B0C]/88 backdrop-blur-xl border-b border-white/10 shadow-lg"
            : "bg-gradient-to-b from-[#0B0B0C]/80 to-transparent border-b border-transparent"
        }`}
      >
        <div className="max-w-[1280px] h-full mx-auto px-4 sm:px-8 flex items-center justify-between gap-3">
          {/* Brand Logo */}
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#C8A45C] text-[#0B0B0C] flex items-center justify-center shadow-sm shrink-0">
              <Crown size={18} />
            </div>
            <div className="leading-tight">
              <span className="font-brand-house font-bold text-lg tracking-tight text-[#F4E9D8] block">
                JewelBill
              </span>
              <span className="text-[10px] font-medium uppercase tracking-widest text-[#C8A45C] hidden sm:block">
                Showroom to Vault OS
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav aria-label="Showroom navigation" className="hidden lg:flex items-center gap-6 text-xs font-semibold">
            {navLinks.map((lnk) => {
              const isActive = activeChapter === lnk.activeId;
              return (
                <a
                  key={lnk.label}
                  href={lnk.href}
                  className={`transition-colors ${
                    isActive
                      ? "text-[#C8A45C]"
                      : "text-[#F4E9D8]/80 hover:text-[#F4E9D8]"
                  }`}
                >
                  {lnk.label}
                </a>
              );
            })}
            <a href="#login" className="text-[#F4E9D8]/80 hover:text-[#C8A45C] transition-colors">
              Sign In
            </a>
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            <div className="hidden sm:block [&>div>button]:!bg-[#161820] [&>div>button]:!text-[#F4E9D8] [&>div>button]:!border-white/20 [&>div>button:hover]:!border-[#C8A45C]">
              <ThemeSelector
                theme={theme}
                onSelectTheme={setThemeMode}
                variant="pill"
                align="right"
              />
            </div>

            {isAuthenticated ? (
              <Link
                href="/dashboard"
                prefetch={true}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#C8A45C]/35 bg-[#C8A45C]/15 text-xs font-semibold text-[#C8A45C] hover:bg-[#C8A45C]/25 transition-colors"
              >
                <span>Open Showroom</span>
                <ArrowRight size={13} />
              </Link>
            ) : (
              <button
                type="button"
                onClick={openLoginModal}
                className="hidden sm:inline-flex items-center px-3 py-2 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-semibold text-[#F4E9D8] hover:border-[#C8A45C]/50 transition-colors cursor-pointer"
              >
                Sign In
              </button>
            )}

            <a
              href="#demo"
              onClick={() =>
                trackLandingEvent("cta_click", {
                  source: "navbar",
                  chapter: activeChapter,
                  label: "Book a showroom demo",
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-[#C8A45C] text-[#0B0B0C] text-xs font-bold shadow-sm hover:brightness-110 transition-all"
            >
              <span>Book demo</span>
              <ArrowRight size={13} />
            </a>

            <button
              type="button"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-xl border border-white/15 bg-white/[0.06] text-[#F4E9D8] cursor-pointer"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-[#0B0B0C]/96 border-b border-white/10 px-4 py-4 space-y-3 backdrop-blur-xl">
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              {navLinks.map((lnk) => (
                <a
                  key={lnk.label}
                  href={lnk.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-[#F4E9D8]"
                >
                  {lnk.label}
                </a>
              ))}
              <a
                href="#login"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2.5 rounded-xl bg-[#C8A45C]/15 border border-[#C8A45C]/30 text-[#C8A45C]"
              >
                Showroom Sign In
              </a>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <span className="text-xs text-[#F4E9D8]/70">Appearance Theme</span>
              <ThemeSelector
                theme={theme}
                onSelectTheme={setThemeMode}
                variant="pill"
                align="right"
              />
            </div>
          </div>
        )}
      </header>

      {isLoginModalOpen && <LoginModal />}
    </>
  );
};
