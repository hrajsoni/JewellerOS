# JewelBill: Second-Pass Critical Findings (Against Commit `ca310a9`)

**Branch:** `remediation/second-pass-ca310a9` (branched from `ca310a9`)  
**Assessment Date:** 2026-12-14

| ID | Area | Finding in `ca310a9` | Severity | Final Status |
| :--- | :--- | :--- | :--- | :--- |
| **SP-INV-001** | `POST/PATCH /api/stock` | Missing inventory permission gate; `POST` upsert could resurrect `SOLD` barcode to `IN_SHOWCASE`; `PATCH` allowed editing weights/costs/HUID/status on locked/sold items without state transition guards or negative-value checks | **P0** | **FIXED & VERIFIED** |
| **SP-RET-001** | `PATCH /api/invoices` | No `PROCESS_SALES_RETURN` permission; `originalInvoiceNumber` not validated against invoice items; client `totalRefundAmount` trusted without cap/prior-return tracking; no idempotency on `creditNoteNumber`; no atomic balanced journal | **P0** | **FIXED & VERIFIED** |
| **SP-CUST-001** | `PATCH /api/customers` | No `MANAGE_CUSTOMERS` permission gate; `collect_udhar` allowed negative `outstandingDue`; no `idempotencyKey`; unbalanced `adjustAccountBalance` instead of `postBalancedJournalEntry` + `AuditLog` | **P0** | **FIXED & VERIFIED** |
| **SP-FIN-001** | `POST /api/invoices` | Line item `metalValue` / `itemSubtotal`, `taxableAmount`, `totalPaid`, and `balanceDue` were not independently derived/reconciled server-side | **P0** | **FIXED & VERIFIED** |
| **SP-ACC-001** | `POST /api/invoices` | `try { await postBalancedJournalEntry(...) } catch` silently suppressed journal failures, risking committed invoices/sold stock without financial entries | **P0** | **FIXED & VERIFIED** |
| **SP-ADM-001** | `PATCH /api/tenants`, `POST /api/admin/subscriptions` | `requireAdminSession(request)` omitted `allowedRoles`, allowing `SUPPORT` admin to mutate tenant profiles and subscriptions | **P0** | **FIXED & VERIFIED** |
| **SP-CI-001** | CI & Unit Tests | DB-backed tests failed on empty ephemeral CI Postgres (`19 failed, 15 cancelled`) due to missing `Plan`/`PromoCode` fixtures; `.github/workflows/ci.yml` named browser testing without running Playwright | **P1** | **FIXED IN REPO** (awaiting GitHub Actions run) |
| **SP-QA-001** | `qa/config/env.ts` | Allowed silent fallback to `DATABASE_URL`; lacked DB identity check; contained hardcoded Razorpay test keys, static PIN, and admin password | **P1** | **FIXED & VERIFIED** |
| **SP-REC-001** | `backup-restore.spec.ts` & Docs | `SET-001` marked `PASS` for backup & restore when only SHA-256 metadata logging & local JSON export exist | **P1** | **CORRECTED TO PARTIAL / INCOMPLETE** |
