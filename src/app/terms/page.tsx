import React from "react";
import Link from "next/link";
import { ShieldCheck, ArrowLeft, FileText, CheckCircle2 } from "lucide-react";

export const metadata = {
  title: "Terms of Service · JewelBill & JewelleryOS",
  description: "Terms and Conditions governing the use of JewelBill SaaS platform for jewellery retail and wholesale.",
};

export default function TermsPage() {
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
            <span className="text-xs font-mono uppercase tracking-widest text-[var(--accent-gold-text)]">Legal & Regulatory</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Terms and Conditions of Service</h1>
          <p className="text-xs text-[var(--text-tertiary)]">
            Effective Date: November 30, 2026 · Governing Law: Information Technology Act, 2000 & Indian Contract Act, 1872
          </p>
        </div>

        {/* Content */}
        <div className="max-w-none space-y-6 text-sm text-[var(--text-secondary)] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#DFC488]" /> 1. Acceptance of Terms
            </h2>
            <p>
              By accessing, registering with, or utilizing the JewelBill software platform (also referred to as &ldquo;JewelleryOS&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;, or &ldquo;our&rdquo;), you (&ldquo;Merchant&rdquo;, &ldquo;Jeweller&rdquo;, &ldquo;User&rdquo;) agree to be bound by these Terms of Service. If you are registering on behalf of a partnership, private limited company, or proprietorship showroom, you represent that you have statutory authority to bind the entity to these terms.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#DFC488]" /> 2. SaaS Subscription & Service Scope
            </h2>
            <p>
              JewelBill provides cloud-based inventory tracking, counter pricing engines, double-entry financial accounting, pawn brokering (Girvi) ledgers, artisan manufacturing reconciliation, and statutory GST tax invoice generation. Subscription plans are billed in advance on a monthly or annual cadence as designated during checkout.
            </p>
            <p>
              All subscription fees are subject to 18% Goods and Services Tax (GST) under Service Accounting Code (SAC) 998314. Statutory sequential B2B tax invoices in compliance with Rule 46 of the Central Goods and Services Tax Rules, 2017 are generated upon verified payment receipt.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#DFC488]" /> 3. Payment Processing & Gateway Terms
            </h2>
            <p>
              Online merchant subscription fees are processed securely through authorized Reserve Bank of India (RBI) licensed payment aggregators (including Razorpay Software Private Limited). By selecting online payment, you authorize our gateway partners to charge your selected credit card, debit card, Net Banking, or UPI handle.
            </p>
            <p>
              We do not store your raw card numbers or CVV. All electronic transactions are secured with cryptographic HMAC SHA-256 signatures and 256-bit TLS encryption.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#DFC488]" /> 4. Tenant Isolation & Data Sovereignty
            </h2>
            <p>
              JewelBill enforces cryptographic multi-tenant isolation. Each merchant operates within an isolated cryptographic boundary with tenant-scoped PostgreSQL indexes and row-level access control. A merchant shall not attempt to inspect, access, or manipulate data belonging to any other jeweller showroom.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#DFC488]" /> 5. Indian Tax & Sarafa Compliance Invariants
            </h2>
            <p>
              The Merchant acknowledges that JewelBill enforces Indian statutory compliance rules:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li>Section 15 of the CGST Act, 2017: Outward 3% GST is strictly computed on the gross supply value of jewellery, with old gold scrap exchanges treated as payment tender credits rather than tax deductions.</li>
              <li>Section 269ST of the Income Tax Act, 1961: Single-day or single-transaction cash collections of ₹2,00,000 or more are prohibited and trigger system warnings.</li>
              <li>Rule 114B of the Income Tax Rules, 1962: Customer PAN is mandatory for jewellery transactions exceeding ₹2,00,000.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#DFC488]" /> 6. Suspension and Termination
            </h2>
            <p>
              We reserve the right to suspend or terminate merchant accounts that engage in fraudulent chargebacks, cross-tenant penetration attempts, intentional bullion misreporting, or non-payment of subscription fees after the expiry of the applicable 7-day grace period.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-[#DFC488]" /> 7. Limitation of Liability & Jurisdiction
            </h2>
            <p>
              In no event shall JewelBill, its developers, or officers be liable for any indirect, incidental, or consequential damages arising from hardware printer malfunctions, internet service provider outages, or inaccurate manual bullion rate entries made by showroom cashiers.
            </p>
            <p>
              These Terms shall be governed by and construed in accordance with the laws of India. Any disputes arising hereunder shall be subject to the exclusive jurisdiction of the competent courts in Jaipur, Rajasthan, India.
            </p>
          </section>
        </div>

        {/* Footer */}
        <div className="pt-6 border-t border-white/[0.08] flex flex-wrap items-center justify-between text-xs text-neutral-400">
          <p>© 2026 JewelBill (JewelleryOS). All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-[#DFC488]">Privacy Policy</Link>
            <Link href="/refund-policy" className="hover:text-[#DFC488]">Refund Policy</Link>
            <Link href="/contact" className="hover:text-[#DFC488]">Contact Us</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
