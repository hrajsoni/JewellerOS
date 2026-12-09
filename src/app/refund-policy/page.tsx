import React from "react";
import Link from "next/link";
import { RotateCcw, ArrowLeft, CheckCircle2, AlertCircle } from "lucide-react";

export const metadata = {
  title: "Refund & Cancellation Policy · JewelBill & JewelleryOS",
  description: "Official Refund and Cancellation Policy for JewelBill SaaS Subscriptions and Payment Gateways.",
};

export default function RefundPolicyPage() {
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
            <span className="text-xs font-mono uppercase tracking-widest text-[var(--accent-gold-text)]">Payment Protection</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Refund & Cancellation Policy</h1>
          <p className="text-xs text-[var(--text-tertiary)]">
            Effective Date: November 30, 2026 · Razorpay Gateway & SaaS Subscription Lifecycle
          </p>
        </div>

        {/* Content */}
        <div className="max-w-none space-y-6 text-sm text-[var(--text-secondary)] leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-cyan-400" /> 1. SaaS Subscription Cancellation
            </h2>
            <p>
              Merchants may cancel their monthly or annual JewelBill SaaS subscription at any time directly through the Showroom Settings &gt; Subscription Manager dashboard, or by emailing billing@jewelbill.in.
            </p>
            <p>
              When a subscription is cancelled, access to platform features remains active through the conclusion of the currently paid billing period (marked as <code>cancelAtPeriodEnd: true</code>). No further automated renewal charges will occur.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-cyan-400" /> 2. 7-Day Money-Back Guarantee
            </h2>
            <p>
              For all newly registered merchants upgrading to a paid plan for the first time, JewelBill provides a no-questions-asked <strong>7-Day Money-Back Guarantee</strong>. If you determine within seven (7) calendar days of your initial payment capture that the platform does not meet your showroom operational requirements, you are entitled to a full 100% refund of the net subscription amount.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-cyan-400" /> 3. Duplicate or Accidental Payment Claims
            </h2>
            <p>
              In the event that an online payment glitch or network interruption causes a duplicate charge for a single billing cycle, our automated gateway reconciler flags the duplicate reference. Upon verification, the redundant payment will be refunded immediately without deduction.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-cyan-400" /> 4. Refund Processing Timeline & Method
            </h2>
            <p>
              Approved refunds are initiated through the Razorpay Payment Gateway directly to the original payment source:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li><strong>UPI (PhonePe, Google Pay, Paytm):</strong> Typically credited within 24 to 48 banking hours.</li>
              <li><strong>Net Banking & RuPay Cards:</strong> Credited within 2 to 4 business days.</li>
              <li><strong>Visa / Mastercard Credit & Debit Cards:</strong> Credited within 5 to 7 business days, depending on issuing bank settlement cycles.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-cyan-400" /> 5. Non-Refundable Items
            </h2>
            <p>
              The following categories are non-refundable once provisioned:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-xs">
              <li>Custom on-premise hardware barcode scanners or Bluetooth thermal printers shipped to the showroom.</li>
              <li>Subscription renewal periods after the expiry of the 7-day money-back guarantee window.</li>
              <li>Consumed SMS/WhatsApp promotional message bundles.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <CheckCircle2 size={16} className="text-cyan-400" /> 6. Initiating a Refund Request
            </h2>
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] text-xs space-y-1">
              <p>To request a refund, please send an email with your registered showroom details:</p>
              <p><strong>To:</strong> billing@jewelbill.in / support@jewelbill.in</p>
              <p><strong>Subject:</strong> Refund Request - [Your Showroom Name] - [Order ID / Payment ID]</p>
              <p><strong>Support Helpline:</strong> +91 94140 12345 (Monday to Saturday, 10:00 AM - 7:00 PM IST)</p>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="pt-6 border-t border-white/[0.08] flex flex-wrap items-center justify-between text-xs text-neutral-400">
          <p>© 2026 JewelBill (JewelleryOS). All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/terms" className="hover:text-cyan-400">Terms of Service</Link>
            <Link href="/privacy" className="hover:text-cyan-400">Privacy Policy</Link>
            <Link href="/contact" className="hover:text-cyan-400">Contact Us</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
