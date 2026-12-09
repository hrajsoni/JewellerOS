import React from "react";
import Link from "next/link";
import { Shield, ArrowLeft, Lock, CheckCircle2, UserCheck } from "lucide-react";

export const metadata = {
  title: "Privacy Policy (DPDP Act 2023) · JewelBill & JewelleryOS",
  description: "Privacy Policy and Data Protection Notice under the Digital Personal Data Protection Act, 2023.",
};

export default function PrivacyPage() {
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
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-emerald)]" />
            <span className="text-xs font-mono uppercase tracking-widest text-[var(--accent-emerald)]">Data Governance</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Privacy Policy & Data Protection Notice</h1>
          <p className="text-xs text-[var(--text-tertiary)]">
            Compliant with Digital Personal Data Protection (DPDP) Act, 2023 & Information Technology (Reasonable Security Practices) Rules, 2011
          </p>
        </div>

        {/* Content */}
        <div className="max-w-none space-y-6 text-sm text-[var(--text-secondary)] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-400" /> 1. Data Fiduciary & Scope
            </h2>
            <p>
              JewelBill (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;platform&rdquo;) operates as a Data Processor on behalf of the registered Merchant (&ldquo;Jeweller&rdquo; / &ldquo;Data Fiduciary&rdquo;) and as an independent Data Fiduciary with respect to merchant account profiles and billing information. This policy governs how personal and financial data is ingested, processed, protected, and retained.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-400" /> 2. Personal Data We Collect
            </h2>
            <p>
              Depending on whether you are a subscribing merchant or a retail jewellery customer, we collect:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li><strong>Merchant Profile:</strong> Full name, verified mobile number, business email, business address, GSTIN, PAN, bank payout coordinates, and subscription invoices.</li>
              <li><strong>Retail Jewellery Customers (Collected by Merchant):</strong> Customer full name, contact phone number, billing address, Place of Supply state code, Aadhaar UID (strictly masked in compliance with UIDAI guidelines), and Permanent Account Number (PAN) when required under Rule 114B.</li>
              <li><strong>Artisans & Staff:</strong> Employee names, contact phone, attendance logs, salted bcrypt-hashed PIN codes, and salary advance records.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-400" /> 3. Lawful Purpose of Processing
            </h2>
            <p>
              Personal data is processed strictly for legitimate uses defined under the DPDP Act 2023:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li>Generating statutory Goods and Services Tax (GST) invoices compliant with Rule 46 of CGST Rules, 2017.</li>
              <li>Compiling government GSTR-1 offline tool JSON payloads for GST portal filing.</li>
              <li>Managing physical vault security, HUID hallmarking tracking, and artisan job cards.</li>
              <li>Dispatching transactional tax invoices, Girvi pawn tickets, and delivery notices via WhatsApp and SMS.</li>
              <li>Facilitating verified merchant subscription payments through RBI-regulated payment gateways.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-400" /> 4. Security Practices & Cryptographic Protection
            </h2>
            <p>
              We implement industry-grade technical and organizational security measures:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li><strong>Zero-Trust Session Cryptography:</strong> All merchant and staff authentication sessions are signed with HMAC SHA-256 tokens using high-entropy production keys.</li>
              <li><strong>Encryption at Rest & Transit:</strong> All database data is stored in AWS US-East-2 with AES-256 encryption at rest and TLS 1.3 encryption in transit.</li>
              <li><strong>Anti-Double-Selling Transaction Locks:</strong> Physical inventory transfers are executed inside atomic ACID transactions with row-level locks.</li>
              <li><strong>Masked Aadhaar & PAN Storage:</strong> Sensitive identity identifiers are sanitized and never exposed in unauthenticated API endpoints.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-400" /> 5. Rights of Data Principals (DPDP Act 2023)
            </h2>
            <p>
              Under Chapter III of the Digital Personal Data Protection Act, 2023, data principals enjoy:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li><strong>Right to Access:</strong> The right to request a summary of personal data being processed.</li>
              <li><strong>Right to Correction & Erasure:</strong> The right to correct inaccurate or outdated information, or request deletion of data subject to statutory tax retention rules (Section 36 of CGST Act requires keeping records for 72 months).</li>
              <li><strong>Right of Grievance Redressal:</strong> The right to readily available grievance redressal through our designated Grievance Officer.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-400" /> 6. Grievance Redressal Officer
            </h2>
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] text-xs space-y-1">
              <p><strong>Designation:</strong> Data Protection & Grievance Redressal Officer</p>
              <p><strong>Name:</strong> Compliance Directorate, JewelBill Operations</p>
              <p><strong>Email:</strong> compliance@jewelbill.in / support@jewelbill.in</p>
              <p><strong>Address:</strong> 142 Sarafa Bazar, M.I. Road, Jaipur, Rajasthan 302001, India</p>
              <p><strong>Response Timeline:</strong> Within 48 hours of receipt of formal notice.</p>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="pt-6 border-t border-white/[0.08] flex flex-wrap items-center justify-between text-xs text-neutral-400">
          <p>© 2026 JewelBill (JewelleryOS). All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/terms" className="hover:text-emerald-400">Terms of Service</Link>
            <Link href="/refund-policy" className="hover:text-emerald-400">Refund Policy</Link>
            <Link href="/contact" className="hover:text-emerald-400">Contact Us</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
