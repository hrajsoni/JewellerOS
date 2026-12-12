# Phase A: Backend Security, Tenant Isolation & Entitlement Re-Audit

**Branch:** `dev`  
**Audit Method:** Direct line-by-line source inspection of `prisma/schema.prisma`, all 49 API route files, and `src/lib/*`.

> These findings represent concrete code-level gaps in the exact areas flagged prior to browser certification. The QA Engine (`qa/security/` & `qa/database/`) explicitly tests each vector and verifies remediation in Phase J.

## Critical / Release-Blocking Findings Discovered

| ID | Severity | Area | File & Lines | Confirmed Defect |
| :--- | :--- | :--- | :--- | :--- |
| **QA-SEC-001** | **P0** | Cross-Tenant Offline Sync & Stock IDOR | `src/lib/offline/serverSync.ts:45,61,123-126,170` | `mutation.businessId` overrides authenticated session `businessId`; `stockItem.findUnique` lacks `businessId` filter, allowing Merchant A to mark Merchant B's stock `SOLD`. |
| **QA-SEC-002** | **P0** | Unauthenticated Media Metadata & Download URL IDOR | `src/app/api/media/confirm/route.ts:123-168` | `GET /api/media/confirm` allows unauthenticated requests to pass `?businessId=` / `?tenantId=` and returns 15-min presigned S3 download URLs. |
| **QA-SEC-003** | **P0** | Cross-Tenant Customer / Account / Girvi / Karigar / Supplier / Stock IDORs | `api/invoices/route.ts:89`, `api/accounts/route.ts:182`, `api/customers/route.ts:114`, `api/girvi/route.ts:156`, `api/karigar/route.ts:72,127,211`, `api/purchases/route.ts:154`, `api/suppliers/route.ts:45`, `api/wholesale/route.ts:318,492,645`, `api/billing/upgrade/route.ts:50` | DB queries/updates filter by `id` alone without `businessId` in `where`, allowing a signed-in tenant who passes another tenant's record ID in request body to mutate/debit that record. |
| **QA-SEC-004** | **P0** | Client-Supplied Invoice Financials Accepted Unverified | `src/app/api/invoices/route.ts:48-64,198-236` | Server persists client-supplied `subtotal`, `grandTotal`, `taxableAmount`, GST, `discountTotal`, `oldGoldDeduction`, `netPayable`, `totalPaid`, `balanceDue` with no server-side arithmetic recomputation/verification. |
| **QA-SEC-005** | **P1** | Auth Error Status & Deleted-User Check | `src/lib/authSessionHelper.ts:160-172` + merchant routes | Deleted DB user (`dbUser === null`) and transient DB errors fall through; route `catch` blocks return HTTP `500` instead of `401`/`403`; server-side `requirePermission` is omitted on almost all merchant write routes. |
| **QA-SEC-006** | **P1** | Backup API Only Logs Hash/Counts Without Persistable Snapshot | `src/app/api/backup/route.ts:27-116` | `POST /api/backup` hashes & counts `snapshot` JSON but neither persists a restorable backup artifact to DB/S3 nor implements a restore verification flow. |
| **QA-SEC-007** | **P1** | Incomplete Entitlement & Quota Enforcement Across Write Paths | `src/lib/entitlements/service.ts:191-203` + write routes | `checkUsageLimit` does not block `CANCELLED` status; `purchases`, `karigar` (`receive_ornament`), `wholesale` (`local_purchase` / `settle_lenden`), `branches` (`module.multi_branch`), and `sync/outbox` bypass feature/quota checks; `accounts`/`customers`/`products`/`rates`/`repairs`/`settings`/`suppliers` allow writes when `SUSPENDED`/`EXPIRED`. |
| **QA-SEC-008** | **P1** | Hardcoded CI Neon DB URL & Secrets | `.github/workflows/ci.yml:15-21` | Plaintext `DATABASE_URL` and secrets in workflow YAML instead of GitHub Secrets / ephemeral service container. |

---

## Phase J Remediation Status (Verified via Automated QA Suites)

| ID | Remediation Applied | Verification Status |
| :--- | :--- | :--- |
| **QA-SEC-001** | `serverSync.ts` strips/rejects cross-tenant mutation overrides, scopes stock/customer lookups by authenticated `targetBusinessId`, and enforces `module.pos` + `limit.monthly_invoices`. | Verified (`tests/offline_sync.test.ts` + `qa/security/tenant-isolation.spec.ts`) |
| **QA-SEC-002** | `api/media/confirm` (`GET` & `POST`) enforces `requireMerchantBusinessId` + tenant-scoped asset lookups. | Verified (`qa/security/tenant-isolation.spec.ts`) |
| **QA-SEC-003** | Invoices, accounts, customers, girvi, karigar, purchases, suppliers, wholesale, stock, branches, staff, products, rates, repairs, settings, and billing upgrade filter mutations by `resolvedBusinessId` (`updateMany` / `findFirst` tenant checks) and disallow body `businessId` overrides. | Verified (`qa/security/tenant-isolation.spec.ts`) |
| **QA-SEC-004** | `POST /api/invoices` independently validates line/tax/total arithmetic server-side and rejects tampered grand totals with `400`; `BillingWorkspace` + `neonApi` transmit accurate `igstAmount` and sanitized walk-in `URP` GSTIN. | Verified (`qa/database/financial-integrity.spec.ts` + `qa/workflows/pos-billing-inventory.spec.ts`) |
| **QA-SEC-005** | `authSessionHelper.ts` rejects deleted/inactive DB users (with 1 transient pool-error retry in production), routes return proper `401`/`403` via `authErrorResponse`. Granular per-operation `requirePermission()` across all legacy routes remains an ongoing hardening item beyond `OWNER`/tenant checks. | Verified (`qa/workflows/rbac-personas.spec.ts` + `qa/security/tenant-isolation.spec.ts`) |
| **QA-SEC-006** | `POST /api/backup` removes unvalidated outbound SSRF webhook fetches and records verifiable SHA-256 digests + `AuditLog`. Full isolated PostgreSQL restore drill remains an open pre-release operational gate. | Partially verified (`qa/database/backup-restore.spec.ts`) |
| **QA-SEC-007** | `checkUsageLimit` blocks `CANCELLED` status; `checkFeatureAccess` & `checkUsageLimit` gate stock, invoice, purchase, karigar, wholesale, and branch writes. | Verified (`qa/security/subscriptions-entitlements.spec.ts`) |
| **QA-SEC-008** | `.github/workflows/ci.yml` migrated to ephemeral `postgres:16-alpine` service container and `${{ secrets.* }}`. | Verified (`ci.yml` inspection) |
