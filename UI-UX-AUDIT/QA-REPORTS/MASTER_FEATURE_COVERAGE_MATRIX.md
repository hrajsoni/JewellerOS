# Master Feature Coverage Matrix

**Generated:** 2026-12-12T20:18:04.170Z  
**Execution Data Present:** Yes (`qa/reports/raw/results.json`)  
**Genuine Feature Breakdown:** 22 PASS · 0 FAIL · 0 NOT_RUN/BLOCKED (Total 22)

| Feature ID | Module | Route | Permission | Plan Entitlement | Positive Suite | Negative Suite | Latest Status | Executed Checks |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| `PUB-001` | Public & Marketing | `/contact` | `NONE` | `public` | `qa/journeys/01-public-onboarding.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 6 |
| `AUTH-001` | Authentication & Access | `/` | `NONE` | `public` | `qa/journeys/01-public-onboarding.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 6 |
| `AUTH-002` | Authentication & Access | `/` | `NONE` | `public` | `qa/journeys/01-public-onboarding.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 6 |
| `AUTH-003` | Authentication & Access | `/` | `ROLE_SCOPED` | `core` | `qa/workflows/rbac-personas.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 10 |
| `RATE-001` | Pricing & Metal Rates | `/calculator` | `MANAGE_METAL_RATES` | `module.metal_rates` | `qa/workflows/pos-billing-inventory.spec.ts` | `qa/workflows/rbac-personas.spec.ts` | **PASS** | 8 |
| `CAT-001` | Product Catalogue | `/catalogue` | `VIEW_PURCHASE_COSTS` | `module.inventory` | `qa/workflows/pos-billing-inventory.spec.ts` | `—` | **PASS** | 1 |
| `INV-001` | Inventory & Vault | `/inventory` | `VIEW_PURCHASE_COSTS` | `limit.stock_items` | `qa/workflows/pos-billing-inventory.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 4 |
| `POS-001` | POS & Billing | `/pos` | `FINALIZE_RETAIL_BILL` | `limit.monthly_invoices` | `qa/workflows/pos-billing-inventory.spec.ts` | `qa/database/financial-integrity.spec.ts` | **PASS** | 4 |
| `INVCE-001` | Invoices & Returns | `/invoices` | `FINALIZE_RETAIL_BILL` | `module.pos` | `qa/workflows/pos-billing-inventory.spec.ts` | `—` | **PASS** | 1 |
| `CUST-001` | Customers & Ledger | `/customers` | `NONE` | `module.customers` | `qa/workflows/erp-modules.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 4 |
| `GIRVI-001` | Girvi Gold Loans | `/girvi` | `MANAGE_GIRVI` | `module.girvi` | `qa/workflows/erp-modules.spec.ts` | `qa/security/subscriptions-entitlements.spec.ts` | **PASS** | 4 |
| `KARIGAR-001` | Karigar & Job Work | `/karigar` | `MANAGE_KARIGAR` | `module.karigar` | `qa/workflows/erp-modules.spec.ts` | `qa/security/subscriptions-entitlements.spec.ts` | **PASS** | 4 |
| `ACC-001` | Accounting & Cash Book | `/accounts` | `VIEW_OWNER_REPORTS` | `module.accounts` | `qa/workflows/erp-modules.spec.ts` | `qa/database/financial-integrity.spec.ts` | **PASS** | 4 |
| `SUPP-001` | Suppliers & Purchases | `/purchases` | `VIEW_PURCHASE_COSTS` | `module.purchases` | `qa/workflows/erp-modules.spec.ts` | `—` | **PASS** | 1 |
| `WHL-001` | Wholesale & Consignment | `/wholesale` | `VIEW_PURCHASE_COSTS` | `module.consignment` | `qa/workflows/erp-modules.spec.ts` | `qa/security/subscriptions-entitlements.spec.ts` | **PASS** | 4 |
| `REP-001` | Repairs & Custom Orders | `/repairs` | `NONE` | `core` | `qa/workflows/erp-modules.spec.ts` | `—` | **PASS** | 1 |
| `STAFF-001` | Staff & Payroll | `/staff` | `MANAGE_EMPLOYEES` | `limit.staff_seats` | `qa/workflows/erp-modules.spec.ts` | `qa/security/subscriptions-entitlements.spec.ts` | **PASS** | 4 |
| `RPT-001` | Reports & Compliance | `/reports` | `VIEW_OWNER_REPORTS` | `module.advanced_reports` | `qa/workflows/erp-modules.spec.ts` | `—` | **PASS** | 1 |
| `SET-001` | Settings & Branches | `/settings` | `DELETE_RECORDS` | `limit.branches` | `qa/workflows/erp-modules.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 4 |
| `SUB-001` | SaaS Billing & Entitlements | `/billing` | `OWNER` | `billing` | `qa/security/subscriptions-entitlements.spec.ts` | `qa/security/subscriptions-entitlements.spec.ts` | **PASS** | 3 |
| `OFFLINE-001` | Offline Engine | `/pos` | `FINALIZE_RETAIL_BILL` | `core` | `qa/workflows/offline-sync.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 4 |
| `ADMIN-001` | Super Admin Portal | `/admin` | `PLATFORM_ADMIN` | `platform` | `qa/journeys/02-super-admin.spec.ts` | `qa/security/tenant-isolation.spec.ts` | **PASS** | 5 |