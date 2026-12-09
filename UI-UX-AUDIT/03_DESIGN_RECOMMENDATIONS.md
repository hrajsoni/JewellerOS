# 03. Design & UX Improvement Recommendations

Preserving JewelBill's crisp architectural light (`#F5F6F7` / `#FFFFFF`) and neutral charcoal dark (`#121315` / `#1B1C1E`) with Sarafa gold & mint-emerald accents:

1. **Unify `/billing` vs `/pos` Routing (Priority: P1)**
   - Dedicate `/billing` to SaaS Subscription & Plan Management (matching `AppShell`'s Trial/Upgrade CTAs) or route `AppShell` Upgrade buttons to `/settings?tab=billing` while `/billing` stays clean. Dedicating `/billing` to `SubscriptionBillingManager` eliminates the jarring jump to POS Calculator when clicking "Upgrade Plan".
2. **Prevent KPI & Dropdown Truncation (Priority: P2)**
   - Give `InventoryManager` Metal & Purity controls comfortable widths (`sm:grid-cols-3` -> `grid-cols-1 md:grid-cols-12` with `5 / 3 / 4` split) so `"22K (916) · 91.6%"` never truncates to `"22..."`.
   - In `FinancialOverview` KPI cards, keep delta pills `whitespace-nowrap shrink-0` and allow card titles to wrap cleanly or use concise labels (`"Today's Sales"`, `"Stock Valuation"`, `"Gold in Safe"`, `"Cash & Bank"`) so nothing clips at 1280px.
3. **Eliminate Double `+` Symbols on Action Buttons (Priority: P4)**
   - Several `GlassButton` headers pass `icon={<Plus />}` *and* start children with `"+ Add..."` (`AccountsManager`, `GirviManager`, `KarigarManager`, `WholesaleManager`, `RepairsManager`, `StaffManager`), rendering `+ + New ...`. Remove the redundant `+ ` prefix in button text.
4. **Standardize Empty & Error States (Priority: P2)**
   - Create/use a consistent compact empty-state block across all tables (`CustomerLedger`, `CatalogueManager`, `AccountsManager`, `KarigarManager`, `PurchaseManager`, `WholesaleManager`, `RepairsManager`, `StaffManager`, `ReportsOverview`, `/admin/*`) when search/filters return 0 rows, with a one-click `"Clear Filters"` button.
5. **Mobile-First Bottom Safe Zone (Priority: P2)**
   - Increase `<main>` bottom padding on `< lg` (`pb-28`) and raise `CounterCalculator`'s floating Quick Cart bar above the mobile nav (`bottom-16 lg:bottom-6`) so the two fixed bars never overlap on 390px/768px screens.
6. **Showroom Counter Workflow Speedups (Priority: P2)**
   - Surface Customer PAN input inline in `BillingWorkspace` whenever Rule 114B (`>= ₹2,00,000`) triggers, and preserve Old Gold + GST + Split Payments seamlessly from `CounterQuickCartDrawer` into `BillingWorkspace`.
