# JewelBill — Read-Only Technical & Product Audit Brief

**Plain-language landing page summary:** The JewelBill landing page (`/`) is a dark, editorial showroom walkthrough built in Next.js App Router that introduces the ERP across seven scrollable showroom zones (Entrance, Counter, Vault, Karigar Bench, Girvi Locker, Back Office, and Owner's Desk), using four watermark-cleaned looping showroom videos (`hero-showroom.mp4`, `chapter-counter.mp4`, `chapter-vault.mp4`, `chapter-karigar.mp4`) paired with seven WebP poster stills (`SCRUB_HERO = false`, Three.js canvas unmounted from `/`), followed by trust guardrails, live DB-backed pricing plans (with static fallback), FAQ, demo booking form, and inline PIN/OTP login/trial portal.

---

## SECTION 1 — REPO SNAPSHOT

- **Branch:** `milestone-c/karigar-girvi-purchases-repairs`
- **`git status --short`:**
```text
 M src/app/layout.tsx
 D src/app/page.tsx
 M src/components/landing/LandingShell.tsx
 M src/components/landing/Nav.tsx
 M src/components/landing/ScrollProgressProvider.tsx
 M src/components/landing/ShowroomLoader.tsx
 M src/components/landing/StickyCta.tsx
 M src/components/landing/analytics.ts
 M src/components/landing/chapters/ChapterSection.tsx
 M src/components/landing/proof/DemoForm.tsx
 M src/components/landing/proof/FAQ.tsx
 M src/components/landing/ui/ShowroomUiPrimitives.tsx
 D src/components/marketing/LandingSceneShowcase.tsx
 M src/context/ShowroomContext.tsx
 M tests/master_plan_hardening.test.ts
?? LANDING_ACCEPTANCE_CHECKLIST.md
?? debug.log
?? public/posters/
?? public/videos/
?? repomix-output.xml
?? src/app/(landing)/
?? src/components/landing/video/
```
- **Last 10 commits (`git log --oneline -10`):**
```text
43b27fa fix(landing): add PMREM studio gold reflections, showroom hall vitrines, Owner/Karigar camera alignment, and fallback visuals
8aab52f feat(landing): build Enter the Showroom continuous 3D WebGL walkthrough, 7 chapters, fallbacks & demo API
578d7ff feat(landing): full-bleed low-key cinema hero, depth-of-field, scroll camera & 5-layer exploded view
b5e1809 feat(master-plan): add public landing & inline login, /dashboard split, GPU transitions, and tax/security hardening
da2ffed perf(navigation): fix route-change cache wipes, enable Link prefetch, and split heavy POS/modal bundles
b521b73 polish(motion): calibrate UI transitions and OtpTwofold GSAP pacing for crisp showroom feel
f43044c feat(phases-1-8): complete JewellerOS upgrade roadmap, OtpTwofold UI, and release readiness verification
8571f0a feat(milestone-b): staff accrual payroll and IST multi-shift cash closing
940c221 feat(milestone-a): lock down RBAC, centralize accounting/payroll/closing, and converge online/offline billing
4da73df docs(audit): add combined open-source research and gap analysis PDF
```

### File Tree (`src/` & `public/`)
*(Grouped by directory to stay within brief length limit; every file included.)*
- `src/app/(landing)/`: `layout.tsx`, `page.tsx`
- `src/app/`: `error.tsx`, `favicon.ico`, `globals.css`, `layout.tsx`, `not-found.tsx`; feature pages `page.tsx` in `accounts/`, `approvals/`, `billing/`, `calculator/`, `cancellation-policy/`, `catalogue/`, `catalogue/share/[token]/`, `contact/`, `customers/`, `dashboard/`, `girvi/`, `inventory/`, `invoices/`, `karigar/`, `karigar/portal/`, `metal-ledger/`, `pos/`, `privacy/`, `purchases/`, `refund-policy/`, `repairs/`, `reports/`, `settings/`, `staff/`, `terms/`, `track/repair/[token]/`, `wholesale/`
- `src/app/admin/`: `layout.tsx`, `page.tsx`, `login/page.tsx`, `audit-logs/page.tsx`, `businesses/page.tsx`, `plans/page.tsx`, `promos/page.tsx`, `subscriptions/page.tsx`, `support/page.tsx`
- `src/app/api/`: 69 `route.ts` endpoints (enumerated in Section 5)
- `src/components/landing/`: `LandingShell.tsx`, `Nav.tsx`, `ScrollProgressProvider.tsx`, `ShowroomLoader.tsx`, `StickyCta.tsx`, `analytics.ts`, `chapters/{chapters.config.ts,ChapterSection.tsx}`, `fallbacks/{MobileSequence.tsx,ReducedGallery.tsx}`, `proof/{DemoForm.tsx,FAQ.tsx,ProofSection.tsx}`, `three/{CameraRig.tsx,Lighting.tsx,SceneManager.tsx,ShowroomArchitecture.tsx,ShowroomCanvas.tsx,scrollState.ts,textures.ts,useObjectHighlight.ts,useSceneStore.ts,chapters/{BackOfficeScene,CounterScene,EntranceScene,GirviScene,KarigarScene,OwnerDeskScene,VaultScene}.tsx}`, `ui/ShowroomUiPrimitives.tsx`, `video/{HeroVideo.tsx,ScrollVideoLayer.tsx,chapterMedia.ts,usePrefersReducedMotion.ts}`
- `src/components/` (app & marketing): `accounts/{AccountsManager,BankReconciliationPanel}.tsx`, `approvals/ApprovalsManager.tsx`, `auth/{FastRoleSwitcher,LoginModal}.tsx`, `auth/otp-twofold/{choreography.ts,fold.ts,index.ts,layout.ts,otp-twofold.css,OtpTwofold.tsx,spring.ts,Swap.tsx}`, `barcode/{CameraBarcodeScanner.tsx,index.ts,ThermalBarcodeTag.tsx}`, `billing/{BillingWorkspace,SalesReturnModal}.tsx`, `calculator/{CounterCalculator,CounterQuickCartDrawer}.tsx`, `catalogue/{CatalogueManager,ShareCataloguePanel}.tsx`, `common/ErrorBoundary.tsx`, `customers/{CustomerCrmPanel,CustomerLedger}.tsx`, `dashboard/{FinancialOverview,OwnerExceptionsPanel}.tsx`, `girvi/GirviManager.tsx`, `glass/{GlassBadge,GlassButton,GlassCard,GlassDialog,GlassInput,GlassPanel,GlassSelect,GlassSidebar,GlassStatCard,ShowroomBrandMark,ThemeSelector}.tsx`, `hardware/HardwarePrintButtons.tsx`, `inventory/{BulkStockImportModal,InventoryManager,JewelleryBarcodeTag,MetalCustodyManager,StockAuditModal,StockMovementModal}.tsx`, `invoicing/{CustomizableInvoiceDocument,InvoicesRegistry,TaxInvoiceModal}.tsx`, `karigar/KarigarManager.tsx`, `layout/{AppShell,TopRateBar}.tsx`, `marketing/{JewelBillLanding,LandingNavAuthCta}.tsx`, `motion/MotionPrimitives.tsx`, `offline/SyncConsoleModal.tsx`, `providers/RootProviders.tsx`, `pwa/PwaRegister.tsx`, `rates/MetalRatesModal.tsx`, `repairs/{PrintableServiceReceipt,RepairsManager}.tsx`, `reports/{DemandAnalyticsPanel,ReportsOverview}.tsx`, `search/CommandPalette.tsx`, `settings/{BillStudioTab,BrandStudioTab,ExperienceStudioTab,SettingsManager,SubscriptionBillingManager,TagStudioTab}.tsx`, `staff/StaffManager.tsx`, `suppliers/PurchaseManager.tsx`, `tenants/JewellerSwitcherModal.tsx`, `wholesale/WholesaleManager.tsx`
- `src/context/ShowroomContext.tsx`, `src/styles/glass-tokens.css`
- `src/lib/`: `accounting/{bankReconciliationService,cashClosingService,journalService,sequenceService,staffPayrollService}.ts`, `adminAuth.ts`, `api/contracts.ts`, `approvals/approvalService.ts`, `authSessionHelper.ts`, `backup/drService.ts`, `barcode.ts`, `barcode/{code128,index,thermalTags,useBarcodeScanner}.ts`, `catalogue/shareService.ts`, `compliance/indianTaxRules.ts`, `crm/customerCrmService.ts`, `datePolicy.ts`, `decimal.ts`, `einvoicing/{service,types}.ts`, `entitlements/{service,types}.ts`, `envValidation.ts`, `events/{durableWorker,outboxTypes,propagationEngine}.ts`, `featureFlags.ts`, `formatters.ts`, `gstr1JsonExporter.ts`, `hardware/{escposPrinter,tsplPrinter}.ts`, `inventory/{auditService,bulkWeight}.ts`, `invoicing/{finalizeInvoiceService,invoiceSchema,posSubmissionLifecycle}.ts`, `locking/lockService.ts`, `media/{authHelper,imageProcessor,s3Client}.ts`, `metal/custodyService.ts`, `neonApi.ts`, `observability/{logger,telemetry}.ts`, `offline/{db,serverSync,syncManager}.ts`, `otpRules.ts`, `otpService.ts`, `payments/{gatewayService,paymentProcessor}.ts`, `portals/externalPortalService.ts`, `prisma.ts`, `prismaBusinessHelper.ts`, `prismaMappers.ts`, `promo/service.ts`, `reports/{demandAnalyticsService,ownerExceptionsService}.ts`, `search/facetedSearch.ts`, `security/{csvSafe,hardening}.ts`, `seedPlans.ts`, `themes.ts`, `utils.ts`
- `src/modules/`: `accounts/{store,types}.ts`, `auth/{AuthContext.tsx,permissions.ts,store.ts,types.ts}`, `catalogue/{store,types}.ts`, `customers/{store,types}.ts`, `girvi/{interestPolicy,lifecycleService,store,types}.ts`, `inventory/{store,types}.ts`, `invoicing/{store,types}.ts`, `karigar/{reconciliation,service,store,types}.ts`, `pricing/{engine,types}.ts`, `rates/{store,types}.ts`, `repairs/{apiHandlers,service,stateMachine,store,types}.ts`, `settings/{customization,store,types}.ts`, `staff/{store,types}.ts`, `suppliers/{schemas,service,statement,store,types}.ts`, `tenants/{store,types}.ts`, `wholesale/{store,types}.ts`
- `public/`: `file.svg` (391 B), `globe.svg` (1,035 B), `icon.svg` (2,234 B), `manifest.json` (1,367 B), `next.svg` (1,375 B), `sw.js` (3,270 B), `vercel.svg` (128 B), `window.svg` (385 B), `public/posters/*` & `public/videos/*` (exact byte sizes in Section 4).

### Root Configs
*(Note: `tailwind.config.*`, `middleware.ts`, and `proxy.ts` do not exist; Tailwind v4 is configured via `@import "tailwindcss";` in `src/app/globals.css`.)*

```json
// package.json
{
  "name": "jewellery-os",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev --webpack",
    "build": "prisma generate && next build --webpack",
    "postinstall": "prisma generate",
    "start": "next start",
    "lint": "eslint",
    "test": "npm run test:unit",
    "test:unit": "tsx --test tests/accounts/accounts.test.ts tests/auth/auth.test.ts tests/billing/billing.test.ts tests/dashboard/dashboard.test.ts tests/girvi/girvi.test.ts tests/inventory/inventory.test.ts tests/karigar/karigar.test.ts tests/pricing/engine.test.ts tests/rates/rates.test.ts tests/repairs/repairs.test.ts tests/reports/reports.test.ts tests/settings/cloudBackup.test.ts tests/settings/settings.test.ts tests/suppliers/suppliers.test.ts tests/wholesale/wholesale.test.ts tests/a2_accounting_payroll_closing.test.ts tests/a3_invoice_offline_convergence.test.ts tests/barcode_engine.test.ts tests/customization_studio.test.ts tests/faceted_search.test.ts tests/inventory_wholesale_lenden.test.ts tests/media_storage.test.ts tests/offline_sync.test.ts tests/phase5_enterprise_features.test.ts tests/remediation_rbac_regression.test.ts tests/themes.test.ts tests/phase1_invoice_engine_idempotency.test.ts tests/phase1c_test_db_guard.test.ts tests/phase2_branch_accounting_offline_sync.test.ts tests/phase3a_girvi_lifecycle.test.ts tests/phase3b_karigar_reconciliation.test.ts tests/phase3c_purchases_suppliers.test.ts tests/phase3d_bookings_repairs.test.ts tests/phase4a_modular_loading.test.ts tests/phase4b_search_optimization.test.ts tests/phase4c_api_contracts.test.ts tests/phase5_metal_custody_and_audit.test.ts tests/phase6_bank_recon_approvals_exceptions.test.ts tests/phase7_crm_catalogue_portals_analytics.test.ts tests/phase8_security_dr_observability_pos.test.ts tests/saas_lifecycle_fixes.test.ts tests/master_plan_hardening.test.ts",
    "test:integration": "tsx tests/helpers/runIntegration.ts",
    "test:all": "npm run test:unit && npm run test:integration",
    "test:browser": "npm run qa:smoke",
    "db:seed": "tsx prisma/seed.ts",
    "qa:setup": "tsx qa/database/setup.ts",
    "qa:cleanup": "tsx qa/database/cleanup.ts",
    "qa:smoke": "playwright test -c qa/config/playwright.config.ts --project=chromium-desktop --grep \"\\[smoke\\]\"",
    "qa:ui": "playwright test -c qa/config/playwright.config.ts --project=chromium-desktop qa/journeys qa/exploratory",
    "qa:workflows": "playwright test -c qa/config/playwright.config.ts --project=chromium-desktop qa/workflows qa/database/backup-restore.spec.ts",
    "qa:security": "playwright test -c qa/config/playwright.config.ts --project=chromium-desktop qa/security qa/database/financial-integrity.spec.ts",
    "qa:accessibility": "playwright test -c qa/config/playwright.config.ts --project=chromium-desktop qa/accessibility",
    "qa:visual": "playwright test -c qa/config/playwright.config.ts --project=chromium-desktop qa/visual",
    "qa:performance": "playwright test -c qa/config/playwright.config.ts --project=chromium-desktop qa/performance",
    "qa:report": "tsx qa/reports/generateReport.ts",
    "qa:full": "tsx qa/utils/runFullQa.ts"
  },
  "dependencies": {
    "@aws-sdk/client-s3": "^3.1178.0",
    "@aws-sdk/s3-request-presigner": "^3.1178.0",
    "@prisma/client": "^6.19.3",
    "@react-three/fiber": "^9.8.2",
    "@types/three": "^0.188.0",
    "@zxing/browser": "^0.2.1",
    "bcryptjs": "^3.0.3",
    "bwip-js": "^4.11.4",
    "clsx": "^2.1.1",
    "cmdk": "^1.1.1",
    "decimal.js": "^10.6.0",
    "dexie": "^4.4.7",
    "dexie-react-hooks": "^4.4.0",
    "file-type": "^22.3.0",
    "framer-motion": "^13.4.4",
    "gsap": "^3.15.1",
    "lucide-react": "^1.48.0",
    "next": "^16.4.6",
    "react": "19.2.8",
    "react-dom": "19.2.8",
    "sharp": "^0.35.5",
    "tailwind-merge": "^3.7.0",
    "three": "^0.188.0",
    "zod": "^4.6.7",
    "zustand": "^5.1.1"
  },
  "devDependencies": {
    "@axe-core/playwright": "^4.14.1",
    "@playwright/test": "^1.65.2",
    "@tailwindcss/postcss": "^4",
    "@types/bcryptjs": "^2.4.6",
    "@types/bwip-js": "^3.2.3",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "eslint": "^9",
    "eslint-config-next": "^16.4.6",
    "fake-indexeddb": "^6.2.8",
    "prisma": "^6.19.3",
    "tailwindcss": "^4",
    "tsx": "^4.23.15",
    "typescript": "^5"
  }
}
```

```ts
// next.config.ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion", "cmdk"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
```

```json
// tsconfig.json
{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "react-jsx",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts", ".next/dev/types/**/*.ts", "**/*.mts"],
  "exclude": ["node_modules"]
}
```

```js
// postcss.config.mjs
const config = { plugins: { "@tailwindcss/postcss": {} } };
export default config;
```

```json
// vercel.json
{ "crons": [{ "path": "/api/cron/outbox", "schedule": "0 2 * * *" }] }
```

### Environment Variables Referenced in `src/` (Names Only)
`ADMIN_MFA_TOTP_SECRET`, `ADMIN_SESSION_SECRET`, `AWS_ACCESS_KEY_ID`, `AWS_REGION`, `AWS_SECRET_ACCESS_KEY`, `BACKUP_NOTIFICATION_WEBHOOK_URL`, `BREVO_API_KEY`, `BREVO_FROM_EMAIL`, `BREVO_FROM_NAME`, `BREVO_SMS_SENDER`, `CRON_SECRET`, `DATABASE_URL`, `DEMO_NOTIFY_EMAIL`, `HEALTH_METRICS_TOKEN`, `JEWELBILL_GSP_CONFIGURED`, `JEWELBILL_LAUNCH_MODE`, `NEON_STORAGE_ACCESS_KEY`, `NEON_STORAGE_BUCKET`, `NEON_STORAGE_ENDPOINT`, `NEON_STORAGE_REGION`, `NEON_STORAGE_SECRET_KEY`, `NODE_ENV`, `OFFLINE_LEASE_KEY_ID`, `OFFLINE_LEASE_PRIVATE_KEY`, `PAYMENT_GATEWAY_KEY_ID`, `PAYMENT_WEBHOOK_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `SESSION_SECRET`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` (no `import.meta.env.*` references).

### `src/app/api/` Route Summary
All 69 `route.ts` files map cleanly into 8 domains (see Section 5 for the complete per-route method + auth table): Admin console (`/api/admin/*`, `/api/tenants`), Auth & OTP (`/api/auth/*`), SaaS Billing & Webhooks (`/api/billing/*`, `/api/webhooks/payment`, `/api/onboarding`, `/api/support`), Core POS & Offline Sync (`/api/bootstrap`, `/api/dashboard`, `/api/invoices*`, `/api/pos/lock`, `/api/sync/outbox`), Inventory/Rates/Media (`/api/products*`, `/api/stock*`, `/api/rates`, `/api/metal-ledger`, `/api/media/*`), Sarafa Operations (`/api/girvi`, `/api/karigar*`, `/api/purchases`, `/api/repairs`, `/api/suppliers`, `/api/wholesale`, `/api/customers*`, `/api/accounts*`), Governance/Portals/Reports (`/api/approvals`, `/api/branches`, `/api/catalogue/share`, `/api/owner-exceptions`, `/api/portals/tokens`, `/api/public/*`, `/api/reports/analytics`, `/api/backup`, `/api/settings`, `/api/staff`), and System/Public (`/api/health`, `/api/demo-request`, `/api/cron/outbox`).

---

## SECTION 2 — LANDING PAGE (DUMP VERBATIM)

**Exact active landing route:** `/` rendered by `src/app/(landing)/page.tsx` wrapped in `src/app/(landing)/layout.tsx` and root `src/app/layout.tsx` (`RootProviders`).

*(Per the ~2,500-line ceiling, primary active entry, shell, chapter, and video files are dumped verbatim below; secondary/supporting and unmounted files are listed by filename at the end of Section 2.)*

```tsx
// src/app/(landing)/layout.tsx
import React from "react";
import type { Viewport } from "next";

export const viewport: Viewport = {
  themeColor: "#0B0B0C",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function LandingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      data-theme="dark"
      data-landing="true"
      className="dark min-h-screen bg-[#0B0B0C] text-[#F4E9D8]"
    >
      {children}
    </div>
  );
}
```

```tsx
// src/app/(landing)/page.tsx
import React from "react";
import type { Metadata } from "next";
import prisma from "../../lib/prisma";
import { JewelBillLanding, PublicPlanSummary } from "../../components/marketing/JewelBillLanding";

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
  offers: { "@type": "AggregateOffer", priceCurrency: "INR", lowPrice: "0", highPrice: "9999" },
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
```

```tsx
// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import { Inter, Cinzel } from "next/font/google";
import "./globals.css";
import { PwaRegister } from "../components/pwa/PwaRegister";
import { RootProviders } from "../components/providers/RootProviders";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const cinzel = Cinzel({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-brand-serif", display: "swap" });

export const metadata: Metadata = {
  title: "JewelBill · Jewellery Intelligence & ERP",
  description: "Modern Indian jewellery retail intelligence platform with instant POS billing, Sarafa ledger, HUID inventory, and real-time analytics.",
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "JewelBill" },
};

export const viewport: Viewport = { themeColor: "#F5F6F7", width: "device-width", initialScale: 1, maximumScale: 5, userScalable: true };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`light ${inter.variable} ${cinzel.variable}`} data-theme="light" suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] font-sans antialiased">
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var isLanding=window.location.pathname==="/";var t=isLanding?"dark":localStorage.getItem("jewelbill_theme_v1");if(t==="light"||t==="dark"||t==="emerald"||t==="sapphire"){var r=document.documentElement;r.setAttribute("data-theme",t);r.classList.remove("light","dark","emerald","sapphire");r.classList.add(t);if(t!=="light")r.classList.add("dark");}}catch(e){}})();`,
          }}
        />
        <PwaRegister />
        <RootProviders>{children}</RootProviders>
      </body>
    </html>
  );
}
```

```tsx
// src/components/landing/LandingShell.tsx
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
```

```tsx
// src/components/landing/chapters/ChapterSection.tsx
"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDown } from "lucide-react";
import type { ChapterDef } from "./chapters.config";
import { useSceneStore } from "../three/useSceneStore";
import { CHAPTER_MEDIA_MAP, type LandingChapterId } from "../video/chapterMedia";
import { Chip, CTAButton, Eyebrow, SectionScrim } from "../ui/ShowroomUiPrimitives";

const EASE_LUXURY = [0.22, 1, 0.36, 1] as const;

export const ChapterSection: React.FC<{ chapter: ChapterDef }> = ({ chapter }) => {
  const prefersReduced = useReducedMotion();
  const tier = useSceneStore((s) => s.tier);
  const isHero = chapter.id === "entrance";
  const isMobileSheet = tier === "mobile";
  const chapterMedia = CHAPTER_MEDIA_MAP[chapter.id as LandingChapterId];

  const alignClass =
    chapter.side === "right"
      ? "lg:col-start-8 lg:col-span-5"
      : chapter.side === "center"
      ? "lg:col-start-3 lg:col-span-8 lg:text-center lg:items-center"
      : "lg:col-span-5";

  const motionInitial = prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 22 };
  const motionWhileInView = { opacity: 1, y: 0 };

  return (
    <section
      id={chapter.id}
      data-chapter={chapter.id}
      aria-labelledby={`${chapter.id}-title`}
      className={`relative w-full overflow-x-clip ${
        isMobileSheet
          ? `min-h-[100dvh] flex flex-col justify-end pb-16 ${isHero ? "bg-transparent" : "bg-[#0B0B0C]"}`
          : "min-h-[96svh] flex items-center py-20 bg-transparent"
      }`}
    >
      {/* Mobile Chapter Poster Still Behind Bottom Sheet (Hero continues using single fixed HeroVideo) */}
      {isMobileSheet && !isHero && chapterMedia?.posterSrc && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={chapterMedia.posterSrc}
          alt=""
          loading="lazy"
          decoding="async"
          className="md:hidden pointer-events-none select-none absolute inset-0 z-0 h-full w-full object-cover object-center"
        />
      )}

      {/* Text Contrast Scrim above video/poster background and below chapter text */}
      <SectionScrim side={chapter.side} isMobile={isMobileSheet} />

      <div className="relative z-10 w-full max-w-[1280px] mx-auto px-4 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
          <motion.div
            initial={motionInitial}
            whileInView={motionWhileInView}
            viewport={{ amount: isMobileSheet ? 0.25 : 0.4, once: false }}
            transition={{ duration: prefersReduced ? 0.01 : 0.65, ease: EASE_LUXURY }}
            className={`col-span-1 ${alignClass} flex flex-col gap-4 ${
              isMobileSheet
                ? "rounded-t-3xl border border-[#C8A45C]/30 bg-[#0B0B0C]/92 backdrop-blur-xl p-5 shadow-[0_-16px_48px_rgba(0,0,0,0.75)]"
                : "max-w-xl"
            }`}
          >
            <div className={chapter.side === "center" && !isMobileSheet ? "mx-auto" : ""}>
              <Eyebrow>{chapter.eyebrow}</Eyebrow>
            </div>

            {isHero ? (
              <h1 id={`${chapter.id}-title`} className="font-brand-house text-3xl sm:text-5xl lg:text-[3.4rem] font-bold tracking-tight leading-[1.08] text-[#F4E9D8]">
                {chapter.title}
              </h1>
            ) : (
              <h2 id={`${chapter.id}-title`} className="font-brand-house text-2xl sm:text-4xl font-bold tracking-tight leading-[1.12] text-[#F4E9D8]">
                {chapter.title}
              </h2>
            )}

            <p className={`text-sm sm:text-base text-[#F4E9D8]/90 leading-relaxed ${chapter.side === "center" && !isMobileSheet ? "mx-auto max-w-2xl" : ""}`}>
              {chapter.subtitle}
            </p>

            <div
              role="list"
              aria-label={`${chapter.eyebrow} capabilities`}
              className={`flex gap-2 ${isMobileSheet ? "overflow-x-auto pb-1 -mx-1 px-1" : `flex-wrap ${chapter.side === "center" ? "justify-center" : ""}`}`}
            >
              {chapter.chips.map((chip) => (
                <Chip key={chip.label} chip={chip} chapterId={chapter.id} />
              ))}
            </div>

            <div className={`flex flex-wrap items-center gap-3 pt-1 ${chapter.side === "center" && !isMobileSheet ? "justify-center" : ""}`}>
              <CTAButton href={chapter.cta.href} label={chapter.cta.label} chapterId={chapter.id} variant="primary" />
              {chapter.secondaryCta && (
                <CTAButton href={chapter.secondaryCta.href} label={chapter.secondaryCta.label} chapterId={chapter.id} variant="ghost" action={chapter.secondaryCta.action} />
              )}
            </div>

            {isHero && !isMobileSheet && (
              <a href="#counter" className="inline-flex items-center gap-2 pt-3 text-xs font-semibold text-[#C8A45C]/95 hover:text-[#C8A45C] transition-colors w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A45C] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0B0C]">
                <ArrowDown size={14} className="animate-bounce" />
                <span>Scroll to step inside</span>
              </a>
            )}
          </motion.div>
        </div>
      </div>
    </section>
  );
};
```

```ts
// src/components/landing/video/chapterMedia.ts
export const SCRUB_HERO = false;

export type LandingChapterId =
  | "entrance"
  | "counter"
  | "vault"
  | "karigar"
  | "girvi"
  | "backoffice"
  | "owner";

export interface ChapterMediaConfig {
  id: LandingChapterId;
  videoSrc?: string;
  posterSrc: string;
  alt: string;
}

export const CHAPTER_MEDIA_ORDER: readonly LandingChapterId[] = [
  "entrance",
  "counter",
  "vault",
  "karigar",
  "girvi",
  "backoffice",
  "owner",
] as const;

export const CHAPTER_MEDIA_MAP: Record<LandingChapterId, ChapterMediaConfig> = {
  entrance: { id: "entrance", videoSrc: "/videos/hero-showroom.mp4", posterSrc: "/posters/hero-showroom.webp", alt: "Indian jewellery showroom interior with golden showcases" },
  counter: { id: "counter", videoSrc: "/videos/chapter-counter.mp4", posterSrc: "/posters/chapter-counter.webp", alt: "Glass jewellery counter with gold chain display tray" },
  vault: { id: "vault", videoSrc: "/videos/chapter-vault.mp4", posterSrc: "/posters/chapter-vault.webp", alt: "Steel showroom vault door opening to gold bullion shelves" },
  karigar: { id: "karigar", videoSrc: "/videos/chapter-karigar.mp4", posterSrc: "/posters/chapter-karigar.webp", alt: "Handcrafted gold bangles illuminated on artisan workbench" },
  girvi: { id: "girvi", posterSrc: "/posters/chapter-girvi.webp", alt: "Secure showroom pledge vault storage" },
  backoffice: { id: "backoffice", posterSrc: "/posters/chapter-backoffice.webp", alt: "Jewellery showroom counter and accounts workspace" },
  owner: { id: "owner", posterSrc: "/posters/chapter-owner.webp", alt: "Wide showroom view overlooking counters and display cases" },
};
```

```tsx
// src/components/landing/video/HeroVideo.tsx
"use client";

import React, { useEffect, useRef, useState } from "react";
import { CHAPTER_MEDIA_MAP, SCRUB_HERO } from "./chapterMedia";
import { scrollState } from "../three/scrollState";
import { trackLandingEvent } from "../analytics";

interface HeroVideoProps {
  active: boolean;
  reducedMotion: boolean;
  hydrated: boolean;
  isMobile: boolean;
}

const STALL_TIMEOUT_MS = 3000;

export const HeroVideo: React.FC<HeroVideoProps> = ({
  active,
  reducedMotion,
  hydrated,
  isMobile,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const posterRef = useRef<HTMLImageElement | null>(null);
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const stallTimerRef = useRef<number | null>(null);

  const media = CHAPTER_MEDIA_MAP.entrance;
  const shouldRenderVideo = hydrated && !reducedMotion && !videoFailed;

  const markHeroReady = (source: "poster" | "video") => {
    void import("../three/useSceneStore").then(({ useSceneStore }) => {
      useSceneStore.getState().setCanvasReady(true);
    });
    trackLandingEvent(
      "hero_video_ready",
      { source, mobile: isMobile, reducedMotion },
      "hero_video_ready"
    );
  };

  const clearStallTimer = () => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  const armStallTimer = () => {
    clearStallTimer();
    stallTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2) {
        setVideoFailed(true);
      }
    }, STALL_TIMEOUT_MS);
  };

  useEffect(() => {
    if (posterRef.current?.complete) {
      markHeroReady("poster");
    }
  }, []);

  useEffect(() => {
    if (hydrated && (reducedMotion || videoFailed)) {
      markHeroReady("poster");
    }
  }, [hydrated, reducedMotion, videoFailed, isMobile]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !shouldRenderVideo) return;

    if (active) {
      if (!SCRUB_HERO) {
        const playPromise = v.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(() => {});
        }
      }
      if (!videoReady) {
        armStallTimer();
      }
    } else {
      clearStallTimer();
      v.pause();
      try {
        v.currentTime = 0;
      } catch {}
    }

    return () => clearStallTimer();
  }, [active, shouldRenderVideo]);

  useEffect(() => {
    if (!SCRUB_HERO || !shouldRenderVideo) return;
    let rafId = 0;
    const scrub = () => {
      const v = videoRef.current;
      if (v && v.duration && Number.isFinite(v.duration)) {
        const p = scrollState.leave.entrance ?? 0;
        v.currentTime = Math.min(v.duration - 0.05, p * v.duration * 0.5);
      }
      rafId = window.requestAnimationFrame(scrub);
    };
    rafId = window.requestAnimationFrame(scrub);
    return () => window.cancelAnimationFrame(rafId);
  }, [shouldRenderVideo]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#0B0B0C]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={posterRef}
        src={media.posterSrc}
        alt=""
        fetchPriority="high"
        decoding="async"
        onLoad={() => markHeroReady("poster")}
        className="absolute inset-0 h-full w-full object-cover object-center select-none"
      />

      {shouldRenderVideo && (
        <video
          ref={videoRef}
          src={media.videoSrc}
          poster={media.posterSrc}
          autoPlay={active}
          muted
          loop
          playsInline
          preload="metadata"
          onCanPlay={() => {
            clearStallTimer();
            setVideoReady(true);
            markHeroReady("video");
          }}
          onPlaying={() => {
            clearStallTimer();
            setVideoReady(true);
            markHeroReady("video");
            const v = videoRef.current;
            if (v && !activeRef.current) {
              v.pause();
              try {
                v.currentTime = 0;
              } catch {}
            }
          }}
          onStalled={() => {
            if (!videoReady) armStallTimer();
          }}
          onWaiting={() => {
            if (!videoReady) armStallTimer();
          }}
          onError={() => {
            clearStallTimer();
            setVideoFailed(true);
          }}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-500 ${
            videoReady ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
};
```

```tsx
// src/components/landing/video/ScrollVideoLayer.tsx
"use client";

import React, { useEffect, useRef, useState } from "react";
import { CHAPTER_MEDIA_MAP, CHAPTER_MEDIA_ORDER, type LandingChapterId } from "./chapterMedia";
import { HeroVideo } from "./HeroVideo";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";
import { scrollState } from "../three/scrollState";
import { useSceneStore } from "../three/useSceneStore";
import { trackLandingEvent } from "../analytics";

const STALL_TIMEOUT_MS = 3000;

interface ChapterVideoLayerProps {
  chapterId: LandingChapterId;
  isActive: boolean;
  isNearViewport: boolean;
  isMobile: boolean;
  reducedMotion: boolean;
  hydrated: boolean;
  registerLayerEl: (id: LandingChapterId, el: HTMLDivElement | null) => void;
}

const ChapterLayer: React.FC<ChapterVideoLayerProps> = ({
  chapterId,
  isActive,
  isNearViewport,
  isMobile,
  reducedMotion,
  hydrated,
  registerLayerEl,
}) => {
  const media = CHAPTER_MEDIA_MAP[chapterId];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeRef = useRef(isActive);
  useEffect(() => {
    activeRef.current = isActive;
  }, [isActive]);
  const stallTimerRef = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  const allowChapterVideo = Boolean(media.videoSrc) && hydrated && !reducedMotion && !isMobile && !failed;
  const attachSrc = allowChapterVideo && isNearViewport;

  const clearStall = () => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!attachSrc) {
      setReady(false);
      const v = videoRef.current;
      if (v) {
        clearStall();
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    }
  }, [attachSrc]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (!attachSrc) {
      clearStall();
      v.pause();
      try { v.currentTime = 0; } catch {}
      return;
    }
    if (v.readyState >= 2) setReady(true);

    if (isActive) {
      const p = v.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
      trackLandingEvent("chapter_video_play", { chapter: chapterId }, `chapter_video_play_${chapterId}`);
      if (!ready) {
        clearStall();
        stallTimerRef.current = window.setTimeout(() => {
          if (!videoRef.current || videoRef.current.readyState < 2) setFailed(true);
        }, STALL_TIMEOUT_MS);
      }
    } else {
      clearStall();
      v.pause();
      try { v.currentTime = 0; } catch {}
    }

    return () => clearStall();
  }, [isActive, attachSrc]);

  return (
    <div
      ref={(el) => registerLayerEl(chapterId, el)}
      className="absolute inset-0 overflow-hidden will-change-[opacity,transform]"
      style={{ opacity: 0, transform: "scale(1.05) translateZ(0)", visibility: "hidden" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={media.posterSrc}
        alt=""
        loading={isNearViewport ? "eager" : "lazy"}
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover object-center select-none"
      />
      {allowChapterVideo && (
        <video
          ref={videoRef}
          src={attachSrc ? media.videoSrc : undefined}
          poster={media.posterSrc}
          muted
          loop
          playsInline
          preload={isActive ? "auto" : attachSrc ? "metadata" : "none"}
          onLoadedData={() => { clearStall(); setReady(true); }}
          onCanPlay={() => { clearStall(); setReady(true); }}
          onPlaying={() => {
            clearStall();
            setReady(true);
            const v = videoRef.current;
            if (v && !activeRef.current) {
              v.pause();
              try { v.currentTime = 0; } catch {}
            }
          }}
          onStalled={() => {
            if (isActive && !ready) {
              clearStall();
              stallTimerRef.current = window.setTimeout(() => {
                if (!videoRef.current || videoRef.current.readyState < 2) setFailed(true);
              }, STALL_TIMEOUT_MS);
            }
          }}
          onError={() => { clearStall(); setFailed(true); }}
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-300 ${
            ready ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </div>
  );
};

export const ScrollVideoLayer: React.FC = () => {
  const { reducedMotion, isMobile, hydrated } = usePrefersReducedMotion();
  const activeChapter = useSceneStore((s) => s.activeChapter);
  const layerElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const registerLayerEl = (id: LandingChapterId, el: HTMLDivElement | null) => { layerElsRef.current[id] = el; };

  const activeIdxRaw = CHAPTER_MEDIA_ORDER.indexOf(activeChapter as LandingChapterId);
  const activeIdx = activeIdxRaw !== -1 ? activeIdxRaw : activeChapter === "proof" ? CHAPTER_MEDIA_ORDER.length - 1 : 0;

  useEffect(() => {
    let rafId = 0;
    const applyVisuals = () => {
      for (let i = 0; i < CHAPTER_MEDIA_ORDER.length; i++) {
        const id = CHAPTER_MEDIA_ORDER[i];
        const el = layerElsRef.current[id];
        if (!el) continue;

        if (i === 0) {
          const leaveHero = scrollState.leave.entrance ?? 0;
          const scale = reducedMotion || isMobile ? 1 : 1.05 - 0.05 * (1 - leaveHero);
          el.style.opacity = "1";
          el.style.visibility = "visible";
          el.style.transform = `scale(${scale.toFixed(4)}) translateZ(0)`;
          continue;
        }
        if (isMobile) {
          el.style.opacity = "0";
          el.style.visibility = "hidden";
          continue;
        }
        const arrive = scrollState.arrive[id] ?? 0;
        const clamped = Math.max(0, Math.min(1, arrive));
        const scale = reducedMotion ? 1 : 1.05 - 0.05 * clamped;
        el.style.opacity = clamped.toFixed(3);
        el.style.visibility = clamped > 0.002 ? "visible" : "hidden";
        el.style.transform = `scale(${scale.toFixed(4)}) translateZ(0)`;
      }
      if (!reducedMotion && !isMobile) {
        rafId = window.requestAnimationFrame(applyVisuals);
      }
    };
    applyVisuals();
    return () => { if (rafId) window.cancelAnimationFrame(rafId); };
  }, [reducedMotion, isMobile, activeChapter]);

  return (
    <div aria-hidden="true" className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#0B0B0C]">
      <div ref={(el) => registerLayerEl("entrance", el)} className="absolute inset-0 will-change-[opacity,transform]">
        <HeroVideo active={activeChapter === "entrance"} reducedMotion={reducedMotion} hydrated={hydrated} isMobile={isMobile} />
      </div>
      {!isMobile &&
        CHAPTER_MEDIA_ORDER.slice(1).map((chapterId, sliceIdx) => {
          const idx = sliceIdx + 1;
          return (
            <ChapterLayer
              key={chapterId}
              chapterId={chapterId}
              isActive={activeChapter === chapterId}
              isNearViewport={Math.abs(idx - activeIdx) <= 1}
              isMobile={isMobile}
              reducedMotion={reducedMotion}
              hydrated={hydrated}
              registerLayerEl={registerLayerEl}
            />
          );
        })}
    </div>
  );
};
```

**Additional Section 2 files (listed by filename for line budget):**
- `src/components/providers/RootProviders.tsx` (13 lines — wraps `<AuthProvider><ShowroomProvider>{children}</ShowroomProvider></AuthProvider>`)
- `src/components/marketing/JewelBillLanding.tsx` (18 lines — thin wrapper rendering `<LandingShell plans={plans} />`)
- `src/components/marketing/LandingNavAuthCta.tsx` (248 lines — plan CTA buttons & inline login/OTP/register form)
- `src/components/landing/video/usePrefersReducedMotion.ts` (40 lines — `(prefers-reduced-motion: reduce)` & `(max-width: 767px)` hydration hook)
- `src/components/landing/ui/ShowroomUiPrimitives.tsx` (157 lines — `SectionScrim`, `Eyebrow`, `Chip`, `CTAButton`)
- `src/components/landing/ShowroomLoader.tsx` (93 lines — preloader shutter, 700ms ceiling + `Skip intro`)
- `src/components/landing/Nav.tsx` (164 lines — fixed top bar + mobile drawer, `ThemeSelector` removed)
- `src/components/landing/StickyCta.tsx` (140 lines — chapter indicator, right room rail, desktop Tour/Mute/Book demo pill, mobile WhatsApp+Book demo sticky bar)
- `src/components/landing/analytics.ts` (45 lines — dispatches `jb:analytics` & `window.dataLayer`)
- `src/components/landing/proof/ProofSection.tsx` (54), `FAQ.tsx` (91), `DemoForm.tsx` (271)
- `src/app/globals.css` (406), `src/styles/glass-tokens.css` (344)
- `src/context/ShowroomContext.tsx` (989 lines — forces `data-theme="dark"` on `pathname === "/"` without overwriting `localStorage`), `src/modules/auth/AuthContext.tsx`
- Unmounted 3D & legacy fallbacks (still in repo): `src/components/landing/three/ShowroomCanvas.tsx` (58), `SceneManager.tsx` (30), `Lighting.tsx` (137), `ShowroomArchitecture.tsx` (128), `textures.ts` (160), `useObjectHighlight.ts` (25), `chapters/{EntranceScene,CounterScene,VaultScene,KarigarScene,GirviScene,BackOfficeScene,OwnerDeskScene}.tsx`, `fallbacks/{MobileSequence,ReducedGallery}.tsx`.

---

## SECTION 3 — SCROLL + STATE SYSTEM (DUMP VERBATIM)

```tsx
// src/components/landing/ScrollProgressProvider.tsx
"use client";

import React, { useEffect, useRef } from "react";
import { clamp01, scrollState } from "./three/scrollState";
import { useSceneStore, type DeviceTier } from "./three/useSceneStore";
import { trackLandingEvent } from "./analytics";

function detectDeviceTier(): DeviceTier {
  if (typeof window === "undefined") return "desktop";
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return "reduced";
  }
  const isSmallScreen = window.matchMedia?.("(max-width: 767px)").matches;
  const lowCores =
    typeof navigator !== "undefined" &&
    typeof navigator.hardwareConcurrency === "number" &&
    navigator.hardwareConcurrency <= 2;
  if (isSmallScreen || lowCores) {
    return "mobile";
  }
  return "desktop";
}

function playShowroomChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(528, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.02, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {}
}

export function ScrollProgressProvider({ children }: { children: React.ReactNode }) {
  const setActiveChapter = useSceneStore((s) => s.setActiveChapter);
  const setTier = useSceneStore((s) => s.setTier);
  const tourActive = useSceneStore((s) => s.tourActive);
  const setTourActive = useSceneStore((s) => s.setTourActive);
  const lastChapterRef = useRef<string>("entrance");

  useEffect(() => {
    const detected = detectDeviceTier();
    setTier(detected);
  }, [setTier]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let rafId = 0;
    let sections: HTMLElement[] = [];

    const collectAndMeasure = () => {
      sections = Array.from(document.querySelectorAll<HTMLElement>("[data-chapter]"));
      const vh = window.innerHeight || 1;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);

      scrollState.centers = sections.map((el) => {
        const rect = el.getBoundingClientRect();
        const centerY = rect.top + window.scrollY + rect.height / 2;
        return clamp01((centerY - vh / 2) / maxScroll);
      });
    };

    const tick = () => {
      rafId = 0;
      const vh = window.innerHeight || 1;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
      const t = clamp01(window.scrollY / maxScroll);
      scrollState.t = t;

      const c = scrollState.centers;
      let nextActive = sections[0]?.dataset.chapter || "entrance";
      let bestDist = Infinity;

      for (let i = 0; i < sections.length; i++) {
        const id = sections[i].dataset.chapter;
        if (!id) continue;
        const prev = i === 0 ? 0 : c[i - 1] ?? 0;
        const cur = c[i] ?? 1;
        const next = i === sections.length - 1 ? 1 : c[i + 1] ?? 1;

        scrollState.arrive[id] = i === 0 ? 1 : clamp01((t - prev) / Math.max(1e-4, cur - prev));
        scrollState.leave[id] = clamp01((t - cur) / Math.max(1e-4, next - cur));

        const dist = Math.abs(t - cur);
        if (dist < bestDist) {
          bestDist = dist;
          nextActive = id;
        }
      }

      if (t >= 0.9) {
        trackLandingEvent("tour_complete", { tier: useSceneStore.getState().tier }, "tour_complete_once");
      }

      if (nextActive !== lastChapterRef.current) {
        lastChapterRef.current = nextActive;
        setActiveChapter(nextActive);
        trackLandingEvent("chapter_view", { chapter: nextActive, t: Number(t.toFixed(2)) });
        if (useSceneStore.getState().audioEnabled) {
          playShowroomChime();
        }
      }
    };

    const scheduleTick = () => {
      if (!rafId) rafId = window.requestAnimationFrame(tick);
    };

    collectAndMeasure();
    tick();
    document.fonts?.ready.then(() => {
      collectAndMeasure();
      tick();
    });

    window.addEventListener("scroll", scheduleTick, { passive: true });
    window.addEventListener("resize", collectAndMeasure, { passive: true });
    window.addEventListener("orientationchange", collectAndMeasure, { passive: true });

    return () => {
      window.removeEventListener("scroll", scheduleTick);
      window.removeEventListener("resize", collectAndMeasure);
      window.removeEventListener("orientationchange", collectAndMeasure);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [setActiveChapter]);

  // Guided showroom tour: smoothly glide to each chapter and pause so visitors can read comfortably
  useEffect(() => {
    if (!tourActive || typeof window === "undefined") return;

    const CHAPTER_IDS = ["counter", "vault", "karigar", "girvi", "backoffice", "owner"];
    const GLIDE_MS = 1200;
    const DWELL_MS = 4500;
    const reduced = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    const getChapterTargets = () => {
      const vh = window.innerHeight || 1;
      return CHAPTER_IDS.map((id) => {
        const el = document.getElementById(id);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        const centerOffset = rect.height > vh ? 0 : (vh - rect.height) / 2;
        return Math.max(0, Math.round(rect.top + window.scrollY - centerOffset));
      }).filter((y): y is number => y !== null);
    };

    const targets = getChapterTargets();
    if (targets.length === 0) {
      setTourActive(false);
      return;
    }

    const startY = window.scrollY;
    let stepIndex = targets.findIndex((y) => y > startY + 60);
    if (stepIndex === -1) stepIndex = 0;

    let cancelled = false;
    let rafId = 0;
    let dwellTimer = 0;

    const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    const stopTour = () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (dwellTimer) window.clearTimeout(dwellTimer);
      setTourActive(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (["Escape", "ArrowDown", "ArrowUp", "PageDown", "PageUp", " "].includes(e.key)) stopTour();
    };

    const advanceToNext = (idx: number) => {
      if (cancelled) return;
      if (idx >= targets.length) {
        setTourActive(false);
        return;
      }

      const fromY = window.scrollY;
      const toY = targets[idx];
      const glideStart = performance.now();
      const duration = reduced ? 1 : GLIDE_MS;

      const animateGlide = (now: number) => {
        if (cancelled) return;
        const p = Math.min(1, (now - glideStart) / duration);
        const eased = easeInOutCubic(p);
        window.scrollTo({ top: fromY + (toY - fromY) * eased, behavior: "instant" as ScrollBehavior });

        if (p < 1) {
          rafId = window.requestAnimationFrame(animateGlide);
        } else {
          dwellTimer = window.setTimeout(() => {
            advanceToNext(idx + 1);
          }, DWELL_MS);
        }
      };

      rafId = window.requestAnimationFrame(animateGlide);
    };

    window.addEventListener("wheel", stopTour, { passive: true, once: true });
    window.addEventListener("touchstart", stopTour, { passive: true, once: true });
    window.addEventListener("keydown", onKeyDown);
    advanceToNext(stepIndex);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (dwellTimer) window.clearTimeout(dwellTimer);
      window.removeEventListener("wheel", stopTour);
      window.removeEventListener("touchstart", stopTour);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [tourActive, setTourActive]);

  return <>{children}</>;
}
```

```ts
// src/components/landing/three/scrollState.ts
export const scrollState = {
  t: 0,
  centers: [] as number[],
  arrive: {} as Record<string, number>,
  leave: {} as Record<string, number>,
};

export function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}
```

```ts
// src/components/landing/three/useSceneStore.ts
import { create } from "zustand";
import type { ObjectId } from "../chapters/chapters.config";

export type DeviceTier = "desktop" | "mobile" | "reduced";

interface SceneStore {
  activeChapter: string;
  highlight: ObjectId | null;
  exploded: boolean;
  canvasReady: boolean;
  loaderDismissed: boolean;
  tourActive: boolean;
  audioEnabled: boolean;
  tier: DeviceTier;
  dpr: number;
  setActiveChapter: (id: string) => void;
  setHighlight: (id: ObjectId | null) => void;
  setExploded: (v: boolean) => void;
  setCanvasReady: (v: boolean) => void;
  dismissLoader: () => void;
  setTourActive: (v: boolean) => void;
  toggleAudio: () => void;
  setTier: (t: DeviceTier) => void;
  setDpr: (dpr: number) => void;
}

export const useSceneStore = create<SceneStore>((set) => ({
  activeChapter: "entrance",
  highlight: null,
  exploded: false,
  canvasReady: false,
  loaderDismissed: false,
  tourActive: false,
  audioEnabled: false,
  tier: "desktop",
  dpr: 1.5,
  setActiveChapter: (id) => set((state) => (state.activeChapter === id ? state : { activeChapter: id })),
  setHighlight: (highlight) => set({ highlight }),
  setExploded: (exploded) => set({ exploded }),
  setCanvasReady: (canvasReady) => set({ canvasReady }),
  dismissLoader: () => set({ loaderDismissed: true }),
  setTourActive: (tourActive) => set({ tourActive }),
  toggleAudio: () => set((state) => ({ audioEnabled: !state.audioEnabled })),
  setTier: (tier) => set({ tier }),
  setDpr: (dpr) => set({ dpr }),
}));
```

```ts
// src/components/landing/three/CameraRig.tsx (unmounted 3D rig; still in repo)
"use client";

import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LOADER_CAMERA, PROOF_CAMERA, SHOWROOM_CHAPTERS, type CameraKey } from "../chapters/chapters.config";
import { clamp01, scrollState } from "./scrollState";

const CAMERA_KEYS: CameraKey[] = [...SHOWROOM_CHAPTERS.map((c) => c.camera), PROOF_CAMERA];
const targetPos = new THREE.Vector3();
const targetLook = new THREE.Vector3();
const vecA = new THREE.Vector3();
const vecB = new THREE.Vector3();
const INITIAL_CAM = SHOWROOM_CHAPTERS[0]?.camera ?? LOADER_CAMERA;
const curPos = new THREE.Vector3(...INITIAL_CAM.position);
const curLook = new THREE.Vector3(...INITIAL_CAM.target);

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function CameraRig() {
  const { camera, pointer } = useThree();
  useFrame((_, delta) => {
    const t = scrollState.t;
    const centers = scrollState.centers;
    let idx = 0;
    while (idx < centers.length - 1 && t > centers[idx + 1]) idx++;
    const startCenter = centers[idx] ?? 0;
    const endCenter = centers[idx + 1] ?? 1;
    const span = Math.max(1e-4, endCenter - startCenter);
    const local = easeInOutCubic(clamp01((t - startCenter) / span));
    const kA = CAMERA_KEYS[Math.min(idx, CAMERA_KEYS.length - 1)];
    const kB = CAMERA_KEYS[Math.min(idx + 1, CAMERA_KEYS.length - 1)];
    vecA.set(...kA.position);
    vecB.set(...kB.position);
    targetPos.copy(vecA).lerp(vecB, local);
    targetPos.x += pointer.x * 0.08;
    targetPos.y += pointer.y * 0.04;
    vecA.set(...kA.target);
    vecB.set(...kB.target);
    targetLook.copy(vecA).lerp(vecB, local);
    const safeDt = Math.min(delta, 0.14);
    const jumpDist = curPos.distanceTo(targetPos);
    const speed = jumpDist > 3.5 ? 14 : 9;
    const k = 1 - Math.exp(-speed * safeDt);
    curPos.lerp(targetPos, k);
    curLook.lerp(targetLook, k);
    camera.position.copy(curPos);
    camera.lookAt(curLook);
    const desiredFov = THREE.MathUtils.lerp(kA.fov ?? 40, kB.fov ?? 40, local);
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - desiredFov) > 0.02) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, desiredFov, k);
      camera.updateProjectionMatrix();
    }
  });
  return null;
}
```

```ts
// src/components/landing/chapters/chapters.config.ts
export type ObjectId =
  | "shutter" | "invoiceCard" | "thermalTag" | "counterTray" | "vaultDoor" | "scannerBeam"
  | "locationPins" | "scale" | "goldDust" | "ledgerCard" | "lockerDoor" | "pledgePacket"
  | "interestCounter" | "cashDrawer" | "journalLines" | "kharchaSlip" | "dashboardCards";

export interface ChipDef { label: string; objectId?: ObjectId; tooltip: string; }
export interface CameraKey { position: [number, number, number]; target: [number, number, number]; fov?: number; }
export interface ChapterDef {
  id: string; displayIndex: number; eyebrow: string; title: string; subtitle: string;
  chips: ChipDef[]; cta: { label: string; href: string };
  secondaryCta?: { label: string; href: string; action?: "tour" };
  side: "left" | "right" | "center"; analyticsId: string; camera: CameraKey; accentHex: string;
}

export const LOADER_CAMERA: CameraKey = { position: [0, 1.6, 5.2], target: [0, 1.4, 0], fov: 40 };
export const PROOF_CAMERA: CameraKey = { position: [0, 1.4, -28.5], target: [0, 1.2, -29.0], fov: 40 };

export const SHOWROOM_CHAPTERS: ChapterDef[] = [
  {
    id: "entrance",
    displayIndex: 0,
    eyebrow: "Built for Indian jewellers",
    title: "Every gram. Every bill. Every promise.",
    subtitle: "JewelBill brings billing, stock, karigar, girvi and accounts into one showroom-to-vault system — on web and Android.",
    chips: [
      { label: "GST-ready billing workflows", objectId: "shutter", tooltip: "Counter billing built around HSN 7113, old-gold deduction, and clean tax splits." },
      { label: "Vault-to-counter stock", objectId: "locationPins", tooltip: "Know whether an ornament sits in vault, display tray, branch, or karigar bench." },
      { label: "Karigar job work", objectId: "scale", tooltip: "Issue fine metal, receive finished ornaments, and track wastage and ghatai." },
      { label: "Girvi pledges", objectId: "pledgePacket", tooltip: "Structured pledge packets, interest schedules, and partial redemptions." },
      { label: "Staff & kharcha", objectId: "cashDrawer", tooltip: "Role-aware counter access, daily cash closing, expenses, and payroll." },
    ],
    cta: { label: "Book a showroom demo", href: "#demo" },
    secondaryCta: { label: "Watch the 90-second tour", href: "#counter", action: "tour" },
    side: "left",
    analyticsId: "entrance",
    camera: { position: [-0.25, 1.45, 1.35], target: [0.35, 1.18, -2.6], fov: 40 },
    accentHex: "#C8A45C",
  },
  {
    id: "counter",
    displayIndex: 1,
    eyebrow: "01 · The Counter",
    title: "Bill in seconds. Stay GST-ready.",
    subtitle: "Create invoices with HUID, old-gold exchange, making charges and tax splits — then print a clean thermal tag.",
    chips: [
      { label: "HUID capture", objectId: "thermalTag", tooltip: "Scan or key 6-character BIS HUID codes directly onto each line item." },
      { label: "Old-gold exchange", objectId: "invoiceCard", tooltip: "Adjust melted/unmelted old gold deduction against taxable billing cleanly." },
      { label: "CGST / SGST / IGST", objectId: "invoiceCard", tooltip: "Automatic intra-state vs inter-state GST tax splits with Rule 159 PAN/Form 97 prompts." },
      { label: "Thermal barcode tags", objectId: "thermalTag", tooltip: "Print Code-128 tags via TSPL or receipts via 58mm/80mm ESC/POS printers." },
      { label: "Quotation -> invoice", objectId: "counterTray", tooltip: "Turn quick counter estimates into finalized tax invoices without re-typing." },
    ],
    cta: { label: "See billing flow", href: "#demo" },
    side: "left",
    analyticsId: "counter",
    camera: { position: [1.2, 1.35, -3.2], target: [0, 1.1, -4.5], fov: 39 },
    accentHex: "#C8A45C",
  },
  {
    id: "vault",
    displayIndex: 2,
    eyebrow: "02 · The Vault",
    title: "Know exactly where every piece is.",
    subtitle: "Track stock by location — vault, counter, branch or karigar — with barcode stock-takes and piece-level custody.",
    chips: [
      { label: "Vault -> counter -> karigar", objectId: "locationPins", tooltip: "Move stock intentionally between strongroom, tray counters, and artisan hands." },
      { label: "Barcode stock-take", objectId: "scannerBeam", tooltip: "Audit an entire showcase tray using phone camera or USB barcode scanner." },
      { label: "Piece + bulk weight", objectId: "vaultDoor", tooltip: "Manage single HUID pieces alongside gram-weighted bulk chains and nosepins." },
      { label: "Branch transfers", objectId: "locationPins", tooltip: "Transfer ornaments across showroom branches with custody logs." },
      { label: "Custody trail", objectId: "scannerBeam", tooltip: "Traceable status changes across every movement from inwarding to billing." },
    ],
    cta: { label: "See stock custody", href: "#demo" },
    side: "right",
    analyticsId: "vault",
    camera: { position: [-0.8, 1.45, -8.2], target: [0, 1.35, -9.2], fov: 39 },
    accentHex: "#197A56",
  },
  {
    id: "karigar",
    displayIndex: 3,
    eyebrow: "03 · The Karigar Bench",
    title: "Fine-metal balances that actually reconcile.",
    subtitle: "Issue metal, receive finished pieces, record wastage and ghatai, and settle labour — with a clear audit trail.",
    chips: [
      { label: "Issue / receive", objectId: "scale", tooltip: "Log pure/standard gold or silver issues and finished ornament returns by weight." },
      { label: "Wastage & ghatai", objectId: "goldDust", tooltip: "Keep approved ghatai separate from unrecovered scrap balances." },
      { label: "Labour payout", objectId: "ledgerCard", tooltip: "Record making remuneration and deductions linked to completed job cards." },
      { label: "Karigar metal balance", objectId: "scale", tooltip: "Track pending fine-metal custody per karigar down to milligram precision." },
      { label: "Job-work history", objectId: "ledgerCard", tooltip: "Timestamped record of every issue, scrap return, and completion batch." },
    ],
    cta: { label: "See karigar flow", href: "#demo" },
    side: "left",
    analyticsId: "karigar",
    camera: { position: [0.6, 1.2, -13.2], target: [0, 1.0, -14.0], fov: 39 },
    accentHex: "#C8A45C",
  },
  {
    id: "girvi",
    displayIndex: 4,
    eyebrow: "04 · The Girvi Locker",
    title: "Pledge packets, interest and redemption — without paper chaos.",
    subtitle: "Keep girvi packets, interest accrual, partial redemption and locker custody in one traceable record.",
    chips: [
      { label: "Pledge packet", objectId: "pledgePacket", tooltip: "Store ornament count, weight, fineness, and locker location per pledge packet." },
      { label: "Interest accrual", objectId: "interestCounter", tooltip: "Consistent simple or periodic interest accrual calculation at counter speed." },
      { label: "Partial redemption", objectId: "lockerDoor", tooltip: "Record principal part-payments and recalculate remaining balance cleanly." },
      { label: "Locker custody", objectId: "lockerDoor", tooltip: "Track physical locker slot before release authorization." },
      { label: "Customer history", objectId: "pledgePacket", tooltip: "Complete loan, receipt, and release timeline tied to customer mobile." },
    ],
    cta: { label: "See girvi flow", href: "#demo" },
    side: "right",
    analyticsId: "girvi",
    camera: { position: [-0.5, 1.3, -18.2], target: [0, 1.2, -19.0], fov: 39 },
    accentHex: "#197A56",
  },
  {
    id: "backoffice",
    displayIndex: 5,
    eyebrow: "05 · The Back Office",
    title: "Every rupee lands in the ledger.",
    subtitle: "Cash closing, kharcha, staff advances and payroll periods — designed around ledger-first workflows, not scattered spreadsheets.",
    chips: [
      { label: "Cash closing", objectId: "cashDrawer", tooltip: "Count physical note denominations across shifts and reconcile drawer variance." },
      { label: "Kharcha / advance", objectId: "kharchaSlip", tooltip: "Voucher shop expenses and staff salary advances against source cash/bank modes." },
      { label: "Payroll periods", objectId: "journalLines", tooltip: "Accrual-aware salary periods preventing double-counting across advances." },
      { label: "Salary revision history", objectId: "kharchaSlip", tooltip: "Keep staff compensation, incentives, and settlements structured per period." },
      { label: "Ledger-first workflows", objectId: "journalLines", tooltip: "Balanced Debit and Credit journal flows paired with billing and receipts." },
    ],
    cta: { label: "See accounts flow", href: "#demo" },
    side: "left",
    analyticsId: "backoffice",
    camera: { position: [0.7, 1.35, -23.2], target: [0, 1.2, -24.0], fov: 39 },
    accentHex: "#C8A45C",
  },
  {
    id: "owner",
    displayIndex: 6,
    eyebrow: "06 · The Owner's Desk",
    title: "See the shop. Not just the sales.",
    subtitle: "Stock value, cash position, karigar balances, girvi book, GST summary and staff dues — one owner view.",
    chips: [
      { label: "Stock value", objectId: "dashboardCards", tooltip: "Summary view of fine-metal stock, showroom trays, and vault holdings." },
      { label: "Cash position", objectId: "dashboardCards", tooltip: "Drawer, UPI, and bank collections across counter shifts." },
      { label: "Karigar balances", objectId: "dashboardCards", tooltip: "Open fine-metal and labour dues across active artisans." },
      { label: "Girvi book", objectId: "dashboardCards", tooltip: "Active principal, interest receivable, and maturing pledges." },
      { label: "GST summary", objectId: "dashboardCards", tooltip: "Tax summary and GSTR-1 invoice exports ready for CA review." },
    ],
    cta: { label: "Walk through your own shop in 20 minutes", href: "#demo" },
    side: "center",
    analyticsId: "owner",
    camera: { position: [0, 1.42, -26.8], target: [0, 1.42, -29.0], fov: 40 },
    accentHex: "#C8A45C",
  },
];
```

---

## SECTION 4 — ASSET STATE

- **`public/videos/` (`ls` / `Get-ChildItem`):** `hero-showroom.mp4` (`6,410,659` B), `chapter-counter.mp4` (`1,548,116` B), `chapter-vault.mp4` (`2,156,431` B), `chapter-karigar.mp4` (`2,058,080` B). *(Watermark-cleaned & re-encoded from `E:\GTA V\New folder (2)\` via `ffmpeg` v9.1; originals left intact at `E:\GTA V\New folder (2)\`.)*
- **`public/posters/`:** `hero-showroom.webp` (`46,978` B), `chapter-counter.webp` (`23,104` B), `chapter-vault.webp` (`42,984` B), `chapter-karigar.webp` (`45,422` B), `chapter-girvi.webp` (`42,984` B), `chapter-backoffice.webp` (`23,104` B), `chapter-owner.webp` (`46,978` B).
- **`public/models`, `public/textures`, `public/env`:** None exist (`MISSING` on disk).
- **Confirmation:** All 4 `public/videos/*.mp4` and all 4 required `public/posters/*.webp` (plus 3 poster-only chapters) **exist on disk**. Originals at `E:\GTA V\New folder (2)\` remain untouched; repo holds processed, watermark-free copies.

---

## SECTION 5 — API + AUTH SURFACE

| Route (`src/app/api/...`) | Methods | `resolveRequestBusinessId` | `requirePermission` | Actual Auth Guard |
|---|---|---|---|---|
| `accounts/bank-reconcile/route.ts` | GET, POST | No | Yes | `requirePermission` |
| `accounts/route.ts` | GET, POST | No | Yes | `requirePermission` |
| `admin/audit-logs/route.ts` | GET | No | No | `requireAdminSession` |
| `admin/auth/{login,logout}/route.ts` | POST | No | No | Public/Admin login |
| `admin/auth/me/route.ts` | GET | No | No | `requireAdminSession` |
| `admin/businesses/route.ts`, `[id]/route.ts` | GET, PATCH | No | No | `requireAdminSession` |
| `admin/overview/route.ts` | GET | No | No | `requireAdminSession` |
| `admin/plans/route.ts`, `promos/route.ts`, `subscriptions/route.ts` | GET, POST, PATCH | No | No | `requireAdminSession` |
| `admin/subscriptions/[id]/review/route.ts` | POST | No | No | `requireAdminSession` |
| `admin/support/route.ts` | GET, POST | No | No | `requireAdminSession` |
| `approvals/route.ts` | GET, POST | No | Yes | `requireMerchantSession` + `requirePermission` |
| `auth/{login,logout,otp/send,otp/verify,register,reset-pin}/route.ts` | POST | No | No | Public auth/OTP |
| `auth/me/route.ts` | GET | No | No | `requireUserSession` |
| `backup/route.ts` | GET, POST | No | Yes | `requireMerchantSession` + `requirePermission` |
| `billing/{manage,manual-submit,order,reconcile,upgrade}/route.ts` | POST | No | No | `requireBillingAuthority` (OWNER) |
| `billing/promo-validate/route.ts` | POST | No | No | **Neither** (promo validator) |
| `billing/subscription/route.ts` | GET | Yes | No | `resolveRequestBusinessId` |
| `bootstrap/route.ts`, `dashboard/route.ts`, `products/search/route.ts`, `pos/lock/route.ts`, `support/route.ts` | GET / POST | No | No | `requireMerchantSession` |
| `branches/route.ts`, `catalogue/share/route.ts`, `customers/crm/route.ts`, `metal-ledger/route.ts`, `stock/audit/route.ts` | GET, POST | No | Yes | `requirePermission` (+ `requireMerchantSession`/`BusinessId` on branches/crm) |
| `cron/outbox/route.ts` | POST, GET | No | No | Cron secret header check |
| `customers/route.ts`, `girvi/route.ts`, `invoices/route.ts`, `karigar/route.ts`, `purchases/route.ts`, `stock/route.ts`, `suppliers/route.ts`, `wholesale/route.ts` | GET, POST, PATCH | No | Yes | `requirePermission` / `requireAnyPermission` |
| `demo-request/route.ts`, `health/route.ts` | POST / GET | No | No | **Neither** (public landing form / health check) |
| `invoices/einvoice/route.ts` | POST | No | Yes | `requirePermission` |
| `karigar/portal/route.ts`, `public/catalogue/[token]/route.ts`, `public/repair/[token]/route.ts` | GET, POST | No | No | Signed portal token |
| `media/{confirm,upload-intent}/route.ts` | GET, POST | No | No (`AnyPerm`) | `requireAnyPermission` / `requireMerchantSession` |
| `onboarding/route.ts`, `settings/route.ts` | GET, PATCH | No | Yes | `requireMerchantSession` + `requirePermission` |
| `owner-exceptions/route.ts`, `reports/analytics/route.ts` | GET | No | Yes | `requirePermission` |
| `portals/tokens/route.ts`, `sync/outbox/route.ts` | POST | No | Yes | `requirePermission` |
| `products/route.ts` | GET, POST | Yes | No | `resolveRequestBusinessId` / `requireMerchantBusinessId` |
| `rates/route.ts` | GET, POST | Yes | Yes | `resolveRequestBusinessId` (GET) + `requirePermission` (POST) |
| `repairs/route.ts` | GET, POST, PATCH (via factory) | No | Yes | `requireAnyPermission` in `src/modules/repairs/apiHandlers.ts` |
| `staff/route.ts` | GET, POST, PATCH | No | Yes | `requirePermission` |
| `tenants/route.ts` | GET, POST, PATCH | No | No | `requireAdminSession` (`SUPER_ADMIN` on POST/PATCH) |
| `webhooks/payment/route.ts` | POST | No | No | Webhook HMAC signature |

- **Grep `adjustAccountBalance` across `src/`:** 0 matches (all ledger mutations go through `postBalancedJournalEntry`).
- **Grep `TODO` / `FIXME` / `HACK` across `src/`:** 0 matches.
- **Grep `postBalancedJournalEntry` across `src/`:**
  - `src/lib/accounting/journalService.ts:116` (definition), `:381` (reversal)
  - `src/app/api/accounts/route.ts:10, 204, 353`; `customers/route.ts:4, 240, 253, 266, 279`; `invoices/route.ts:57, 321`; `wholesale/route.ts:6, 745`
  - `src/lib/prismaBusinessHelper.ts:5, 14`; `accounting/bankReconciliationService.ts:5, 643`; `accounting/cashClosingService.ts:6, 321, 514, 529`; `accounting/staffPayrollService.ts:5, 90, 187, 231, 284, 364`; `inventory/auditService.ts:4, 763`; `invoicing/finalizeInvoiceService.ts:7, 1125`
  - `src/modules/girvi/lifecycleService.ts:5, 347, 574`; `karigar/service.ts:5, 583, 1006`; `repairs/service.ts:5, 285, 383, 486, 577, 708, 821, 851, 982, 1013`; `suppliers/service.ts:5, 586, 844, 993`.

```ts
// src/lib/authSessionHelper.ts (core guards L248-426; L1-247 implements HMAC-SHA256 sign/verify, cookie/Bearer extraction, & DB-reverified requireMerchantSession)
export async function requireMerchantBusinessId(
  request: Request,
  body?: any
): Promise<string> {
  const session = await requireMerchantSession(request, body);
  return session.businessId;
}

export function getSessionPermissions(session: ResolvedUserSession): Record<PermissionKey, boolean> {
  const role = (session.role || "SALESPERSON") as RoleType;
  return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.SALESPERSON;
}

export async function requirePermission(
  request: Request,
  permission: PermissionKey,
  body?: any
): Promise<ResolvedUserSession> {
  const session = await requireMerchantSession(request, body);
  const role = (session.role || "SALESPERSON") as RoleType;
  const permissions = ROLE_PERMISSIONS[role];
  if (!permissions || !permissions[permission]) {
    throw new Error(`Security Exception: Access denied. Role '${role}' lacks permission '${permission}'.`);
  }
  return session;
}

export async function requireBillingAuthority(
  request: Request,
  body?: any
): Promise<ResolvedUserSession> {
  const session = await requireMerchantSession(request, body);
  const role = (session.role || "SALESPERSON").toUpperCase();
  if (role !== "OWNER") {
    throw new Error(`Security Exception: Only the business OWNER can manage subscription billing (${role} denied).`);
  }
  return session;
}

export async function requireAnyPermission(
  request: Request,
  allowedPermissions: PermissionKey[],
  body?: any
): Promise<ResolvedUserSession> {
  const session = await requireMerchantSession(request, body);
  const role = (session.role || "SALESPERSON") as RoleType;
  const permissions = ROLE_PERMISSIONS[role];
  const ok = permissions && allowedPermissions.some((perm) => Boolean(permissions[perm]));
  if (!ok) {
    throw new Error(`Security Exception: Access denied. Role '${role}' lacks required permissions (${allowedPermissions.join(" | ")}).`);
  }
  return session;
}

export async function requireBranchScope(
  request: Request,
  session: ResolvedUserSession,
  body?: any
): Promise<string | null> {
  let queryBranch: string | null = null;
  try {
    const url = new URL(request.url);
    queryBranch = url.searchParams.get("branchId")?.trim() || null;
  } catch {}
  const bodyBranch = typeof body?.branchId === "string" && body.branchId.trim() ? body.branchId.trim() : null;
  if (queryBranch && bodyBranch && queryBranch !== bodyBranch) {
    throw new Error("Security Exception: Ambiguous branchId parameters between URL query and request body.");
  }
  const requestedBranchId = queryBranch || bodyBranch || null;
  const role = (session.role || "SALESPERSON").toUpperCase();
  const isExecutive = role === "OWNER" || role === "ADMIN";
  const assignedBranchId = session.branchId ? String(session.branchId).trim() : null;

  if (!isExecutive && assignedBranchId) {
    if (requestedBranchId && requestedBranchId !== assignedBranchId) {
      throw new Error(`Security Exception: Cross-branch access forbidden. You cannot access branch '${requestedBranchId}'.`);
    }
    return assignedBranchId;
  }

  if (requestedBranchId) {
    const branch = await prisma.branch.findFirst({ where: { id: requestedBranchId, businessId: session.businessId }, select: { id: true } });
    if (!branch) throw new Error(`Security Exception: Branch '${requestedBranchId}' does not belong to your showroom.`);
    return branch.id;
  }
  return null;
}

export async function resolvePublicBusinessId(request: Request, explicitFallback?: string): Promise<string | null> {
  try {
    const url = new URL(request.url);
    const qTenant = url.searchParams.get("tenantId") || url.searchParams.get("businessId");
    if (qTenant && qTenant.trim()) return qTenant.trim();
  } catch {}
  if (explicitFallback && explicitFallback.trim()) return explicitFallback.trim();
  return null;
}

export async function resolveRequestBusinessId(
  request: Request,
  body?: any,
  explicitFallback?: string
): Promise<string> {
  const session = extractSessionFromRequest(request, body);
  if (session?.businessId && session.businessId.trim()) return requireMerchantBusinessId(request, body);
  if (explicitFallback && explicitFallback.trim()) return explicitFallback.trim();
  throw new Error("Authentication Required: Valid cryptographically signed merchant session is required. Unauthenticated access is forbidden.");
}

export function authErrorResponse(error: unknown): NextResponse | null {
  const msg = error instanceof Error ? error.message : String(error || "");
  if (msg.startsWith("Authentication Required:")) return NextResponse.json({ error: msg }, { status: 401 });
  if (msg.startsWith("Security Exception:")) return NextResponse.json({ error: msg }, { status: 403 });
  return null;
}
```

---

## SECTION 6 — PRISMA

- **Migrations (`prisma/migrations/`):** `20261127092655_init`, `20261127161809_add_otp_and_optional_email_phone`, `20261130211500_saas_billing_entitlements_and_multitenant_indexes`, `20261221140000_gate_a2_accounting_sequences_payroll_closing`, `20261223223000_phase1_phase2_invoice_idempotency_branch_ledger`, `20261223232000_phase3_operations_hardening`, `20261224001000_phase4_search_indexes`, `20261224010000_phase5_metal_custody_audit`, `20261224020000_phase6_bank_recon_and_approvals`, `20261224030000_phase7_crm_catalogue_portals`, `20261229150000_saas_lifecycle_governance`, `migration_lock.toml`.
- **Models (75 total):**
  - **Tenancy & Auth:** `Business` (66f, showroom entity & settings root), `Branch` (12f, showroom/vault branch), `User` (20f, PIN-hashed staff account), `BusinessMembership` (10f, multi-branch user role binding), `OtpChallenge` (9f, email/phone OTP), `ShowroomMasterSettings` (22f, GST/invoice/tag studio JSON), `BusinessSequence` (6f, atomic FY counters), `AuditLog` (9f).
  - **Pricing, Catalog & Stock:** `MetalRate` (12f), `Product` (19f), `ProductVariant` (13f), `StockItem` (32f, serialized + bulk-weight inventory), `MediaAsset` (19f), `BarcodeTag` (13f), `StockMovement` (12f), `MetalCustodyMovement` (22f, fine-metal custody ledger), `StockAuditSession` (28f), `StockAuditScanItem` (24f), `OfflineOutboxMutation` (14f).
  - **POS, Customers & CRM:** `Invoice` (36f), `InvoiceItem` (16f), `Payment` (7f), `Customer` (26f), `CustomerFollowUp` (12f), `LoyaltyPointTransaction` (12f), `ShareableCatalogue` (16f), `CatalogueEnquiry` (11f).
  - **Suppliers, Wholesale & Artisans:** `Supplier` (16f), `PurchaseInvoice` (23f), `PurchaseItem` (15f), `SupplierPayment` (16f), `B2BPartner` (12f), `ConsignmentMemo` (23f), `ConsignmentMemoItem` (16f), `Karigar` (14f), `KarigarTransaction` (21f), `JobCard` (26f), `KarigarPortalToken` (10f), `KarigarJobProgressUpdate` (8f).
  - **Girvi, Repairs & Staff:** `GirviLoan` (29f), `GirviPayment` (14f), `PledgedOrnament` (8f), `RepairJob` (24f), `CustomBookingOrder` (23f), `ServicePayment` (16f), `StaffMember` (13f), `StaffSalaryPeriod` (17f), `StaffPayment` (20f).
  - **Accounting, Recon & Approvals:** `Account` (8f), `JournalEntry` (15f, double-entry header & reversals), `JournalLine` (7f), `ShopExpense` (18f), `DailyCashClosing` (30f, IST multi-shift cash reconciliation), `BankStatementLine` (18f), `BankReconciliationMatch` (13f), `ApprovalPolicy` (10f), `ApprovalRequest` (24f).
  - **SaaS Admin, Billing & Outbox:** `PlatformAdmin` (10f), `Plan` (19f), `PlanVersion` (12f), `PlanEntitlement` (7f), `BusinessSubscription` (28f), `SubscriptionPayment` (24f), `SubscriptionAddon` (8f), `SubscriptionRefund` (11f), `SubscriptionEvent` (10f), `PromoCode` (17f), `PromoCodePlan` (5f), `EntitlementOverride` (10f), `UsageCounter` (8f), `PlatformAuditLog` (9f), `PlatformOutboxEvent` (14f), `PaymentWebhookEvent` (6f), `SupportTicket` (14f), `PlatformAnnouncement` (10f).
- **Enums (28):** `RoleType` (`OWNER, ADMIN, MANAGER, ACCOUNTANT, SALESPERSON, INVENTORY_CLERK, KARIGAR_MANAGER`), `OtpChannel` (`EMAIL, PHONE`), `OtpPurpose` (`SIGNUP, LOGIN, RESET_PIN`), `MetalType` (`GOLD, SILVER, PLATINUM`), `StockStatus` (`IN_SHOWCASE, IN_VAULT, RESERVED, SOLD, WITH_KARIGAR, IN_REPAIR, ON_MEMO, DAMAGED, RETURNED_TO_SUPPLIER`), `MakingType` (`PERCENTAGE, PER_GRAM, FIXED`), `MediaType` (`DESIGN_RENDER, PIECE_PHOTO, HALLMARK_MACRO, CERTIFICATE, GENERAL_DOCUMENT`), `BarcodeTargetType` (`STOCK_ITEM, PRODUCT_VARIANT`), `TagFormat` (`BUTTERFLY_50x25, DUMBBELL_38x25, RECTANGLE_35x20`), `SyncStatus` (`QUEUED, SYNCING, SYNCED, CONFLICT, FAILED`), `InvoiceType` (`RETAIL_GST, WHOLESALE_GST, CASH_MEMO, ESTIMATE, OLD_GOLD_PURCHASE`), `InvoiceStatus` (`DRAFT, FINALIZED, CANCELLED, REFUNDED`), `PaymentMethod` (`CASH, UPI, CARD, BANK_TRANSFER, OLD_GOLD, CREDIT`), `KarigarTxnType` (`ISSUE_METAL, RECEIVE_ORNAMENT, PAY_LABOUR, RETURN_SCRAP, WASTAGE_ADJUSTMENT`), `GirviStatus` (`ACTIVE, RELEASED, AUCTIONED`), `AccountType` (`ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE`), `SubscriptionStatus` (`TRIALING, ACTIVE, PAST_DUE, GRACE_PERIOD, PAUSED, CANCELLED, EXPIRED, SUSPENDED, SUPERSEDED, PENDING_PAYMENT`), `OutboxEventStatus` (`PENDING, PROCESSING, COMPLETED, FAILED, DEAD_LETTER`), `BillingInterval` (`MONTHLY, QUARTERLY, YEARLY, LIFETIME`), `DiscountType` (`PERCENTAGE, FLAT`), `MetalCustodyLocation` (`VAULT, SHOWCASE, KARIGAR, GIRVI_CUSTODY, REPAIR_BENCH, WHOLESALE_MEMO, MELTING_SCRAP, EXTERNAL_SOLD, SUPPLIER_RETURNED`), `MetalOwnershipType` (`BUSINESS_OWNED, CUSTOMER_OWNED`), `MetalMovementKind` (18 kinds: `INWARD`..`REVERSAL`), `StockAuditStatus` (`IN_PROGRESS, PENDING_REVIEW, APPROVED, CANCELLED`), `AuditScanResult` (`PENDING, FOUND, MISSING, UNEXPECTED, DUPLICATE_SCAN, BULK_VARIANCE, SOLD_DURING_AUDIT, TRANSFERRED_DURING_AUDIT`), `BankLineStatus` (`UNMATCHED, SUGGESTED, MATCHED, PARTIAL, AMBIGUOUS, DISPUTED`), `ApprovalActionType` (`LARGE_DISCOUNT, INVOICE_REFUND, STOCK_ADJUSTMENT, EXCESS_WASTAGE, CASH_VARIANCE, RATE_OVERRIDE, PAYROLL_CORRECTION`), `ApprovalStatus` (`PENDING, APPROVED, REJECTED, EXECUTED, EXPIRED`).

---

## SECTION 7 — ANDROID (`E:\Jewel Bill App\ANDROID`)

*(Note: No `android/` directory exists inside `e:\Downloadss\jewellery-os`; the native Kotlin Compose Android app lives at `E:\Jewel Bill App\ANDROID`.)*
- **Top-level structure:** `app/`, `core/{database,datastore,designsystem,hardware,model,network,security,sync}`, `feature/{auth,customers,dashboard,inventory,operations,platform,pos,rates}`, `gradle/libs.versions.toml`, `build.gradle.kts`, `settings.gradle.kts`, `QUALITY_REDESIGN/` docs.
- **ViewModels (11):** `ShellCommandViewModel` (global quick-search/command palette), `AuthViewModel` (PIN/OTP login, signup, tenant session, admin switch), `CustomersViewModel` (customer CRUD & udhar settlement), `DashboardViewModel` (bootstrap, summary analytics, onboarding & support tickets), `InventoryViewModel` (stock CRUD, faceted search, S3 photo upload, thermal tag print), `InventoryGovernanceViewModel` (metal custody ledger & physical stock audits), `OperationsViewModel` (Girvi, Karigar, purchases, repairs, wholesale memos, accounts, cash closing, staff payroll), `GovernanceOperationsViewModel` (bank reconciliation, approval policies & owner exceptions), `PlatformViewModel` (billing/Razorpay, promo validation, SaaS outbox/sync console, super-admin panels), `PosViewModel` (live POS cart, locks, invoice finalization, returns, offline queue), `RatesViewModel` (metal rate entry & history).
- **Network layer (`core/network/`):** `NetworkClient.kt` (OkHttp + `SessionAuthInterceptor` + Kotlinx Serialization), `JewelBillApi.kt` (Retrofit interface mapping directly to `api/auth/*`, `api/bootstrap`, `api/dashboard`, `api/invoices*`, `api/pos/lock`, `api/sync/outbox`, `api/stock`, `api/products*`, `api/media/*`, `api/rates`, `api/customers`, `api/accounts`, `api/girvi`, `api/karigar`, `api/purchases`, `api/suppliers`, `api/wholesale`, `api/repairs`, `api/staff`, `api/catalogue/share`, `api/reports/analytics`, `api/billing/*`, `api/onboarding`, `api/support`, `api/admin/*`, `api/tenants`, plus `PresignedUploadApi` PUT), `ApiDtos.kt`, `OperationsDtos.kt`, `Phase5To8Dtos.kt`.
- **Hardware (`HardwareIntegration.kt`):** Confirmed present (`711` lines); supports **ESC/POS** thermal receipts (`buildEscposReceipt`), **TSPL** jewellery barcode/HUID tags (`buildTsplJewelleryTag`), **TCP port 9100**, **Bluetooth**, and **USB** transports, plus **CameraX + ML Kit** barcode scanning, **ZXing** Code-128 & QR generation, and HID hardware scanner key-event buffer.
- **Gradle dependencies (`libs.versions.toml`):** Jetpack Compose (`bom` + Material3 + Material Icons Extended + Navigation Compose), Kotlin Coroutines + Kotlinx Serialization JSON, Hilt DI + Hilt Navigation/Work, Retrofit + OkHttp + MockWebServer, Room + KSP, DataStore Preferences, AndroidX Security Crypto, WorkManager, CameraX + ML Kit Barcode Scanning, Coil Compose, ZXing Core, JUnit/MockK/Turbine/Robolectric.

---

## SECTION 8 — TESTS + TOOLING

- **Test & QA files (`68` total):**
  - `tests/` (52): `accounts/accounts.test.ts`, `auth/auth.test.ts`, `billing/billing.test.ts`, `dashboard/dashboard.test.ts`, `girvi/girvi.test.ts`, `inventory/inventory.test.ts`, `karigar/karigar.test.ts`, `pricing/engine.test.ts`, `rates/rates.test.ts`, `repairs/repairs.test.ts`, `reports/reports.test.ts`, `settings/{cloudBackup,settings}.test.ts`, `suppliers/suppliers.test.ts`, `wholesale/wholesale.test.ts`, `a1_security_lockdown.test.ts`, `a2_accounting_payroll_closing.test.ts`, `a3_invoice_offline_convergence.test.ts`, `b1_staff_closing_ui_contracts.test.ts`, `barcode_engine.test.ts`, `c1_karigar_girvi_purchases_bookings.test.ts`, `cross_system_propagation.test.ts`, `customization_studio.test.ts`, `entitlements.test.ts`, `faceted_search.test.ts`, `inventory_wholesale_lenden.test.ts`, `master_plan_hardening.test.ts`, `media_storage.test.ts`, `milestone9_acceptance.test.ts`, `offline_sync.test.ts`, `phase1_invoice_engine_idempotency.test.ts`, `phase1c_test_db_guard.test.ts`, `phase2_branch_accounting_offline_sync.test.ts`, `phase3a_girvi_lifecycle.test.ts`, `phase3b_karigar_reconciliation.test.ts`, `phase3c_purchases_suppliers.test.ts`, `phase3d_bookings_repairs.test.ts`, `phase4a_modular_loading.test.ts`, `phase4b_search_optimization.test.ts`, `phase4c_api_contracts.test.ts`, `phase5_enterprise_features.test.ts`, `phase5_metal_custody_and_audit.test.ts`, `phase6_bank_recon_approvals_exceptions.test.ts`, `phase7_crm_catalogue_portals_analytics.test.ts`, `phase8_security_dr_observability_pos.test.ts`, `promos.test.ts`, `remediation_rbac_regression.test.ts`, `saas_lifecycle_fixes.test.ts`, `sarafa_accounting_and_tax.test.ts`, `second_pass_remediation.test.ts`, `security_and_payments.test.ts`, `themes.test.ts`.
  - `qa/` (16 `.spec.ts`): `accessibility/a11y.spec.ts`, `database/{backup-restore,financial-integrity}.spec.ts`, `exploratory/explorer.spec.ts`, `journeys/{01-public-onboarding,02-super-admin}.spec.ts`, `performance/performance.spec.ts`, `security/{subscriptions-entitlements,tenant-isolation}.spec.ts`, `visual/responsive-visual.spec.ts`, `workflows/{erp-modules,offline-sync,pos-billing-inventory,rbac-personas,remediation-regression,second-pass-regression}.spec.ts`.
- **Scripts (also in `package.json`):** `dev`, `build`, `lint`, `test` (`test:unit` running 43 `tsx --test` suites), `test:integration`, `test:all`, `test:browser`, `qa:setup`, `qa:cleanup`, `qa:smoke`, `qa:ui`, `qa:workflows`, `qa:security`, `qa:accessibility`, `qa:visual`, `qa:performance`, `qa:report`, `qa:full`.
- **`npm run lint`:** **PASS** (`LINT_EXIT=0`, 0 errors, 0 warnings):
```text
> jewellery-os@0.1.0 lint
> eslint
```
- **`npx tsc --noEmit`:** **PASS** (`TSC_EXIT=0`, empty output / 0 errors).
- **`npm run build`:** **FAIL (`BUILD_EXIT=1`, `ELAPSED_SEC=4.31`)** due to Windows DLL file lock from the already-running `next start` process (`task-14666`):
```text
> jewellery-os@0.1.0 build
> prisma generate && next build --webpack

Environment variables loaded from .env
Prisma schema loaded from prisma\schema.prisma
Error: 
EPERM: operation not permitted, rename 'E:\Downloadss\jewellery-os\node_modules\.prisma\client\query_engine-windows.dll.node.tmp28620' -> 'E:\Downloadss\jewellery-os\node_modules\.prisma\client\query_engine-windows.dll.node'
```

---

## SECTION 9 — WHAT IS ACTUALLY RENDERING

- **Claim-guardrail grep across `src/`:** Zero matches for `"100% GST compliant"`, `"staff cannot see accounts"`, `"complete double-entry ledger"`, `"zero stock loss"`, or `"The only ERP for Sarafa"`. All 5 replaced phrases were applied (`GST-ready billing workflows`, `Permission-aware access controls...`, `Ledger-first workflows...`, `Custody trail and barcode stock-takes`).
- **`ShowroomCanvas` mount status:** Unmounted. Exact import & JSX in `src/components/landing/LandingShell.tsx` lines 12 & 38:
  `import { ScrollVideoLayer } from "./video/ScrollVideoLayer";` and `<ScrollVideoLayer />`. (`ShowroomCanvas`, `MobileSequence`, and `ReducedGallery` remain in repo unmounted.)
- **Theme attributes on `/`:** Live rendered `<html data-theme="dark">` and `<meta name="theme-color" content="#0B0B0C">` (Root `src/app/layout.tsx` still SSR-emits `data-theme="light"`, immediately overridden pre-paint by its inline script when `window.location.pathname === "/"` and by `src/app/(landing)/layout.tsx` + `ShowroomContext`).
- **Live Ephemeral `next start` Verification (`127.0.0.1:3198`, started -> fetched via headless Chromium -> stopped cleanly):**
  - **Console / page errors (`CONSOLE_ERRORS_WARNINGS`):** `[]` (0 browser console errors/warnings). Server log emitted offline `prisma:error` lines because `ep-patient-lake-bdbixfly.c-8.us-east-2.aws.neon.tech:5432` is unreachable in the sandbox, then fell back cleanly to `FALLBACK_PLANS`.
  - **DOM Summary:** `canvasCount: 0`, `videoCount: 4` (entrance, counter, vault, karigar slots), `dataTheme: "dark"`, `themeColor: ["#0B0B0C"]`, `totalTextLines: 175`.
  - **Visible text excerpt (first ~40 lines):** `Skip to showroom walkthrough` → `JewelBill / SHOWROOM TO VAULT OS` → nav links → `Every gram. Every bill. Every promise.` → `01 · THE COUNTER` → `02 · THE VAULT` → `03 · THE KARIGAR BENCH` → `04 · THE GIRVI LOCKER` → `05 · THE BACK OFFICE` → `06 · THE OWNER'S DESK` → `TRUST & ARCHITECTURAL GUARDRAILS` → `TRANSPARENT SHOWROOM PLANS` (4 plans) → `COMMON QUESTIONS` → `Book a 20-minute showroom demo` → `Direct Showroom Sign In & Trial Registration` → Footer + right-edge room rail (`ENTRANCE`..`OWNER`).
  - **Rendered `outerHTML` prefix (minified HTML is 1 line total; excerpt showing `<head>`, pre-paint dark script, fixed `<ScrollVideoLayer>`, `<header>`, and `<section id="entrance">`):**
```html
<html lang="en" class="__variable_7c7bf3 __variable_aa22b9 dark" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes"><link rel="preload" as="image" href="/posters/hero-showroom.webp" fetchpriority="high"><link rel="preload" as="image" href="/posters/chapter-counter.webp">...<meta name="theme-color" content="#0B0B0C"><title>JewelBill · Showroom-to-Vault Operating System for Indian Jewellers</title>...</head><body class="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] font-sans antialiased"><script>(function(){try{var isLanding=window.location.pathname==="/";var t=isLanding?"dark":localStorage.getItem("jewelbill_theme_v1");if(t==="light"||t==="dark"||t==="emerald"||t==="sapphire"){var r=document.documentElement;r.setAttribute("data-theme",t);r.classList.remove("light","dark","emerald","sapphire");r.classList.add(t);if(t!=="light")r.classList.add("dark");}}catch(e){}})();</script><div data-theme="dark" data-landing="true" class="dark min-h-screen bg-[#0B0B0C] text-[#F4E9D8]"><div class="relative min-h-screen bg-[#0B0B0C] text-[#F4E9D8]..."><div aria-hidden="true" class="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#0B0B0C]">...[HeroVideo + 6 ChapterLayers]...</div><header class="fixed top-0 inset-x-0 z-40 h-[72px]...">...</header><main id="main" class="relative z-10"><section id="entrance" data-chapter="entrance"...><h1 id="entrance-title"...>Every gram. Every bill. Every promise.</h1>...</section>...</main>...</body></html>
```

---

## SECTION 10 — OPEN QUESTIONS / SUSPICIONS

- `src/app/(landing)/page.tsx`: `export const dynamic = "force-dynamic";` runs `prisma.plan.findMany()` on every visitor request to `/`, adding cold-start / DB-timeout latency on the marketing landing page instead of ISR caching (`revalidate`).
- `src/components/providers/RootProviders.tsx` & `src/context/ShowroomContext.tsx`: Wrapping `(landing)` inside `AuthProvider` and `ShowroomProvider` forces public landing visitors to hydrate ERP client context and auth state unnecessarily on `/`.
- `src/app/layout.tsx`: Root `<html>` still SSR-renders `data-theme="light"` and light `viewport.themeColor`, relying on the inline script + `ShowroomContext` `useEffect` to flip `/` to `data-theme="dark"`.
- `src/app/api/products/route.ts`: Calls `resolveRequestBusinessId` (GET) and `requireMerchantBusinessId` (POST) without calling `requirePermission`, leaving product creation/listing un-gated by role permission (e.g. accessible to `SALESPERSON`).
- `src/app/api/{bootstrap,dashboard,pos/lock,products/search,support}/route.ts`: Rely on `requireMerchantSession` without `requirePermission(...)`, so role-based data redaction on `/api/dashboard` and `/api/bootstrap` should be checked inside the route bodies.
- `src/components/landing/Nav.tsx`: Desktop navbar displays two "Sign In" controls side by side (`<a href="#login">Sign In</a>` inside `<nav>` and `<button onClick={openLoginModal}>Sign In</button>` in the right cluster).
- `src/components/landing/chapters/chapters.config.ts`: Two chip labels use literal ASCII `"->"` (`"Quotation -> invoice"`, `"Vault -> counter -> karigar"`), while headings use typographic characters.
- `package.json` & `src/components/landing/three/` + `fallbacks/`: `@react-three/fiber`, `three`, `@types/three`, and 17 unmounted 3D/fallback files remain in the repository after migrating `/` to video.
- `e:\Downloadss\jewellery-os\prisma` DLL lock: `npm run build` failed in 4.31s (`EPERM` renaming `query_engine-windows.dll.node`) because background server process `task-14666` (`next start` on port 3000) holds the Windows Prisma DLL open.
- Untracked/unclean working tree items: `debug.log`, `repomix-output.xml`, deleted `src/components/marketing/LandingSceneShowcase.tsx`, and the native Kotlin Android app residing in sibling directory `E:\Jewel Bill App\ANDROID` rather than inside this repo.
