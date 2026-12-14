# JewelBill: Second-Pass Security Verification

## 1. Granular Merchant RBAC
- **`MANAGE_INVENTORY`:** Granted to `OWNER`, `ADMIN`, `MANAGER`, `INVENTORY_CLERK`. Blocked (`403`) for `SALESPERSON`, `ACCOUNTANT`, `KARIGAR_MANAGER`.
- **`PROCESS_SALES_RETURN`:** Granted to `OWNER`, `ADMIN`, `MANAGER`. Blocked (`403`) for `SALESPERSON`, `ACCOUNTANT`, `INVENTORY_CLERK`, `KARIGAR_MANAGER`.
- **`MANAGE_CUSTOMERS`:** Granted to `OWNER`, `ADMIN`, `MANAGER`, `ACCOUNTANT`. Blocked (`403`) for `SALESPERSON`, `INVENTORY_CLERK`, `KARIGAR_MANAGER`. (`credit_adjustment` additionally requires `MANAGE_EMPLOYEES`.)
- Verified in both `tests/second_pass_remediation.test.ts` and `qa/workflows/second-pass-regression.spec.ts`.

## 2. Platform Admin RBAC
- Audited every `requireAdminSession()` call across `src/app/api/`:
  - `POST /api/tenants` and `PATCH /api/tenants`: `["SUPER_ADMIN"]`
  - `POST /api/admin/subscriptions`, `POST /api/admin/subscriptions/[id]/review`, `POST /api/admin/plans`, `POST/PATCH /api/admin/promos`, `PATCH /api/admin/businesses/[id]`: `["SUPER_ADMIN", "BILLING_OPS"]`
  - Read-only `GET` routes (`/api/admin/overview`, `/api/admin/audit-logs`, `/api/admin/businesses`, `/api/admin/plans`, `/api/admin/promos`, `/api/admin/subscriptions`, `/api/tenants`, `/api/admin/auth/me`) remain accessible to `SUPPORT`.
- Verified `qa-support@jewelbill.qa` receives `403` on `PATCH /api/tenants` and `POST /api/admin/subscriptions` (`second-pass-regression.spec.ts`).

## 3. QA Environment & Secret Hygiene
- `qa/config/env.ts` strictly requires `QA_DATABASE_URL` (refuses fallback to `DATABASE_URL`), verifies live `current_database()` via `verifyQaDatabaseIdentity()`, and contains zero hardcoded Razorpay keys, static PINs, or admin passwords.
