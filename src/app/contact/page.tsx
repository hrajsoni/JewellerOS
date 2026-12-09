import React from "react";
import Link from "next/link";
import { Mail, Phone, MapPin, Clock, ArrowLeft, Store, ShieldCheck } from "lucide-react";

export const metadata = {
  title: "Contact Us & Grievance Redressal · JewelBill & JewelleryOS",
  description: "Official Contact and Support information for JewelBill jewellery management SaaS.",
};

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] py-10 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Navigation */}
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--accent-gold-text)] hover:underline"
        >
          <ArrowLeft size={14} /> Back to Showroom Dashboard
        </Link>

        {/* Header */}
        <div className="border-b border-[var(--border-subtle)] pb-6 space-y-2">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-gold)]" />
            <span className="text-xs font-mono uppercase tracking-widest text-[var(--accent-gold-text)]">Support & Grievances</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Contact Us & Grievance Directorate</h1>
          <p className="text-xs text-[var(--text-tertiary)]">
            Official merchant support, payment inquiries, hardware diagnostics, and statutory grievance redressal.
          </p>
        </div>

        {/* Contact Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/[0.06] space-y-3">
            <div className="w-10 h-10 rounded-xl bg-[#C5A059]/10 border border-[#C5A059]/20 text-[#DFC488] flex items-center justify-center">
              <Phone size={18} />
            </div>
            <h2 className="text-base font-semibold text-white">Merchant Telephone Support</h2>
            <p className="text-xs text-neutral-400">
              Immediate helpline for billing counters, printer connectivity, and daily cash closing issues.
            </p>
            <div className="pt-2 font-mono text-sm text-[#DFC488] font-semibold">
              +91 94140 12345
            </div>
            <div className="text-[11px] text-neutral-500 flex items-center gap-1.5">
              <Clock size={12} /> Monday to Saturday: 10:00 AM - 8:00 PM IST
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/[0.06] space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <Mail size={18} />
            </div>
            <h2 className="text-base font-semibold text-white">Email Communications</h2>
            <p className="text-xs text-neutral-400">
              For onboarding queries, enterprise multi-branch setups, data migrations, and billing assistance.
            </p>
            <div className="pt-2 font-mono text-xs text-emerald-400 font-semibold space-y-1">
              <div>support@jewelbill.in (General Support)</div>
              <div>billing@jewelbill.in (Payment Inquiries)</div>
            </div>
            <div className="text-[11px] text-neutral-500">
              Guaranteed response within 4 hours during business days.
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/[0.06] space-y-3 sm:col-span-2">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 flex items-center justify-center">
              <MapPin size={18} />
            </div>
            <h2 className="text-base font-semibold text-white">Showroom & Headquarters Location</h2>
            <p className="text-xs text-neutral-400">
              Operating Showroom & Technology Headquarters:
            </p>
            <div className="p-4 rounded-xl bg-black/40 border border-white/[0.04] text-xs font-mono text-neutral-300 space-y-1">
              <div className="font-bold text-white">Sandhya Jewellers / JewelBill Technologies</div>
              <div>142 Sarafa Bazar, M.I. Road</div>
              <div>Jaipur, Rajasthan 302001, India</div>
              <div>GSTIN: 08AAAAJ1234F1Z8</div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pt-6 border-t border-white/[0.08] flex flex-wrap items-center justify-between text-xs text-neutral-400">
          <p>© 2026 JewelBill (JewelleryOS). All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/terms" className="hover:text-[#DFC488]">Terms of Service</Link>
            <Link href="/privacy" className="hover:text-[#DFC488]">Privacy Policy</Link>
            <Link href="/refund-policy" className="hover:text-[#DFC488]">Refund Policy</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
