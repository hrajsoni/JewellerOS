# 06. Accessibility Audit

## Findings

1. **Modal & Drawer ARIA Semantics & Focus Management (P1)**
   - `src/components/glass/GlassDialog.tsx`: Missing `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, focus trap/restoration, and safe nested scroll-lock restoration.
   - `src/components/layout/AppShell.tsx` (mobile drawer) & `src/components/calculator/CounterQuickCartDrawer.tsx`: Lack `role="dialog"`, `aria-modal="true"`, and `Escape` key dismissal.
   - `src/app/admin/businesses/page.tsx`, `promos/page.tsx`, `subscriptions/page.tsx`, `SubscriptionBillingManager.tsx:418`: Custom modal overlays lack `role="dialog"`, `aria-modal="true"`, `Escape` key, and backdrop click-to-close.

2. **`prefers-reduced-motion` Support Missing (P1)**
   - `src/components/motion/MotionPrimitives.tsx` & `src/app/globals.css`: No `useReducedMotion()` or `<MotionConfig reducedMotion="user">` or `@media (prefers-reduced-motion: reduce)` CSS fallback. `AnimatedNumber` also jumps back to `prevRef` if updated mid-animation.

3. **Keyboard Navigation on Custom Controls (P1–P2)**
   - `src/components/glass/GlassSelect.tsx`: Supports `Escape` and click-outside, but lacks `ArrowUp`/`ArrowDown`/`Home`/`End` option navigation and `htmlFor`/`id` label association.
   - Clickable `<div>` elements without `role="button"`, `tabIndex={0}`, or `onKeyDown`:
     - `JewellerSwitcherModal.tsx:133-145`
     - `CatalogueManager.tsx:273`
     - `CounterQuickCartDrawer.tsx:387`
     - `CounterCalculator.tsx:1128`
     - `SubscriptionBillingManager.tsx:531`

4. **Missing `aria-label` on Icon-Only Buttons & Search Inputs (P2)**
   - Icon-only buttons (`X`, `Trash2`, `Printer`, `Eye` PIN toggles, `MessageCircle`) lack `aria-label` in `LoginModal.tsx`, `CounterQuickCartDrawer.tsx`, `InvoicesRegistry.tsx`, `InventoryManager.tsx`, `BillingWorkspace.tsx`, `FinancialOverview.tsx`, `CustomerLedger.tsx`, `GirviManager.tsx`, `PurchaseManager.tsx`, `ReportsOverview.tsx`.
   - Search inputs and bare `<input>` fields lack `<label>` or `aria-label` in `CustomerLedger`, `AccountsManager`, `GirviManager`, `KarigarManager`, `RepairsManager`, `StaffManager`, `WholesaleManager`.

5. **Focus-Visible & Contrast (P2)**
   - `GlassSidebar.tsx`, `TopRateBar.tsx`, and `AppShell.tsx` nav buttons lack visible `focus-visible:ring` styles.
   - `glass-tokens.css:86`: Dark mode `--text-tertiary` (`#868D9B`) on `--surface-secondary` (`#26282C`) is ~4.1:1 (bump to `#98A0AE` for >= 4.5:1 WCAG AA).
   - Public legal/contact pages (`/contact`, `/privacy`, `/terms`, `/refund-policy`) rely on `globals.css` `[data-theme="light"] .text-white` `!important` overrides instead of semantic `--text-primary` / `--surface-secondary` tokens.
