"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useAuth } from "../../modules/auth/AuthContext";
import { useShowroom } from "../../context/ShowroomContext";
import { ThemeSelector } from "../glass/ThemeSelector";
import { ArrowRight, CheckCircle2, LogIn, ShieldCheck, Sparkles } from "lucide-react";

const LoginModal = dynamic(
  () => import("../auth/LoginModal").then((m) => m.LoginModal),
  { ssr: false }
);

const InlineAuthPanels = dynamic(
  () => import("../auth/LoginModal").then((m) => m.AuthPanels),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-3 py-6 animate-pulse">
        <div className="h-9 rounded-lg bg-[var(--surface-secondary)]" />
        <div className="h-11 rounded-lg bg-[var(--surface-secondary)]" />
        <div className="h-11 rounded-lg bg-[var(--surface-secondary)]" />
        <div className="h-10 rounded-lg bg-[var(--accent-gold-soft)]" />
      </div>
    ),
  }
);

export const LandingThemeAndAuthNav: React.FC = () => {
  const router = useRouter();
  const { isAuthenticated, isLoginModalOpen, openLoginModal } = useAuth();
  const { theme, setThemeMode } = useShowroom();
  const [openedHere, setOpenedHere] = useState(false);

  // Redirect cleanly to /dashboard once a user finishes logging in/signing up on the landing page
  useEffect(() => {
    if (openedHere && isAuthenticated) {
      router.push("/dashboard");
    }
  }, [openedHere, isAuthenticated, router]);

  return (
    <>
      <div className="flex items-center gap-2 sm:gap-2.5">
        <ThemeSelector
          theme={theme}
          onSelectTheme={setThemeMode}
          variant="pill"
          align="right"
        />

        {isAuthenticated ? (
          <Link
            href="/dashboard"
            prefetch={true}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold shadow-sm hover:opacity-90 transition-opacity"
          >
            <span>Open Showroom</span>
            <ArrowRight size={14} />
          </Link>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                setOpenedHere(true);
                openLoginModal();
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
            >
              <LogIn size={13} />
              <span>Showroom Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenedHere(true);
                openLoginModal();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold shadow-sm hover:opacity-90 transition-opacity"
            >
              <Sparkles size={13} />
              <span>Start Free Trial</span>
            </button>
          </>
        )}
      </div>

      {isLoginModalOpen && <LoginModal />}
    </>
  );
};

export const LandingHeroActions: React.FC = () => {
  const { isAuthenticated, openLoginModal } = useAuth();

  if (isAuthenticated) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/dashboard"
          prefetch={true}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-sm font-semibold shadow-md hover:opacity-90 transition-all"
        >
          <span>Enter Live Showroom</span>
          <ArrowRight size={16} />
        </Link>
        <Link
          href="/pos"
          prefetch={true}
          className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
        >
          <span>Launch Counter POS</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={openLoginModal}
        className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-sm font-semibold shadow-md hover:opacity-90 transition-all cursor-pointer"
      >
        <Sparkles size={15} />
        <span>Launch Your Showroom Free</span>
        <ArrowRight size={16} />
      </button>
      <a
        href="#login"
        className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
      >
        <LogIn size={15} />
        <span>Sign In Below</span>
      </a>
    </div>
  );
};

export const LandingPlanSelectButton: React.FC<{ label?: string }> = ({
  label = "Start Trial",
}) => {
  const { isAuthenticated, openLoginModal } = useAuth();
  const router = useRouter();

  return (
    <button
      type="button"
      onClick={() => {
        if (isAuthenticated) {
          router.push("/billing");
        } else {
          openLoginModal();
        }
      }}
      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
    >
      <span>{isAuthenticated ? "Manage Plan" : label}</span>
      <ArrowRight size={13} />
    </button>
  );
};

export const LandingDirectLoginSection: React.FC = () => {
  const { isAuthenticated, user, logout, authLoading } = useAuth();
  const router = useRouter();
  const prevAuthRef = useRef(isAuthenticated);

  // Redirect automatically to /dashboard only on an active sign-in/signup transition from `/`
  useEffect(() => {
    if (!prevAuthRef.current && isAuthenticated) {
      router.push("/dashboard");
    }
    prevAuthRef.current = isAuthenticated;
  }, [isAuthenticated, router]);

  if (!authLoading && isAuthenticated && user) {
    return (
      <div className="rounded-2xl glass-elevated p-6 sm:p-8 space-y-5 border border-[var(--accent-emerald-border)]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-border)] text-[var(--accent-emerald)] flex items-center justify-center shrink-0">
            <CheckCircle2 size={20} />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--accent-emerald)]">
              Showroom Session Active
            </div>
            <h3 className="text-lg font-bold text-[var(--text-primary)]">
              Signed in as {user.fullName} ({user.role})
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Your showroom workspace is ready. Jump directly to the Dashboard or Counter POS.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            href="/dashboard"
            prefetch={true}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold shadow-sm hover:opacity-90 transition-opacity"
          >
            <span>Open Showroom Dashboard</span>
            <ArrowRight size={14} />
          </Link>
          <Link
            href="/pos"
            prefetch={true}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors"
          >
            <span>Open Counter POS</span>
          </Link>
          <button
            type="button"
            onClick={logout}
            className="ml-auto text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-coral)] transition-colors cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl glass-elevated p-5 sm:p-7 space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div>
          <h3 className="text-base font-bold text-[var(--text-primary)]">
            Direct Showroom Sign In &amp; Trial Registration
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Sign in with Staff PIN or Email OTP, or create your 30-day free showroom workspace.
          </p>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border border-[var(--accent-emerald-border)] text-[10px] font-semibold shrink-0">
          <ShieldCheck size={12} />
          <span>HMAC + OTP Protected</span>
        </span>
      </div>

      <InlineAuthPanels isGateMode />
    </div>
  );
};
