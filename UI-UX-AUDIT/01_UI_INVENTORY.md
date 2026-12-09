# 01. JewelBill Complete UI Inventory

**Audit Date:** 2026-12-10  
**Branch:** `dev`  
**Total App Router Pages:** 29 (`/` + 17 merchant/public routes + 7 `/admin/*` routes + 4 policy/contact routes)

## 1. Merchant & Core ERP Routes

| Route | Page & Purpose | Major Components | Key Actions / Interactions | Data / API Dependencies | States Handled | Responsive (Desktop / Tablet / Mobile) | Key Findings |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | Executive Control Board & Dashboard | `AppShell`, `TopRateBar`, `GlassSidebar`, `FinancialOverview`, `TaxInvoiceModal`, `CommandPalette` | Quick-launch tiles, KPI drilldowns, rate modal, showroom switcher, role switcher, print invoice | `ShowroomContext` (`/api/bootstrap`, `/api/billing/subscription`) | Auth loading, connected, syncing; missing offline/error banner | Desktop clean; `0 bills` badge wraps; mobile bottom nav overlaps bottom cards | Minor KPI label truncation; `CommandPalette` miswired |
| `/pos` | Counter POS & Tax Billing | `CounterCalculator`, `CounterQuickCartDrawer`, `BillingWorkspace`, `TaxInvoiceModal`, `SalesReturnModal` | Weigh ornament, quick presets, bargain target, add to cart, old gold exchange, split payment, finalize GST bill, return | `ShowroomContext`, `/api/invoices`, `/api/pos/lock`, `localStorage` | Cart empty/populated; missing zero-weight validation & duplicate-submit guard | Desktop clean; mobile floating cart bar (`bottom-6 z-40`) collides with bottom nav (`bottom-0 z-30`) | `CounterQuickCartDrawer` drops GST, Old Gold & split pay; `BillingWorkspace` missing PAN/State/GST UI |
| `/calculator` | Alias to `/pos` | Re-exports `src/app/pos/page.tsx` | Same as `/pos` | Same as `/pos` | Same as `/pos` | Same as `/pos` | Intentional POS entry alias |
| `/billing` | **Miswired** (Currently exports `/pos`, expected Subscription Billing) | Re-exports `src/app/pos/page.tsx` | `AppShell` Trial/Upgrade buttons navigate here expecting Subscription & Plans | `/api/billing/subscription`, `/api/billing/order` | N/A (renders POS Calculator) | N/A | **P1 MISWIRED:** Upgrade Plan CTA lands on POS Calculator instead of Subscription Billing |
| `/invoices` | Invoices Registry | `InvoicesRegistry`, `TaxInvoiceModal`, `SalesReturnModal` | Search invoices, view/print tax invoice, process sales return & credit note | `ShowroomContext.invoices`, `/api/invoices` | Empty state, search; print lacks `@media print` CSS | Desktop clean; modal invoice table lacks `overflow-x-auto` on 390px | Print prints entire app shell; IGST hidden in `TaxInvoiceModal` |
| `/inventory` | Stock & Vault Inventory | `InventoryManager`, `BulkStockImportModal`, `StockMovementModal`, `StockAuditModal`, `JewelleryBarcodeTag` | Barcode scan, add/edit ornament, metal toggle, purity select, bulk CSV import, movement history, blind audit, print tag | `ShowroomContext.stockItems`, `/api/stock`, `/api/media/*` | Empty state; unknown barcode scan fails silently | Purity badge truncates (`22...`); `360px` tag modal & audit table overflow | Missing weight validation (`gross <= 0`); `?barcode=` query param ignored |
| `/catalogue` | Design & Variant Catalogue | `CatalogueManager` | Filter by metal/category, search, expand design, add design/variant, print tag link | `localStorage` (`catalogue/store.ts`) | Missing empty search state | Design header row lacks `flex-wrap` on 360px | Filter options mismatch creation options; `Print Tag` link ignored by `/inventory` |
| `/customers` | Customer Directory & Udhar Ledger | `CustomerLedger` | Tier tabs, search, add customer, view ledger, settle Udhar / Advance (CR/DR) | `ShowroomContext.customers`, `customers/store.ts` | Empty search assumes query; no loading/error banner | 7-col table overflows `<640px`; tab bar lacks wrap | Claims Neon sync but only writes locally; negative credit styled emerald |
| `/accounts` | Cash Drawer, Expenses & Day Book | `AccountsManager` | 4 tabs (Overview, Expenses, Cash Closing, Day Book), log expense, denomination tally | `ShowroomContext`, `accounts/store.ts`, `localStorage` | Missing empty search state in Expenses/Accounts | Day Book 7-col table overflows mobile; modal grids cramped | Cash closing state stale on async load; hardcoded ₹81,100 default notes |
| `/girvi` | Gold Loan / Pledged Collateral | `GirviManager` | Filter/sort loans, new Girvi loan, interest calc, release loan, print/WhatsApp ticket | `ShowroomContext.girviLoans`, `/api/girvi` | Uses native `confirm()`; no async loading | Sort bar & count lack `flex-wrap` on 360px | Selecting `925 Pure Silver` leaves `metal: "gold"`; form reset incomplete |
| `/karigar` | Artisan Bullion & Job Cards | `KarigarManager` | 3 tabs (Artisans, Job Cards, Ledger), create job card, issue metal, receive ornament, pay labour, HUID verify | `ShowroomContext`, `/api/karigar` | Missing empty state on Artisans tab; uses `prompt()` | Tab bar & modal grids overflow 360px | Cancelling HUID prompt still completes with fake `"HM916-OK"`; hardcoded `22/24` deduction |
| `/purchases` | Supplier & Bullion Purchases | `PurchaseManager` | 3 tabs (Suppliers, Invoices, Payments), register supplier, simple parcha / detailed purchase, pay supplier | `ShowroomContext`, `/api/purchases`, `/api/suppliers` | Uses `alert()`; search hidden on 2 tabs | 8-col & 5-col tables + tab bar overflow mobile | `Cancel` buttons submit form (`type="submit"`); 24K/925 factor wrong (`0.585`) |
| `/wholesale` | B2B Consignment & Len-Den | `WholesaleManager` | Issue memo, return/settle Len-Den, local wholesale purchase, B2B partners | `ShowroomContext`, `/api/wholesale` | Missing empty states for filtered memos & partners | Modal `grid-cols-2`/`3` cramped on 360px | `onConvertMemoToInvoice` prop unwired (DEAD); staged items lack delete |
| `/repairs` | Repairs & Custom Bookings | `RepairsManager` | 2 tabs (Repairs, Custom Bookings), intake repair, create booking, status transitions | `ShowroomContext`, `/api/repairs` | Missing empty search states | Tab bar & modal grids overflow 360px | Custom bookings cannot be marked `delivered` from UI |
| `/staff` | Staff Directory & Payroll | `StaffManager` | Add staff, issue advance, pay salary, search | `ShowroomContext.staff`, `staff/store.ts` | Missing empty state on Staff Directory; local-only | Tab bar lacks wrap on 360px | Net Payable preview doesn't cap advance; hardcoded `"September 2026"` |
| `/reports` | GST, P&L & Audit Reports | `ReportsOverview` | 4 tabs (GST GSTR-1, P&L, Stock Valuation, Karigar Audit), time range, JSON/CSV export | `ShowroomContext` | Missing empty states on 3 tables | Settled Invoices & Karigar tables overflow mobile | Hardcoded fallback metrics (`150.0g`, `₹32,500`); hardcoded GSTIN; timeRange ignored on expenses |
| `/settings` | Showroom, Print, Backup & Billing | `SettingsManager`, `SubscriptionBillingManager` | Profile, Print, Barcode preview, Branches, Cloud Backup, Subscription & Plan Upgrade | `ShowroomContext`, `/api/settings`, `/api/backup`, `/api/billing/*` | `loading` tracked but unused in Billing | Modal grids cramped on 360px | Manual UPI/Bank submit leaves `upgrading=true` forever; barcode preview hardcoded |

## 2. Super Admin Routes (`/admin/*`)

| Route | Purpose | Major Components | Key Actions | Data / API | States & Responsive | Key Findings |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/admin/login` | Platform Admin Sign-In | `AdminLoginPage` | Email/password login | `/api/admin/auth/login` | Clean | Clean separation |
| `/admin` | Platform Overview | `AdminLayout`, `AdminOverviewPage` | KPI overview, recent businesses & outbox events | `/api/admin/overview` | No error/loading state; flashes shell before auth redirect | Mobile sidebar stacks full height above content (`w-full md:w-72`) |
| `/admin/businesses` | Merchant Directory & Overrides | `AdminBusinessesPage` | Search, suspend/activate, feature/limit overrides | `/api/admin/businesses`, `/api/admin/businesses/[id]` | Empty row exists; no error banner | `SET_OVERRIDE` sends `NaN`/`null` if default `20` untouched |
| `/admin/plans` | Plan Tiers Viewer | `AdminPlansPage` | View commercial tiers | `/api/admin/plans` | No loading/error state | Hardcodes `"4 Active Tiers"`; read-only despite "Configure" copy |
| `/admin/promos` | Promo Codes Manager | `AdminPromosPage` | List & create promo codes | `/api/admin/promos` | No loading/empty/error state | Clearing `maxDiscount` sets `0` instead of `null`; modal lacks `X` close |
| `/admin/subscriptions` | Subscription & UTR Review | `AdminSubscriptionsPage` | Approve/Reject manual UPI/NEFT payments | `/api/admin/subscriptions`, `/review` | No loading/empty/error state; no button loading | Duplicate `handleReviewPayment` inside `.map()`; Reject sends `"Approved..."` notes |
| `/admin/audit-logs` | Platform Audit Trail | `AdminAuditLogsPage` | Inspect admin audit events | `/api/admin/audit-logs` | No loading/empty/error state | Missing empty/error UI |

## 3. Public & Legal Routes

| Route | Purpose | Key Findings |
| :--- | :--- | :--- |
| `/contact` | Support & Grievance Contact | Uses hardcoded `text-white` (masked by CSS override in light mode); mixes `Sandhya Jewellers` demo GSTIN into vendor info; non-clickable phone/email |
| `/privacy` | DPDP Privacy Policy | 10 ESLint `react/no-unescaped-entities` errors; hardcoded dark-first `text-white` |
| `/terms` | SaaS Terms of Service | 14 ESLint `react/no-unescaped-entities` errors; hardcoded dark-first `text-white` |
| `/refund-policy` | Refund & Cancellation Policy | Support hours (`10 AM–7 PM`) conflict with `/contact` (`10 AM–8 PM`) |
| `/cancellation-policy` | Alias to `/refund-policy` | Exact re-export without dedicated metadata |
