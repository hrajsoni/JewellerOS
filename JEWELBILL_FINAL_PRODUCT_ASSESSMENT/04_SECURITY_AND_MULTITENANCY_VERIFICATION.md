# JewelBill: Security & Multi-Tenancy Verification

## 1. Merchant Tenant Isolation
- **Mechanism:** `requireMerchantSession()` and `requirePermission()` in `src/lib/authSessionHelper.ts` extract the merchant identity exclusively from HMAC-SHA256 signed `HttpOnly` cookies (`SESSION_SECRET`, fail-closed in production).
- **Tampering Protection:** Any request supplying a conflicting `businessId` or `tenantId` in query parameters or request body is rejected with HTTP `403`.
- **Database Status Check:** Every authenticated session with `session.id` re-queries PostgreSQL (`prisma.user.findUnique`) to confirm `isActive === true`, matching `businessId`, and authoritative `role`.

## 2. Merchant Role-Based Access Control (RBAC)
Verified via `tests/remediation_rbac_regression.test.ts` and `qa/workflows/remediation-regression.spec.ts`:
- `SALESPERSON` (`sales.a@jewelbill.qa`) is permitted `FINALIZE_RETAIL_BILL` on POS, and is **blocked with HTTP `403`** on `POST /api/staff`, `/api/rates`, `/api/purchases`, `/api/suppliers`, `/api/accounts`, `/api/girvi`, `/api/karigar`, `/api/branches`, `/api/billing/order`, `/api/billing/upgrade`, and `PATCH /api/settings`.
- `qa/workflows/rbac-personas.spec.ts` additionally verified UI sidebar locks and cost/margin masking across `OWNER`, `ACCOUNTANT`, `SALESPERSON`, `INVENTORY_CLERK`, and `KARIGAR_MANAGER`.

## 3. Platform Admin Security
- `requireAdminSession(request, allowedRoles)` in `src/lib/adminAuth.ts` verifies `ADMIN_SESSION_SECRET` HMAC signature, confirms `platformAdmin.isActive` in PostgreSQL, syncs `session.role = admin.role` from DB, and enforces `allowedRoles`.
- `SUPPORT` admin (`qa-support@jewelbill.qa`) is **blocked with HTTP `403`** on `/api/admin/plans`, `/api/admin/promos`, `/api/tenants`, `/api/admin/businesses/[id]` (`PATCH`), and `/api/admin/subscriptions/[id]/review`.

## 4. OTP & Webhook Security
- `POST /api/auth/otp/send` enforces a 45-second resend cooldown per `(target, purpose)` (`429`), preventing OTP flooding.
- `POST /api/webhooks/payment` accepts only `x-razorpay-signature` / `x-webhook-signature` (removed `stripe-signature`) and requires a real `paymentId` from the webhook payload.
