# JewelBill: Baseline vs. Final Remediated Delta

**Baseline Commit:** `072dc30` (`dev` branch, clean working tree)  
**Final State:** `dev` branch + verified security, RBAC, UI-to-DB persistence, and regression test remediations

| Dimension | Baseline (`072dc30`) | Final Remediated State | Evidence |
| :--- | :--- | :--- | :--- |
| TypeScript (`tsc --noEmit`) | 0 errors | **0 errors** | Executed after final edit |
| ESLint (`src/ qa/`) | 0 errors | **0 errors** | Executed after final edit |
| Next.js Production Build (`--webpack`) | Passed | **Passed (`79/79` routes)** | Executed after final edit |
| Unit & Integration Suite (`npm test`) | 236/236 passed (61 suites) | **240/240 passed (62 suites)** | Added `tests/remediation_rbac_regression.test.ts` |
| Playwright QA Engine (`chromium-desktop`) | 30 specs | **33/33 passed (0 failed)** | Added `qa/workflows/remediation-regression.spec.ts` |
| Merchant Write RBAC (`requirePermission`) | 1/49 routes (`backup`) | **12 routes enforced** (`invoices`, `rates`, `staff`, `purchases`, `suppliers`, `accounts`, `girvi`, `karigar`, `settings`, `branches`, `billing/*`, `backup`) | `qa/workflows/remediation-regression.spec.ts` |
| Admin Role Enforcement (`requireAdminSession`) | Active check only (no role sync/gate) | **DB role synced + `allowedRoles` enforced** on plans, promos, businesses, payment review, tenant creation | `qa/workflows/remediation-regression.spec.ts` |
| UI-to-DB Persistence | `customers`, `staff`, `MetalRatesModal`, `pos` sales return disconnected | **All 4 wired to `neonApi` / PostgreSQL** with reload verification on `/customers` and `/staff` | `qa/workflows/remediation-regression.spec.ts` |
| UI Hardcoded Artifacts | `₹81,100` cash notes, `"September 2026"` payroll | **Zeroed notes (`0`) & dynamic current month/year** | `AccountsManager.tsx`, `StaffManager.tsx` |
| Webhook & OTP Hardening | `stripe-signature` fallback + synthetic `pay_*`; no OTP resend cooldown | **Razorpay/generic headers only + real `paymentId` required; 45s OTP cooldown** | `tests/remediation_rbac_regression.test.ts` |
| Backup Honesty | Claimed `"archived to aws_s3 vault"` | **Returns explicit `archiveMode`** (`METADATA_LOGGED_DOWNLOAD_LOCAL` / `WEBHOOK_METADATA_DISPATCHED`) | `src/app/api/backup/route.ts` |
