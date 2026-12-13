# JewelBill: Consolidated Master Defect Register

Consolidates all findings from `JEWELLERY-OS-QA-AUDIT/`, `UI-UX-AUDIT/`, `UI-UX-AUDIT/QA-REPORTS/`, `docs/`, and the Phase 1/2 source-level audit on commit `072dc30`.

| Consolidated ID | Original ID(s) | Module / Area | Severity | Baseline Status (`072dc30`) | Final Status | Evidence / Resolution |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **JB-SEC-001** | `DEF-001`, `SEC-01` | Merchant API RBAC | **P0** | **OPEN** (UI-only RBAC on 11 write routes) | **FIXED** | `requirePermission(...)` enforced on `invoices`, `rates`, `staff`, `purchases`, `suppliers`, `accounts`, `girvi`, `karigar`, `settings`, `branches`, `billing/*` |
| **JB-SEC-002** | `ADMIN-RBAC-01` | Super Admin Role Enforcement | **P0** | **OPEN** (`SUPPORT` could mutate plans/promos/reviews) | **FIXED** | `requireAdminSession(req, allowedRoles)` syncs DB `role` and gates mutations to `SUPER_ADMIN` / `BILLING_OPS` |
| **JB-SEC-003** | `BILL-AUTH-01` | Billing Order / Manual Submit Auth | **P0** | **OPEN** (sync `requireUserSession` skipped DB active check) | **FIXED** | Switched `/api/billing/order`, `/api/billing/manual-submit`, `/api/billing/upgrade` to `requirePermission(req, "MANAGE_EMPLOYEES")` |
| **JB-SEC-004** | `TENANT-ISO-01` | Multi-Tenant Isolation | **P0** | **FIXED** | **VERIFIED FIXED** | `qa/security/tenant-isolation.spec.ts` passed across Merchant A/B/C |
| **JB-SEC-005** | `OTP-RATE-01` | OTP Flooding / Resend | **P2** | **OPEN** (no cooldown) | **FIXED** | Added 45s per-`(target, purpose)` cooldown returning HTTP `429` in `src/app/api/auth/otp/send/route.ts` |
| **JB-FIN-001** | `FIN-ARITH-01` | Server-Side Invoice Arithmetic & GST | **P0** | **FIXED** | **VERIFIED FIXED** | `qa/database/financial-integrity.spec.ts` confirms tampered totals rejected |
| **JB-FIN-002** | `DEF-003` | Double-Entry Journal Balance | **P0** | **FIXED** | **VERIFIED FIXED** | `SUM(debit) === SUM(credit)` verified in PostgreSQL + unit suite |
| **JB-FIN-003** | `WEBHOOK-01` | Payment Webhook Header & ID Hygiene | **P1** | **OPEN** (`stripe-signature` + synthetic `pay_*`) | **FIXED** | Removed `stripe-signature` and required real `payload.id \|\| payload.paymentId` |
| **JB-INV-001** | `DEF-004` | Concurrent Stock Double-Selling | **P0** | **FIXED** | **VERIFIED FIXED** | Concurrent POS bills for same barcode serialized cleanly in PostgreSQL |
| **JB-UI-001** | `UI-PERSIST-01` | `/customers` UI-to-DB Disconnect | **P1** | **OPEN** (localStorage only, wiped on refresh) | **FIXED** | Wired `customers/page.tsx` to `neonApi.addCustomer` & `settleCustomerBalance`; verified via `page.reload()` |
| **JB-UI-002** | `UI-PERSIST-02` | `/staff` UI-to-DB Disconnect | **P1** | **OPEN** (localStorage only, wiped on refresh) | **FIXED** | Wired `staff/page.tsx` to `neonApi.staffAction`; verified via `page.reload()` |
| **JB-UI-003** | `UI-PERSIST-03` | `MetalRatesModal` UI-to-DB Disconnect | **P1** | **OPEN** (localStorage only) | **FIXED** | Wired `MetalRatesModal.tsx` to `neonApi.saveMetalRates` + `refreshData()` |
| **JB-UI-004** | `UI-PERSIST-04` | POS `SalesReturnModal` Unwired | **P1** | **OPEN** (`onReturnProcessed` missing in `pos/page.tsx`) | **FIXED** | Passed `onReturnProcessed` calling `neonApi.processSalesReturn` + `refreshData()` |
| **JB-UI-005** | `UI-DEF-01` | Hardcoded `₹81,100` Cash Denomination | **P2** | **OPEN** | **FIXED** | Zeroed initial note counts to `0` in `AccountsManager.tsx` |
| **JB-UI-006** | `UI-DEF-02` | Hardcoded `"September 2026"` Payroll | **P3** | **OPEN** | **FIXED** | Dynamic `toLocaleDateString` current month/year in `StaffManager.tsx` |
| **JB-OFF-001** | `OFFLINE-001` | Offline Dexie Queue & Sync | **P1** | **FIXED** | **VERIFIED FIXED** | `qa/workflows/offline-sync.spec.ts` passed (`33/33` suite) |
| **JB-REC-001** | `DEF-023` | Backup Cloud Object Upload & DB Restore | **P1** | **OPEN** (claimed S3 archive; restore local-only) | **MITIGATED / ACCEPTED LIMITATION** | API now reports honest `archiveMode`; binary S3 upload + PostgreSQL PITR restore remain open release gates |
| **JB-PAY-001** | `PAY-LIVE-01` | Live Razorpay Production Capture | **P1** | **OPEN** (test/HMAC mode only) | **OPEN (RELEASE GATE)** | Must execute ₹1 live Razorpay checkout + webhook replay in production before paid launch |
