"use client";

import React from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { SHOWROOM_CHAPTERS } from "./chapters/chapters.config";
import { ChapterSection } from "./chapters/ChapterSection";
import { ScrollProgressProvider } from "./ScrollProgressProvider";
import { ShowroomLoader } from "./ShowroomLoader";
import { ShowroomNav } from "./Nav";
import { StickyCta } from "./StickyCta";
import { ScrollVideoLayer } from "./video/ScrollVideoLayer";
import { ProofSection } from "./proof/ProofSection";
import { FAQ } from "./proof/FAQ";
import { DemoForm } from "./proof/DemoForm";
import {
  LandingDirectLoginSection,
  LandingPlanSelectButton,
} from "../marketing/LandingNavAuthCta";
import type { PublicPlanSummary } from "../marketing/JewelBillLanding";

export const LandingShell: React.FC<{ plans: PublicPlanSummary[] }> = ({ plans }) => {
  return (
    <ScrollProgressProvider>
      <div className="relative min-h-screen bg-[#0B0B0C] text-[#F4E9D8] selection:bg-[#C8A45C] selection:text-[#0B0B0C]">
        {/* Skip Navigation Link for Keyboard & Screen Reader Users */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#C8A45C] focus:text-[#0B0B0C] focus:font-bold focus:outline-none focus:ring-2 focus:ring-[#F4E9D8]"
        >
          Skip to showroom walkthrough
        </a>

        {/* 0. Preloader — "Opening the showroom…" (fast reveal + Skip intro) */}
        <ShowroomLoader />

        {/* Scroll-Synced Full-Bleed Showroom Video + Poster Layer (3D R3F unmounted) */}
        <ScrollVideoLayer />

        {/* Global Persistent Header Navigation */}
        <ShowroomNav />

        {/* Scrolling Showroom DOM Journey */}
        <main id="main" className="relative z-10">
          {SHOWROOM_CHAPTERS.map((chapter) => (
            <ChapterSection key={chapter.id} chapter={chapter} />
          ))}

          {/* Claim-Safe Proof Section */}
          <ProofSection />

          {/* Commercial Pricing Tiers */}
          <section
            id="pricing"
            aria-labelledby="pricing-title"
            className="relative z-10 border-t border-white/10 bg-[#0D0E12] py-16 sm:py-20"
          >
            <div className="max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12 space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#C8A45C]">
                    Transparent Showroom Plans
                  </div>
                  <h2 id="pricing-title" className="font-brand-house text-2xl sm:text-3xl font-bold text-[#F4E9D8]">
                    Start with a free trial. Upgrade when your showroom grows.
                  </h2>
                </div>
                <p className="text-xs text-[#F4E9D8]/65">
                  Prices exclude 18% SAC 998314 GST · Cancel anytime · Full JSON ownership
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                {plans.map((plan) => (
                  <div
                    key={plan.id}
                    className={`p-5 rounded-2xl border flex flex-col justify-between space-y-5 bg-[#0B0B0C]/90 ${
                      plan.slug === "growth"
                        ? "border-[#C8A45C] shadow-[0_16px_44px_-16px_rgba(200,164,92,0.35)]"
                        : "border-white/12"
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-bold text-[#F4E9D8]">{plan.name}</h3>
                        {plan.badge && (
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#C8A45C]/15 text-[#C8A45C] border border-[#C8A45C]/35">
                            {plan.badge}
                          </span>
                        )}
                      </div>
                      {plan.description && (
                        <p className="text-xs text-[#F4E9D8]/70 min-h-[32px]">
                          {plan.description}
                        </p>
                      )}
                      <div className="pt-2 border-t border-white/10">
                        <div className="text-2xl font-bold num-tabular text-[#F4E9D8]">
                          {plan.monthlyPrice === 0
                            ? "₹0"
                            : `₹${plan.monthlyPrice.toLocaleString("en-IN")}`}
                          <span className="text-xs font-normal text-[#F4E9D8]/60">
                            {plan.monthlyPrice === 0 ? ` / ${plan.trialDays} days` : " / month"}
                          </span>
                        </div>
                        {plan.yearlyPrice ? (
                          <div className="text-[11px] text-[#C8A45C] mt-0.5 num-tabular">
                            ₹{plan.yearlyPrice.toLocaleString("en-IN")} billed yearly
                          </div>
                        ) : null}
                      </div>
                      <ul className="space-y-1.5 text-xs text-[#F4E9D8]/80 pt-1">
                        {plan.highlights.map((h) => (
                          <li key={h} className="flex items-start gap-2">
                            <Check size={13} className="text-[#4ADE80] shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <LandingPlanSelectButton
                      label={plan.monthlyPrice === 0 ? `Start ${plan.trialDays}-Day Trial` : `Choose ${plan.name}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Accessible FAQ */}
          <FAQ />

          {/* Final 20-Minute Demo Form + WhatsApp Close */}
          <DemoForm />

          {/* Direct Showroom Login & Trial Portal (preserved seamlessly for immediate users) */}
          <section
            id="login"
            aria-labelledby="direct-login-title"
            className="relative z-10 border-t border-white/10 bg-[#0B0B0C] py-16 sm:py-20"
          >
            <div className="max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
              <div className="lg:col-span-5 space-y-4">
                <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#C8A45C]">
                  Showroom Portal &amp; Free Trial
                </div>
                <h2 id="direct-login-title" className="font-brand-house text-2xl sm:text-3xl font-bold text-[#F4E9D8]">
                  Already a JewelBill showroom? Sign in directly or start your trial.
                </h2>
                <p className="text-sm text-[#F4E9D8]/75 leading-relaxed">
                  Owners, Managers, Cashiers, and Salespersons can sign in via Staff PIN or Email
                  OTP to enter `/dashboard` and `/pos` right away.
                </p>
              </div>
              <div className="lg:col-span-7 text-[var(--text-primary)]">
                <LandingDirectLoginSection />
              </div>
            </div>
          </section>
        </main>

        {/* Footer */}
        <footer className="relative z-10 border-t border-white/10 bg-[#0B0B0C] pb-20 md:pb-8">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#F4E9D8]/70">
            <div>
              <div className="font-brand-house font-bold text-sm text-[#F4E9D8]">
                JewelBill · Showroom-to-Vault Operating System
              </div>
              <div className="text-[11px] text-[#F4E9D8]/70 mt-0.5">
                Built for Indian jewellers · Web &amp; Native Android
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px]">
              <Link href="/dashboard" className="hover:text-[#C8A45C] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]">
                Showroom Dashboard
              </Link>
              <Link href="/terms" className="hover:text-[#C8A45C] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]">
                Terms
              </Link>
              <Link href="/privacy" className="hover:text-[#C8A45C] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]">
                Privacy (DPDP)
              </Link>
              <Link href="/refund-policy" className="hover:text-[#C8A45C] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]">
                Refund Policy
              </Link>
              <Link href="/cancellation-policy" className="hover:text-[#C8A45C] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]">
                Cancellation
              </Link>
              <Link href="/contact" className="hover:text-[#C8A45C] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]">
                Contact &amp; Support
              </Link>
              <Link href="/admin/login" className="text-[#F4E9D8]/70 hover:text-[#C8A45C] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C]">
                Platform Admin
              </Link>
            </div>
          </div>
        </footer>

        <StickyCta />
      </div>
    </ScrollProgressProvider>
  );
};
