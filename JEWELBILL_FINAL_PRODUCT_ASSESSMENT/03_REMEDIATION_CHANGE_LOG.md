# JewelBill: Remediation Change Log

Every file modified during Phase 3 remediation, its exact change, and verification coverage:

| File | Function / Scope | Change Summary | Regression Test |
| :--- | :--- | :--- | :--- |
| `src/lib/adminAuth.ts` | `requireAdminSession` | Added `allowedRoles?: string[]`, synced `session.role = admin.role` from DB, returned `403` on insufficient role | `remediation-regression.spec.ts` |
| `src/app/api/admin/subscriptions/[id]/review/route.ts` | `POST` | Restricted to `["SUPER_ADMIN", "BILLING_OPS"]` | `remediation-regression.spec.ts` |
| `src/app/api/admin/plans/route.ts` | `POST` | Restricted to `["SUPER_ADMIN", "BILLING_OPS"]` | `remediation-regression.spec.ts` |
| `src/app/api/admin/promos/route.ts` | `POST`, `PATCH` | Restricted to `["SUPER_ADMIN", "BILLING_OPS"]` | `remediation-regression.spec.ts` |
| `src/app/api/admin/businesses/[id]/route.ts` | `PATCH` | Restricted to `["SUPER_ADMIN", "BILLING_OPS"]` | `adminAuth` check |
| `src/app/api/tenants/route.ts` | `POST` | Restricted to `["SUPER_ADMIN"]` | `remediation-regression.spec.ts` |
| `src/app/api/billing/order/route.ts` | `POST` | Replaced `requireUserSession` with `requirePermission(req, "MANAGE_EMPLOYEES")` | `remediation-regression.spec.ts` |
| `src/app/api/billing/manual-submit/route.ts` | `POST` | Replaced `requireUserSession` with `requirePermission(req, "MANAGE_EMPLOYEES")` | `remediation_rbac_regression.test.ts` |
| `src/app/api/billing/upgrade/route.ts` | `POST` | Replaced `requireMerchantBusinessId` with `requirePermission(req, "MANAGE_EMPLOYEES")` | `remediation-regression.spec.ts` |
| `src/app/api/rates/route.ts` | `POST` | Enforced `requirePermission(req, "MANAGE_METAL_RATES")` | `remediation-regression.spec.ts` |
| `src/app/api/staff/route.ts` | `POST` | Enforced `requirePermission(req, "MANAGE_EMPLOYEES")` | `remediation-regression.spec.ts` |
| `src/app/api/purchases/route.ts` | `POST` | Enforced `requirePermission(req, "VIEW_PURCHASE_COSTS")` | `remediation-regression.spec.ts` |
| `src/app/api/suppliers/route.ts` | `POST` | Enforced `requirePermission(req, "VIEW_PURCHASE_COSTS")` | `remediation-regression.spec.ts` |
| `src/app/api/accounts/route.ts` | `POST` | Enforced `requirePermission(req, "VIEW_OWNER_REPORTS")` | `remediation-regression.spec.ts` |
| `src/app/api/girvi/route.ts` | `POST`, `PATCH` | Enforced `requirePermission(req, "MANAGE_GIRVI")` | `remediation-regression.spec.ts` |
| `src/app/api/karigar/route.ts` | `POST`, `PATCH` | Enforced `requirePermission(req, "MANAGE_KARIGAR")` | `remediation-regression.spec.ts` |
| `src/app/api/settings/route.ts` | `PATCH` | Enforced `requirePermission(req, "MANAGE_EMPLOYEES")` | `remediation-regression.spec.ts` |
| `src/app/api/branches/route.ts` | `POST` | Enforced `requirePermission(req, "MANAGE_EMPLOYEES")` | `remediation-regression.spec.ts` |
| `src/app/api/invoices/route.ts` | `POST` | Enforced `requirePermission(req, "FINALIZE_RETAIL_BILL")` | `pos-billing-inventory.spec.ts` |
| `src/app/api/webhooks/payment/route.ts` | `POST` | Removed `stripe-signature` fallback; required real `payload.id \|\| payload.paymentId` | `remediation_rbac_regression.test.ts` |
| `src/app/api/auth/otp/send/route.ts` | `POST` | Added 45-second per-`(target, purpose)` resend cooldown (`429`) | `tsc` + `next build` |
| `src/app/api/backup/route.ts` | `POST` | Replaced misleading S3 archive text with explicit `archiveMode` | `backup-restore.spec.ts` |
| `src/lib/neonApi.ts` | `saveMetalRates` | Added `POST /api/rates` client helper | `tsc` + `next build` |
| `src/app/customers/page.tsx` | `handleAddCustomer`, `handleSettleBalance` | Wired to `neonApi.addCustomer` / `settleCustomerBalance` before `refreshData()` | `remediation-regression.spec.ts` |
| `src/app/staff/page.tsx` | `handleAddStaff`, `handleIssueAdvance`, `handlePaySalary` | Wired to `neonApi.staffAction` before `refreshData()` | `remediation-regression.spec.ts` |
| `src/components/rates/MetalRatesModal.tsx` | `handleSaveRates` | Wired to `neonApi.saveMetalRates` + `refreshData()` | `tsc` + `next build` |
| `src/app/pos/page.tsx` | `BillingWorkspace` props | Wired `onReturnProcessed` to `neonApi.processSalesReturn` + `refreshData()` | `tsc` + `next build` |
| `src/components/accounts/AccountsManager.tsx` | `denominations` state | Zeroed initial currency note counts (`0` instead of `₹81,100`) | `remediation-regression.spec.ts` |
| `src/components/staff/StaffManager.tsx` | `salaryMonth` state | Dynamic current month/year instead of hardcoded `"September 2026"` | `remediation-regression.spec.ts` |
| `qa/utils/sessionHelper.ts` | `createMerchantSessionContext` | Added single 5xx retry for transient Neon cold-start pooler hiccups | `runFullQa.ts` (`33/33` pass) |
| `tests/remediation_rbac_regression.test.ts` | New test file | Unit/handler tests for RBAC & webhook hardening | `npm test` (`240/240`) |
| `qa/workflows/remediation-regression.spec.ts` | New Playwright spec | E2E tests for SALESPERSON 403, SUPPORT 403, UI-to-DB persistence, UI defaults | `runFullQa.ts` (`33/33`) |
