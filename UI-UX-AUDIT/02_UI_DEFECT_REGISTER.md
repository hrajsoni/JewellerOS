# 02. JewelBill UI & Interaction Defect Register

Severity Scale: **P0** (App/workflow breaking or security/data loss) · **P1** (Important feature broken/miswired) · **P2** (Significant usability/visual/responsive defect) · **P3** (Minor UI/a11y/consistency polish) · **P4** (Optional enhancement)

---

## P0 — Critical Defects

| ID | Class | Route / File | Description | Reproduction | Expected vs Actual | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DEF-UI-001** | BROKEN | `src/components/auth/LoginModal.tsx:456-496`, `FastRoleSwitcher.tsx:18,89-110` | Staff Switcher displays plaintext PINs (`PIN: {u.pin}`) and switches directly to `OWNER` without PIN verification; `FastRoleSwitcher` staff rows ignore clicked user. | Sign in as Salesperson -> open Staff Switcher -> click Owner row. | **Expected:** PIN prompt required to switch profiles, PINs masked. **Actual:** Switches immediately with zero auth. | **Fixed & Browser Verified** |
| **DEF-UI-002** | MISWIRED | `src/components/search/CommandPalette.tsx:53,158-181`, `AppShell.tsx:325-332` | `CommandPalette` missing props from `AppShell`: "Live Metal Rates" navigates to `/calculator`; Stock item navigates to `/invoices`; Customer ignores ID; reads hardcoded `"tenant-sandhya-jaipur"` from localStorage. | Press `Ctrl+K` -> click Live Metal Rates or any Stock item. | **Expected:** Opens `MetalRatesModal` / adds stock to POS / uses active tenant `ShowroomContext`. **Actual:** Navigates to wrong tabs with stale tenant data. | **Fixed & Browser Verified** |
| **DEF-UI-003** | BROKEN | `src/components/calculator/CounterQuickCartDrawer.tsx:158-174`, `src/app/pos/page.tsx:175-178` | Checkout from Cart Drawer drops `applyGst`, `oldGoldItems`, and split payments (`splitCash`, `splitUpi`, `splitCard`), and silently fails on empty customer name. | Add item -> open Cart -> add Old Gold & split payments -> click "Generate Tax Invoice". | **Expected:** Carries GST, Old Gold, and split payments into BillingWorkspace (or shows validation if name blank). **Actual:** Silently discards them. | **Fixed (Code + Build)** |
| **DEF-UI-004** | BROKEN | `src/app/globals.css`, `TaxInvoiceModal.tsx`, `JewelleryBarcodeTag.tsx`, `SalesReturnModal.tsx` | Missing `@media print` CSS isolation rules; `.no-print` is not defined. | Click "Print Invoice" or "Print Tag". | **Expected:** Prints only `#printable-invoice` / `#jewellery-printable-tag`. **Actual:** Prints sidebar, header, modal backdrop, and toolbar. | **Fixed (CSS + Build)** |
| **DEF-UI-005** | BROKEN | `src/context/ShowroomContext.tsx:227-262`, `src/lib/offline/syncManager.ts:222`, `AppShell.tsx:181` | Offline IndexedDB outbox (`queueInvoiceMutation`, `processOutbox`) is disconnected from `ShowroomContext`; failed mutations are lost on reload, `'SYNCING'` items stick on crash, and `AppShell` shows no offline banner. | Go offline -> create invoice/stock -> reload page. | **Expected:** Queued in IndexedDB, synced on reconnect, offline banner visible. **Actual:** Lost on reload with no offline indicator. | **Fixed (Code + Build)** |

---

## P1 — High-Priority Defects

| ID | Class | Route / File | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-UI-006** | MISWIRED | `src/app/billing/page.tsx`, `src/components/layout/AppShell.tsx:201,220,249` | `/billing` exports POS Calculator while Trial/Upgrade Plan buttons in `AppShell` link to `/billing` expecting Subscription & Plans. | Open (Wave 1) |
| **DEF-UI-007** | INCOMPLETE | `src/components/billing/BillingWorkspace.tsx:196-257,711-896,1074` | No UI controls for `applyGst`, `customerState` (IGST), `customerPan` (Rule 114B warns PAN required with no input!), `ogMeltDeduction`, Section 269ST cash >= ₹2L guard, or duplicate-submit guard. | Open (Wave 2) |
| **DEF-UI-008** | BROKEN | `src/components/invoicing/TaxInvoiceModal.tsx:393-404` | Hardcodes CGST+SGST only; ignores `igstAmount` on inter-state invoices. | Open (Wave 2) |
| **DEF-UI-009** | DEAD | `src/components/calculator/CounterCalculator.tsx:296-307,991-997` | "Owner View" toggle does nothing for non-owners (doesn't open `openLoginModal()`); zero/empty weight items can be added to cart/bill. | Open (Wave 2) |
| **DEF-UI-010** | BROKEN | `src/components/suppliers/PurchaseManager.tsx:157,849-853,968,1045,1098` | Modal `Cancel` buttons lack `type="button"` inside `<form>` (submitting form on cancel!); 24K & 925 Silver use `0.585` purity factor; changing purity doesn't recalculate. | Open (Wave 1) |
| **DEF-UI-011** | BROKEN | `src/components/karigar/KarigarManager.tsx:675-678,1007-1018,1255` | Cancelling BIS HUID `prompt()` still completes Job Card with fake `"HM916-OK"`; Silver/18K fine gold deductions hardcode `22/24`. | Open (Wave 1) |
| **DEF-UI-012** | MISWIRED | `src/components/girvi/GirviManager.tsx:67,836-846` | Selecting `"925 Pure Silver"` in New Girvi modal leaves `metal: "gold"`, inflating Pledged Gold KPI. | Open (Wave 1) |
| **DEF-UI-013** | BROKEN | `src/components/accounts/AccountsManager.tsx:163-190,636-648,1575` | Cash Closing state initializes once on mount (stale after async load) and hardcodes ₹81,100 default physical notes; `count10` input missing. | Open (Wave 2) |
| **DEF-UI-014** | MISLEADING | `src/components/reports/ReportsOverview.tsx:68,250,560,994-1006` | Karigar Audit displays hardcoded fake fallbacks (`150.0g`, `138.5g`, `₹32,500`); GSTIN hardcoded to `08AAAAJ1234F1Z8`; GST export ignores `timeRange` filter. | Open (Wave 2) |
| **DEF-UI-015** | BROKEN | `src/components/settings/SubscriptionBillingManager.tsx:114-143,244,300` | Manual UPI/Bank submit returns early without `setUpgrading(false)` (button stuck disabled); modal state leaks across opens. | Open (Wave 4) |
| **DEF-UI-016** | BROKEN | `src/app/admin/layout.tsx:23-48,71,133`, `src/app/admin/subscriptions/page.tsx:73-149` | Admin sidebar stacks full height above content on mobile; protected shell flashes before auth redirect; `subscriptions` duplicates `handleReviewPayment` inside `.map()` and sends `"Approved..."` notes on Reject. | Open (Wave 4) |
| **DEF-UI-017** | BROKEN | `src/app/privacy/page.tsx`, `terms/page.tsx`, `WholesaleManager.tsx`, `wholesale/store.ts` | `npm run lint` (`eslint src/`) fails with 27 errors (`react/no-unescaped-entities`, `preserve-manual-memoization`, `prefer-const`). | Open (Wave 1) |
| **DEF-UI-018** | INCOMPLETE | `src/app/` (missing `error.tsx`, `not-found.tsx`), `GlassDialog.tsx`, `MotionPrimitives.tsx` | Missing Next.js error boundaries; `GlassDialog` lacks `role="dialog"`, `aria-modal`, focus trap; `prefers-reduced-motion` unsupported; `localStorage` SSR hydration mismatches. | Open (Wave 5) |
| **DEF-UI-019** | MISWIRED | `src/app/catalogue/page.tsx:17-19`, `InventoryManager.tsx:91-98,141-161` | Catalogue "Print Tag" navigates to `/inventory?barcode=...` which is ignored; Inventory unknown barcode scan fails silently; weights `<= 0` not validated. | Open (Wave 2) |

---

## P2 — Significant Usability, Visual & Responsive Defects

| ID | Route / File | Description | Status |
| :--- | :--- | :--- | :--- |
| **DEF-UI-020** | `CounterCalculator.tsx:1125`, `AppShell.tsx` | Mobile floating Quick Cart bar (`bottom-6 z-40`) overlaps mobile bottom nav (`bottom-0 z-30`), and bottom nav overlaps scrolled dashboard/POS content (`390px`/`768px`). | Open (Wave 5) |
| **DEF-UI-021** | `InventoryManager.tsx`, `page.tsx`, `FinancialOverview.tsx` | Browser QA observed truncation at 1280px/390px: Purity select (`22...`/`92...`), TopRateBar (`Sandh...`), KPI titles (`Today's Sales Turn...`), `0 bills` badge wrapping, `Net Wt` `g` wrapping. | Open (Wave 3) |
| **DEF-UI-022** | `SalesReturnModal.tsx:184`, `StockAuditModal.tsx:154`, `StockMovementModal.tsx:171` | Internal tags `(DEF-019)` and `(DEF-018)` visible in modal titles; `StockMovementModal` renders raw LaTeX `$\rightarrow$`. | Open (Wave 3) |
| **DEF-UI-023** | `MetalRatesModal.tsx`, `TaxInvoiceModal.tsx`, `StockAuditModal.tsx`, `BulkStockImportModal.tsx`, `JewelleryBarcodeTag.tsx` | Tables & fixed `w-[360px]` tag modal missing `overflow-x-auto` / responsive width on 360px–390px mobile. | Open (Wave 5) |
| **DEF-UI-024** | `CustomerLedger.tsx`, `AccountsManager.tsx`, `PurchaseManager.tsx`, `ReportsOverview.tsx` | Desktop tables lack mobile card views (`<640px`), and tab bars / modal 2-3 column grids lack `flex-wrap` / `sm:` responsive prefixes. | Open (Wave 5) |
| **DEF-UI-025** | `WholesaleManager.tsx:55,412`, `RepairsManager.tsx:548,606` | `WholesaleManager` `onConvertMemoToInvoice` unwired (DEAD) & staged items cannot be deleted; `RepairsManager` custom bookings cannot be marked `"delivered"`. | Open (Wave 2) |
| **DEF-UI-026** | `admin/businesses/page.tsx:393`, `admin/plans/page.tsx:48,80`, `admin/promos/page.tsx:295` | `SET_OVERRIDE` sends `NaN`/`null` when default `20` untouched; Plans hardcodes `"4 Active Tiers"`; Promos clearing `maxDiscount` sets `0` instead of `null`; all admin pages lack error/loading banners. | Open (Wave 4) |
| **DEF-UI-027** | `CustomerLedger.tsx:779`, `staff/page.tsx`, `CatalogueManager.tsx` | Missing duplicate-submit guards across forms; `CustomerLedger` claims Neon sync while saving locally only; `CatalogueManager` filter categories don't match create options. | Open (Wave 2) |
| **DEF-UI-028** | `SettingsManager.tsx:70,605-622,770` | Barcode live tag preview is hardcoded (ignores toggles); `SettingsManager` doesn't sync `initialSettings` changes; `(DEF-023)` exposed in UI. | Open (Wave 4) |
| **DEF-UI-029** | `AuthContext.tsx:76-81,105-108`, `auth/store.ts:213,256`, `JewellerSwitcherModal.tsx` | `AuthContext` seeds `DEFAULT_SESSION` (`OWNER`) before `/api/auth/me`; skips re-check after client nav from `/admin`; `auth/store.ts` hardcodes `"Sandhya Jewellers"` on fallback. | Open (Wave 1) |
| **DEF-UI-030** | `ShowroomContext.tsx:239-253,266-305`, `GlassSelect.tsx:66` | React 19 state-updater closure bug in `updateStockItem`; un-memoized Provider value; `GlassSelect` popover can clip right edge on narrow right-aligned triggers on 360px. | Open (Wave 3) |
