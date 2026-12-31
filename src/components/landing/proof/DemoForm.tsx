"use client";

import React, { useRef, useState } from "react";
import { ArrowRight, CheckCircle2, MessageCircle } from "lucide-react";
import { trackLandingEvent } from "../analytics";

const WHATSAPP_URL =
  "https://wa.me/919999999999?text=Hi%20JewelBill%2C%20I%20would%20like%20to%20book%20a%2020-minute%20showroom%20demo.";

export const DemoForm: React.FC = () => {
  const [name, setName] = useState("");
  const [shopName, setShopName] = useState("");
  const [city, setCity] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [shopSize, setShopSize] = useState("single_counter");
  const [website, setWebsite] = useState(""); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmationId, setConfirmationId] = useState<string | null>(null);
  const startedRef = useRef(false);

  const handleFirstFocus = () => {
    if (!startedRef.current) {
      startedRef.current = true;
      trackLandingEvent("demo_form_start", { chapter: "demo" });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (name.trim().length < 2) {
      setErrorMsg("Please enter your full name.");
      return;
    }
    if (shopName.trim().length < 2) {
      setErrorMsg("Please enter your shop or showroom name.");
      return;
    }
    if (city.trim().length < 2) {
      setErrorMsg("Please enter your city.");
      return;
    }
    const cleanPhone = whatsapp.replace(/[\s\-()]/g, "");
    if (!/^(\+?91)?[6-9]\d{9}$/.test(cleanPhone) && !/^\+?[1-9]\d{8,14}$/.test(cleanPhone)) {
      setErrorMsg("Please enter a valid 10-digit WhatsApp mobile number.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/demo-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          shopName: shopName.trim(),
          city: city.trim(),
          whatsapp: cleanPhone,
          shopSize,
          website,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || "Unable to submit request. Please try WhatsApp below.");
        return;
      }

      setConfirmationId(data.confirmationId || "JB-DEMO");
      trackLandingEvent("demo_form_submit", { shopSize, city: city.trim() });
    } catch {
      setErrorMsg("Network error submitting form. Please message directly on WhatsApp.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="demo"
      aria-labelledby="demo-title"
      className="relative z-10 border-t border-white/10 bg-[#0D0E12] py-16 sm:py-24"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-5 space-y-4">
          <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#C8A45C]">
            Walk Through Your Own Shop
          </div>
          <h2 id="demo-title" className="font-brand-house text-2xl sm:text-4xl font-bold text-[#F4E9D8]">
            Book a 20-minute showroom demo
          </h2>
          <p className="text-sm text-[#F4E9D8]/75 leading-relaxed">
            We&apos;ll walk through your counter, vault, karigar and girvi flow — using your
            shop&apos;s real workflow on desktop and Android.
          </p>
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackLandingEvent("whatsapp_click", { source: "demo_section" })}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-[#197A56] bg-[#0F3D2E]/75 text-xs sm:text-sm font-semibold text-[#F4E9D8] hover:bg-[#0F3D2E] transition-colors"
          >
            <MessageCircle size={16} className="text-[#4ADE80]" />
            <span>WhatsApp us directly</span>
          </a>
        </div>

        <div className="lg:col-span-7">
          {confirmationId ? (
            <div className="rounded-2xl border border-[#197A56] bg-[#0F3D2E]/40 p-6 sm:p-8 space-y-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 size={24} className="text-[#4ADE80] shrink-0" />
                <div>
                  <div className="text-xs font-mono uppercase tracking-wider text-[#4ADE80]">
                    Demo Scheduled · Ref {confirmationId}
                  </div>
                  <h3 className="text-lg font-bold text-[#F4E9D8]">
                    Thank you, {name}. Your showroom walkthrough request is logged.
                  </h3>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-[#F4E9D8]/80">
                Our onboarding specialist will reach out on <strong>{whatsapp}</strong> to confirm
                a 20-minute slot tailored to <strong>{shopName}</strong> ({city}).
              </p>
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackLandingEvent("whatsapp_click", { source: "demo_confirmation" })}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C8A45C] text-[#0B0B0C] text-xs font-bold"
              >
                <MessageCircle size={14} />
                <span>Fast-track on WhatsApp</span>
              </a>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="rounded-2xl border border-[#C8A45C]/30 bg-[#0B0B0C]/90 p-5 sm:p-7 space-y-4 shadow-2xl"
            >
              {/* Invisible honeypot */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="demo-website">Website</label>
                <input
                  id="demo-website"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="demo-name" className="block text-xs font-semibold text-[#F4E9D8]/85 mb-1.5">
                    Your Name *
                  </label>
                  <input
                    id="demo-name"
                    type="text"
                    required
                    value={name}
                    onFocus={handleFirstFocus}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Rajesh Soni"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/15 text-sm text-[#F4E9D8] placeholder:text-white/35 focus:outline-none focus:border-[#C8A45C]"
                  />
                </div>
                <div>
                  <label htmlFor="demo-shop" className="block text-xs font-semibold text-[#F4E9D8]/85 mb-1.5">
                    Shop / Showroom Name *
                  </label>
                  <input
                    id="demo-shop"
                    type="text"
                    required
                    value={shopName}
                    onFocus={handleFirstFocus}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="Shree Ganesh Jewellers"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/15 text-sm text-[#F4E9D8] placeholder:text-white/35 focus:outline-none focus:border-[#C8A45C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="demo-city" className="block text-xs font-semibold text-[#F4E9D8]/85 mb-1.5">
                    City *
                  </label>
                  <input
                    id="demo-city"
                    type="text"
                    required
                    value={city}
                    onFocus={handleFirstFocus}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Jaipur"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/15 text-sm text-[#F4E9D8] placeholder:text-white/35 focus:outline-none focus:border-[#C8A45C]"
                  />
                </div>
                <div>
                  <label htmlFor="demo-whatsapp" className="block text-xs font-semibold text-[#F4E9D8]/85 mb-1.5">
                    WhatsApp Number *
                  </label>
                  <input
                    id="demo-whatsapp"
                    type="tel"
                    required
                    value={whatsapp}
                    onFocus={handleFirstFocus}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="98290 00000"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-white/15 text-sm text-[#F4E9D8] placeholder:text-white/35 focus:outline-none focus:border-[#C8A45C]"
                  />
                </div>
                <div>
                  <label htmlFor="demo-size" className="block text-xs font-semibold text-[#F4E9D8]/85 mb-1.5">
                    Shop Size
                  </label>
                  <select
                    id="demo-size"
                    value={shopSize}
                    onFocus={handleFirstFocus}
                    onChange={(e) => setShopSize(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#14161D] border border-white/15 text-sm text-[#F4E9D8] focus:outline-none focus:border-[#C8A45C]"
                  >
                    <option value="single_counter">1–2 Counters (Single Shop)</option>
                    <option value="multi_counter">3–8 Counters Showroom</option>
                    <option value="multi_branch">Multi-Branch Jewellery Chain</option>
                    <option value="wholesale_karigar">Wholesale / Sarafa / Karigar House</option>
                  </select>
                </div>
              </div>

              {errorMsg && (
                <div
                  id="demo-error"
                  role="alert"
                  aria-live="polite"
                  className="rounded-xl bg-[#7A1F2B]/35 border border-[#7A1F2B] px-3.5 py-2.5 text-xs text-[#F4E9D8]"
                >
                  {errorMsg}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#C8A45C] text-[#0B0B0C] text-xs sm:text-sm font-bold shadow-lg hover:brightness-110 disabled:opacity-60 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4E9D8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0D0E12]"
                >
                  <span>{submitting ? "Booking your demo..." : "Book demo"}</span>
                  <ArrowRight size={15} />
                </button>
                <span className="text-[11px] text-[#F4E9D8]/55">
                  20-minute live screen-share · No spam
                </span>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
};
