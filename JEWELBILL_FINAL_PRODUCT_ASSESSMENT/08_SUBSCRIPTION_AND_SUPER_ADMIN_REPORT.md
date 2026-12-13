# JewelBill: Subscription & Super Admin Report

## 1. SaaS Trial & Entitlement Engine
- New registrations (`POST /api/auth/register`) provision a `Business`, `OWNER` user, default accounts/metal rates, and a **30-day `TRIALING` subscription**.
- `checkFeatureAccess()` and `checkUsageLimit()` enforce `SUSPENDED` / `EXPIRED` account precedence over manual `EntitlementOverride` records (`qa/security/subscriptions-entitlements.spec.ts`).
- Starter plan correctly blocks gated modules (`module.girvi`, `module.karigar`) in both UI and API (`subscriptions-entitlements.spec.ts`).

## 2. Payment Verification & Idempotency
- **Razorpay Order & Webhook:** Verified via `tests/security_hardening.test.ts` and `qa/security/subscriptions-entitlements.spec.ts` (`5x` signed Razorpay webhook replay creates exactly `1` active subscription payment).
- **Webhook Hardening:** Removed leftover `stripe-signature` header fallback and synthetic `pay_*` ID generation in `src/app/api/webhooks/payment/route.ts`.
- **Manual UPI / Bank Transfer:** `POST /api/billing/manual-submit` creates a `PENDING_VERIFICATION` payment requiring `SUPER_ADMIN` or `BILLING_OPS` approval (`POST /api/admin/subscriptions/[id]/review`).
- **Open Gate:** Live Razorpay production mode (`rzp_live_...`) ₹1 end-to-end payment capture has **not** yet been run in production.

## 3. Super Admin Role Separation
- `requireAdminSession(request, allowedRoles)` in `src/lib/adminAuth.ts` now syncs `session.role = admin.role` from PostgreSQL and enforces role restrictions:
  - `SUPER_ADMIN`: full platform control including `POST /api/tenants`.
  - `BILLING_OPS`: plans, promos, manual payment review, business suspension/trial extension.
  - `SUPPORT`: read-only views; **blocked (`403`)** from plans, promos, payment reviews, and tenant creation (`remediation-regression.spec.ts`).
