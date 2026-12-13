# JewelBill: UI/UX, Responsive & Accessibility Report

## 1. UI/UX & Persistence Remediation
- Wired `/customers` (`Add Customer`, `Settle Balance`), `/staff` (`Add Staff`, `Issue Advance`, `Pay Salary`), `MetalRatesModal`, and POS `SalesReturnModal` to PostgreSQL via `neonApi`, eliminating silent `localStorage`-only writes that vanished on hard reload.
- Removed hardcoded `₹81,100` physical note defaults in `AccountsManager.tsx` and hardcoded `"September 2026"` payroll month in `StaffManager.tsx`.

## 2. Responsive Layout (`360px` – `1920px`)
- Verified via `qa/visual/responsive-visual.spec.ts`: core routes maintain **zero horizontal overflow** across `360px`–`1920px` viewports under `chromium-desktop`.
- **Untested Scope:** Dedicated `mobile-chrome` and `tablet` Playwright device projects were not run separately in this pass.

## 3. Accessibility (WCAG 2.1 AA)
- Verified via `qa/accessibility/a11y.spec.ts`:
  - Public and login surfaces pass `axe-core` without critical violations.
  - Authenticated ERP routes support Escape-key dialog close and `prefers-reduced-motion`.
