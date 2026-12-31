import React from "react";
import type { Metadata } from "next";
import prisma from "../lib/prisma";
import { JewelBillLanding, PublicPlanSummary } from "../components/marketing/JewelBillLanding";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JewelBill · Showroom-to-Vault Operating System for Indian Jewellers",
  description:
    "JewelBill brings GST-ready jewellery billing, HUID & bulk stock custody, karigar job work, girvi pledges, and accounts into one web and Android showroom platform.",
  keywords: [
    "jewellery billing software",
    "GST billing for jewellers",
    "karigar management",
    "girvi software",
    "Indian jewellery ERP",
  ],
  openGraph: {
    title: "JewelBill · Every gram. Every bill. Every promise.",
    description:
      "The showroom-to-vault operating system for Indian jewellers — billing, vault custody, karigar bench, girvi locker, and ledger-first accounting.",
    type: "website",
  },
};

const FALLBACK_PLANS: PublicPlanSummary[] = [
  {
    id: "fallback-trial",
    name: "Free Showroom Trial",
    slug: "trial",
    description: "Evaluate live POS billing, HUID inventory, and customer khata risk-free.",
    badge: "FREE TRIAL",
    monthlyPrice: 0,
    yearlyPrice: 0,
    trialDays: 14,
    highlights: [
      "Full POS billing + CGST/SGST/IGST",
      "Up to 3 staff accounts & 1 branch",
      "Code-128 tags + thermal printing",
    ],
  },
  {
    id: "fallback-starter",
    name: "Starter Counter",
    slug: "starter",
    description: "Single-branch retail jewellery billing, stock control, and accounting.",
    badge: null,
    monthlyPrice: 1999,
    yearlyPrice: 19990,
    trialDays: 14,
    highlights: [
      "POS billing, stock & customer khata",
      "Up to 5 staff accounts & 5,000 items",
      "IST cash closing & GSTR-1 export",
    ],
  },
  {
    id: "fallback-growth",
    name: "Growth Showroom",
    slug: "growth",
    description: "Complete showroom suite with Girvi, Karigar, Wholesale & Android Sync.",
    badge: "MOST POPULAR",
    monthlyPrice: 4999,
    yearlyPrice: 49990,
    trialDays: 14,
    highlights: [
      "All Core + Girvi, Karigar & Wholesale",
      "15 staff seats, 3 branches, 25,000 items",
      "Offline Android & Web sync console",
    ],
  },
  {
    id: "fallback-enterprise",
    name: "Enterprise Luxury",
    slug: "enterprise",
    description: "High-volume multi-branch jewellery groups with unlimited scale.",
    badge: "MULTI-BRANCH",
    monthlyPrice: 9999,
    yearlyPrice: 99990,
    trialDays: 14,
    highlights: [
      "Unlimited invoices & custom overrides",
      "Multi-branch transfers & approvals",
      "Priority concierge support desk",
    ],
  },
];

async function getPublishedPlans(): Promise<PublicPlanSummary[]> {
  try {
    const rows = await prisma.plan.findMany({
      where: { isPublished: true, isArchived: false },
      orderBy: { sortOrder: "asc" },
      include: { entitlements: true },
    });
    if (!rows || rows.length === 0) return FALLBACK_PLANS;

    return rows.map((p) => {
      const lim = (k: string) => p.entitlements.find((e) => e.featureKey === k)?.limitValue;
      const has = (k: string) => Boolean(p.entitlements.find((e) => e.featureKey === k)?.enabled);
      const highlights: string[] = [];
      const seats = lim("limit.staff_seats");
      const branches = lim("limit.branches");
      const stock = lim("limit.stock_items");
      if (seats) highlights.push(`Up to ${seats} staff accounts`);
      if (branches) highlights.push(`${branches} showroom branch${branches > 1 ? "es" : ""}`);
      if (stock) highlights.push(`${stock.toLocaleString("en-IN")} inventory capacity`);
      const extras = [
        has("module.girvi") ? "Girvi" : null,
        has("module.karigar") ? "Karigar" : null,
        has("module.consignment") ? "Wholesale" : null,
      ].filter(Boolean);
      if (extras.length > 0) highlights.push(`Includes ${extras.join(", ")}`);
      if (highlights.length === 0) highlights.push("Full Web + Android ERP Suite");

      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        badge: p.badge,
        monthlyPrice: Number(p.monthlyPrice || 0),
        yearlyPrice: p.yearlyPrice ? Number(p.yearlyPrice) : null,
        trialDays: p.trialDays || 14,
        highlights,
      };
    });
  } catch {
    return FALLBACK_PLANS;
  }
}

const SOFTWARE_APP_JSONLD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "JewelBill",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web, Android",
  description:
    "Showroom-to-vault jewellery operating system for Indian jewellers covering GST-ready billing workflows, stock custody, karigar job work, girvi pledges, and ledger-first accounts.",
  offers: {
    "@type": "AggregateOffer",
    priceCurrency: "INR",
    lowPrice: "0",
    highPrice: "9999",
  },
};

export default async function PublicPlatformPage() {
  const plans = await getPublishedPlans();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SOFTWARE_APP_JSONLD) }}
      />
      <JewelBillLanding plans={plans} />
    </>
  );
}
