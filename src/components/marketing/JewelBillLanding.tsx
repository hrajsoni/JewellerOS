import React from "react";
import Link from "next/link";
import {
  Crown,
  Smartphone,
  MonitorSmartphone,
  Calculator,
  Package,
  Scale,
  Printer,
  WifiOff,
  ShieldCheck,
  BookOpen,
  Landmark,
  Hammer,
  FileSpreadsheet,
  Wrench,
  Users,
  Search,
  Sparkles,
  Check,
  QrCode,
  Layers,
  Zap,
} from "lucide-react";
import {
  LandingDirectLoginSection,
  LandingHeroActions,
  LandingPlanSelectButton,
  LandingThemeAndAuthNav,
} from "./LandingNavAuthCta";

export interface PublicPlanSummary {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  badge?: string | null;
  monthlyPrice: number;
  yearlyPrice?: number | null;
  trialDays: number;
  highlights: string[];
}

const CORE_MODULES = [
  {
    icon: Calculator,
    title: "Fast Showroom POS & Rate Board",
    summary:
      "Instant 24K, 22K, 18K, 14K, Silver, Platinum & Diamond billing with making %, ₹/g, fixed, wastage, old-gold exchange, split Cash/UPI/Card/Udhar, and automatic CGST/SGST vs IGST.",
    tag: "Core Counter",
  },
  {
    icon: Package,
    title: "Serialized + Bulk Weight Inventory",
    summary:
      "Tag single ornaments with HUID and Code-128 barcodes or manage bulk lots (chains, rings, uncounted nosepins) by total weight & optional piece counts.",
    tag: "Zero Mismatch",
  },
  {
    icon: Users,
    title: "Customer Khata & CRM Portal",
    summary:
      "Track udhar dues, booking advances, redemptions, PAN/Form 97 compliance records, WhatsApp digital receipts, and custom collection share links.",
    tag: "Khata Ledger",
  },
  {
    icon: BookOpen,
    title: "Double-Entry Accounting & Cash Closing",
    summary:
      "Every finalized bill, expense, purchase, or return posts a balanced Debit = Credit journal automatically, reconciled via IST multi-shift cash denomination closing.",
    tag: "Audit Ready",
  },
  {
    icon: Scale,
    title: "Full Metal Custody & Stock Audit",
    summary:
      "Every gram in showcase, vault, karigar workshop, repair counter, or external sold custody is accounted for with barcode-scan physical stock verification.",
    tag: "Gram Accurate",
  },
  {
    icon: ShieldCheck,
    title: "Indian Statutory & GST Governance",
    summary:
      "Income-tax Act 2025 Section 186 ₹2L cash receipt guard, Rule 159 PAN/Form 97 checks, Section 36(4) ₹10k threshold, PMLA ₹10L alerts, and GST 3.0.4 JSON export.",
    tag: "2026 Compliant",
  },
];

const SPECIALISED_MODULES = [
  {
    icon: Landmark,
    title: "Girvi / Gold Loans",
    desc: "Multi-ornament pledges, accrued interest, part principal repayment, release locks, and vault tracking.",
  },
  {
    icon: Hammer,
    title: "Karigar & Job Work",
    desc: "Fine-gold metal issue, finished intake back to showcase, scrap recovery, and wastage approvals.",
  },
  {
    icon: FileSpreadsheet,
    title: "Wholesale Jangad & Len-Den",
    desc: "Consignment memos, unsold return settlement, diff-wastage billing, and local wholesale purchases.",
  },
  {
    icon: Wrench,
    title: "Repairs & Rate-Locked Orders",
    desc: "Intake photos, customer public repair status link, custom bookings with gold rate lock, and POS redemption.",
  },
];

const EASE_OF_USE_PILLARS = [
  {
    icon: Zap,
    title: "Built for Owners, Not Accountants",
    desc: "One-tap item presets (Chain, Ring, Earring, Nosepin) and smart defaults let counter owners generate a GST bill in under 20 seconds.",
  },
  {
    icon: Search,
    title: "Command Search (Ctrl+K / Global Scan)",
    desc: "Jump instantly to any barcode, customer khata, invoice, Girvi loan, or Karigar card from anywhere in the web or Android app.",
  },
  {
    icon: WifiOff,
    title: "Works Even When Internet Drops",
    desc: "Native Room outbox on Android and IndexedDB outbox on Web queue provisional bills safely with idempotency keys and zero double-selling.",
  },
  {
    icon: Printer,
    title: "Direct 58mm/80mm & Tag Printing",
    desc: "Bluetooth ESC/POS & Network TCP receipts plus TSPL Code-128 jewelry barcode labels and cash-drawer kick — directly from your phone or PC.",
  },
];

export const JewelBillLanding: React.FC<{ plans: PublicPlanSummary[] }> = ({ plans }) => {
  return (
    <div className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] flex flex-col">
      {/* Top Public Header */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--surface-primary)]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] flex items-center justify-center shadow-sm shrink-0">
              <Crown size={18} />
            </div>
            <div className="leading-tight min-w-0">
              <div className="font-brand-house font-bold text-base sm:text-lg tracking-tight text-[var(--text-primary)]">
                JewelBill
              </div>
              <div className="text-[10px] font-medium uppercase tracking-widest text-[var(--accent-gold-text)] hidden sm:block">
                Web + Android Showroom ERP
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-[var(--text-secondary)]">
            <a href="#features" className="hover:text-[var(--text-primary)] transition-colors">
              Features
            </a>
            <a href="#platforms" className="hover:text-[var(--text-primary)] transition-colors">
              Web &amp; Android
            </a>
            <a href="#ease" className="hover:text-[var(--text-primary)] transition-colors">
              Ease of Use
            </a>
            <a href="#pricing" className="hover:text-[var(--text-primary)] transition-colors">
              Pricing
            </a>
            <a href="#login" className="hover:text-[var(--text-primary)] transition-colors">
              Sign In
            </a>
            <Link href="/contact" className="hover:text-[var(--text-primary)] transition-colors">
              Support
            </Link>
          </nav>

          <LandingThemeAndAuthNav />
        </div>
      </header>

      <main className="flex-1">
        {/* HERO SECTION */}
        <section className="relative overflow-hidden border-b border-[var(--border-subtle)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6 jb-page-enter">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] text-xs font-semibold">
                <Sparkles size={13} />
                <span>Indian Jewellery Billing · Web Cloud + Native Android App</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[var(--text-primary)] leading-[1.12]">
                Every gram, rupee, bill &amp; showcase tray{" "}
                <span className="text-[var(--accent-gold-text)]">always in sync.</span>
              </h1>

              <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
                JewelBill combines ultra-fast GST &amp; Cash-Memo counter billing, serialized HUID
                + bulk-weight inventory, Customer Khata, Karigar fine-gold custody, Girvi loans,
                and automated double-entry accounting across desktop browsers and an offline-capable
                Android app.
              </p>

              <LandingHeroActions />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                {[
                  { label: "Counter Speed", val: "< 20s Billing" },
                  { label: "Tax Ready", val: "GST 3.0.4 + Rule 159" },
                  { label: "Hardware", val: "Thermal & Barcode" },
                  { label: "Offline Mode", val: "Room + IndexedDB" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-3 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)]"
                  >
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-tertiary)] font-semibold">
                      {stat.label}
                    </div>
                    <div className="font-bold text-[var(--text-primary)] mt-0.5 num-tabular">
                      {stat.val}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Showroom Preview Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl p-5 sm:p-6 bg-[var(--surface-primary)] border border-[var(--border-strong)] shadow-[var(--glass-panel-shadow)] space-y-4">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-widest font-bold text-[var(--accent-gold-text)]">
                      Live Counter Preview
                    </div>
                    <div className="text-sm font-bold text-[var(--text-primary)]">
                      Bullion Board &amp; Unified Sync
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] text-[10px] font-bold">
                    WEB + ANDROID
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)]">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Gold 24K /10g</div>
                    <div className="text-sm font-bold text-[var(--text-primary)] num-tabular mt-0.5">
                      ₹1,50,000
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)]">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Gold 22K /10g</div>
                    <div className="text-sm font-bold text-[var(--accent-gold-text)] num-tabular mt-0.5">
                      ₹1,37,500
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)]">
                    <div className="text-[10px] text-[var(--text-tertiary)]">Silver 999 /kg</div>
                    <div className="text-sm font-bold text-[var(--text-primary)] num-tabular mt-0.5">
                      ₹95,000
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] space-y-2 text-xs">
                  <div className="flex justify-between font-semibold">
                    <span>22K Temple Bridal Necklace · HUID A92F1C</span>
                    <span className="num-tabular">24.850 g</span>
                  </div>
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>Metal + Making (12%) − Old Gold Exchange</span>
                    <span className="num-tabular">₹2,84,200</span>
                  </div>
                  <div className="flex justify-between text-[var(--text-secondary)]">
                    <span>CGST 1.5% + SGST 1.5% (HSN 711319)</span>
                    <span className="num-tabular">₹8,526</span>
                  </div>
                  <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-between font-bold text-[var(--accent-emerald)]">
                    <span>Server-Verified Total + Auto GL Journal</span>
                    <span className="num-tabular">₹2,92,726</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
                  <span className="inline-flex items-center gap-1">
                    <QrCode size={13} className="text-[var(--accent-gold-text)]" /> Code-128 Barcode + TSPL Tag
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Layers size={13} className="text-[var(--accent-emerald)]" /> 4 Liquid Glass Themes
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* DUAL PLATFORM (WEB + ANDROID) */}
        <section id="platforms" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-8">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-bold uppercase tracking-widest text-[var(--accent-gold-text)]">
              One Showroom Vault · Two Native Experiences
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
              Run your desktop counter on Web and mobile counters on Android.
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Both platforms share the exact same multi-tenant ledger, permissions, invoice rounding,
              and subscription rules — synced seamlessly in real time.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-6 rounded-2xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] flex items-center justify-center">
                  <MonitorSmartphone size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">JewelBill Web Workspace</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Desktop, laptop &amp; showroom tablet browser suite
                  </p>
                </div>
              </div>
              <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
                {[
                  "Authoritative financial & GST 3.0.4 compliance dashboard",
                  "A4 Tax Invoice PDFs, thermal receipts & TSPL tag studio",
                  "IndexedDB offline outbox recovery & conflict resolution console",
                  "Role-based access across Owner, Manager, Accountant & Salesperson",
                ].map((pt) => (
                  <li key={pt} className="flex items-start gap-2">
                    <Check size={14} className="text-[var(--accent-emerald)] shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-6 rounded-2xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-emerald-soft)] border border-[var(--accent-emerald-border)] text-[var(--accent-emerald)] flex items-center justify-center">
                  <Smartphone size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold">JewelBill Native Android App</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Kotlin Compose app for counter staff &amp; roaming exhibitions
                  </p>
                </div>
              </div>
              <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
                {[
                  "Camera & USB scanner gun barcode lookup + Code-128 tag generation",
                  "Direct Bluetooth, USB Host & Network TCP ESC/POS + TSPL printer support",
                  "Durable Room offline queue with UUID idempotency & Ed25519 license lease",
                  "Fast 1-tap staff PIN switch & responsive tablet split-pane layouts",
                ].map((pt) => (
                  <li key={pt} className="flex items-start gap-2">
                    <Check size={14} className="text-[var(--accent-emerald)] shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* CORE ERP & EXCLUSIVE FEATURES */}
        <section id="features" className="border-y border-[var(--border-subtle)] bg-[var(--surface-secondary)]/45">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-10">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-bold uppercase tracking-widest text-[var(--accent-gold-text)]">
                Complete Jewellery ERP Architecture
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                Built specifically for Indian jewellery operations — nothing generic.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {CORE_MODULES.map((mod) => {
                const Icon = mod.icon;
                return (
                  <div
                    key={mod.title}
                    className="p-5 rounded-2xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-3 hover:border-[var(--border-strong)] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="w-9 h-9 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold-text)] flex items-center justify-center">
                        <Icon size={18} />
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--surface-secondary)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                        {mod.tag}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">{mod.title}</h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{mod.summary}</p>
                  </div>
                );
              })}
            </div>

            {/* Specialised / Exclusive Sarafa Modules */}
            <div className="space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Specialised Sarafa Extensions (Controlled by Plan &amp; Feature Gates)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {SPECIALISED_MODULES.map((sp) => {
                  const Icon = sp.icon;
                  return (
                    <div
                      key={sp.title}
                      className="p-4 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-2"
                    >
                      <Icon size={17} className="text-[var(--accent-gold-text)]" />
                      <div className="text-xs font-bold text-[var(--text-primary)]">{sp.title}</div>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{sp.desc}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* EASE OF USE SECTION */}
        <section id="ease" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-8">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-bold uppercase tracking-widest text-[var(--accent-emerald)]">
              Exclusive Simplicity &amp; Speed
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
              Designed so any shop owner can run it without hiring a dedicated operator.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {EASE_OF_USE_PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="p-5 rounded-2xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] flex items-start gap-4"
                >
                  <div className="w-10 h-10 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--accent-gold-text)] flex items-center justify-center shrink-0">
                    <Icon size={18} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">{item.title}</h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* PRICING PLANS SECTION */}
        <section id="pricing" className="border-t border-[var(--border-subtle)] bg-[var(--surface-secondary)]/35">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-widest text-[var(--accent-gold-text)]">
                  Transparent Commercial Pricing
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                  Start with a Free Trial. Upgrade when your showroom scales.
                </h2>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Prices exclude 18% SAC 998314 GST · Cancel anytime · Full JSON data ownership
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className={`p-5 rounded-2xl bg-[var(--surface-primary)] border flex flex-col justify-between space-y-5 ${
                    plan.slug === "growth"
                      ? "border-[var(--accent-gold-border)] shadow-[var(--glass-panel-shadow)]"
                      : "border-[var(--border-subtle)]"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-[var(--text-primary)]">{plan.name}</h3>
                      {plan.badge && (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]">
                          {plan.badge}
                        </span>
                      )}
                    </div>
                    {plan.description && (
                      <p className="text-xs text-[var(--text-secondary)] min-h-[32px]">
                        {plan.description}
                      </p>
                    )}
                    <div className="pt-2 border-t border-[var(--border-subtle)]">
                      <div className="text-2xl font-bold num-tabular text-[var(--text-primary)]">
                        {plan.monthlyPrice === 0
                          ? "₹0"
                          : `₹${plan.monthlyPrice.toLocaleString("en-IN")}`}
                        <span className="text-xs font-normal text-[var(--text-tertiary)]">
                          {plan.monthlyPrice === 0 ? ` / ${plan.trialDays} days` : " / month"}
                        </span>
                      </div>
                      {plan.yearlyPrice ? (
                        <div className="text-[11px] text-[var(--accent-gold-text)] mt-0.5 num-tabular">
                          ₹{plan.yearlyPrice.toLocaleString("en-IN")} billed yearly
                        </div>
                      ) : null}
                    </div>
                    <ul className="space-y-1.5 text-xs text-[var(--text-secondary)] pt-1">
                      {plan.highlights.map((h) => (
                        <li key={h} className="flex items-start gap-2">
                          <Check size={13} className="text-[var(--accent-emerald)] shrink-0 mt-0.5" />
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

        {/* DIRECT SHOWROOM LOGIN & REGISTRATION SECTION */}
        <section id="login" className="border-t border-[var(--border-subtle)] bg-[var(--canvas-bg)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-18 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="text-xs font-bold uppercase tracking-widest text-[var(--accent-gold-text)]">
                Showroom Portal &amp; Free Trial Access
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                Sign in directly to your Showroom or launch a new store in 60 seconds.
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                Owners, Managers, Cashiers, and Salespersons can sign in via individual salted
                Security PIN or instant Email OTP. New jewellery showrooms get an immediate
                30-day full trial across Web &amp; Android with no card required.
              </p>
              <ul className="space-y-2 text-xs text-[var(--text-secondary)] pt-1">
                <li className="flex items-start gap-2">
                  <Check size={14} className="text-[var(--accent-emerald)] shrink-0 mt-0.5" />
                  <span>Role-isolated access (Owner, Manager, Cashier, Salesperson)</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check size={14} className="text-[var(--accent-emerald)] shrink-0 mt-0.5" />
                  <span>Same showroom credentials work seamlessly on JewelBill Android App</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check size={14} className="text-[var(--accent-emerald)] shrink-0 mt-0.5" />
                  <span>Instant OTP verification &amp; 1-click self-serve PIN reset</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-7">
              <LandingDirectLoginSection />
            </div>
          </div>
        </section>
      </main>

      {/* PUBLIC FOOTER */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--surface-primary)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[var(--text-secondary)]">
          <div>
            <div className="font-brand-house font-bold text-sm text-[var(--text-primary)]">
              JewelBill · Jewellery Intelligence &amp; Showroom ERP
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
              Made in India for Indian Retail &amp; Sarafa Showrooms
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <Link href="/dashboard" className="hover:text-[var(--text-primary)]">
              Showroom Login
            </Link>
            <Link href="/terms" className="hover:text-[var(--text-primary)]">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-[var(--text-primary)]">
              Privacy (DPDP)
            </Link>
            <Link href="/refund-policy" className="hover:text-[var(--text-primary)]">
              Refund Policy
            </Link>
            <Link href="/cancellation-policy" className="hover:text-[var(--text-primary)]">
              Cancellation
            </Link>
            <Link href="/contact" className="hover:text-[var(--text-primary)]">
              Contact &amp; Support
            </Link>
            <Link href="/admin/login" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
              Platform Admin
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
