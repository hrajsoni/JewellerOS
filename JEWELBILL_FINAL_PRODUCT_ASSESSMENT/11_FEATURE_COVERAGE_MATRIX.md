# JewelBill: Master Feature Coverage Matrix

| Feature ID | Module | Capability | Automated Coverage | Status |
| :--- | :--- | :--- | :--- | :--- |
| `PUB-001` | Public Site | Marketing, legal, contact, pricing views | `01-public-onboarding.spec.ts` | PASS |
| `AUTH-001` | Auth | New merchant registration + 30-day trial | `01-public-onboarding.spec.ts` | PASS |
| `AUTH-002` | Auth | Signed cookie/Bearer session + fail-closed gates | `tenant-isolation.spec.ts`, `tests/milestone10` | PASS |
| `AUTH-003` | Auth & RBAC | 5 role personas + disabled employee block + API 403 | `rbac-personas.spec.ts`, `remediation-regression.spec.ts` | PASS |
| `POS-001` | POS | Billing, GST, split payments, sales returns | `pos-billing-inventory.spec.ts`, `financial-integrity.spec.ts` | PASS |
| `INV-001` | Inventory | Stock creation, barcode lock, anti-double-selling | `pos-billing-inventory.spec.ts`, `financial-integrity.spec.ts` | PASS |
| `CAT-001` | Catalogue | Product & variant showcase | `pos-billing-inventory.spec.ts` | PASS |
| `CUST-001` | Customers | Customer creation, Udhar/Advance ledger + reload persist | `remediation-regression.spec.ts`, `erp-modules.spec.ts` | PASS |
| `ACC-001` | Accounts | Double-entry `JournalEntry` + zeroed Cash Closing | `financial-integrity.spec.ts`, `remediation-regression.spec.ts` | PASS |
| `GIRVI-001` | Girvi | Pledge loan lifecycle & `MANAGE_GIRVI` API gate | `erp-modules.spec.ts`, `remediation-regression.spec.ts` | PASS |
| `KARIGAR-001` | Karigar | Artisan issue/return & `MANAGE_KARIGAR` API gate | `erp-modules.spec.ts`, `remediation-regression.spec.ts` | PASS |
| `PUR-001` | Purchases | Supplier inwarding & `VIEW_PURCHASE_COSTS` API gate | `erp-modules.spec.ts`, `remediation-regression.spec.ts` | PASS |
| `WHL-001` | Wholesale | Len-Den / Jangad dispatch & settlement | `erp-modules.spec.ts`, `tests/milestone7` | PASS |
| `REP-001` | Repairs | Repairs & custom orders | `erp-modules.spec.ts` | PASS |
| `STAFF-001` | Staff | Staff directory, advances, payroll + reload persist | `remediation-regression.spec.ts` | PASS |
| `SET-001` | Settings | Showroom settings, branches (full DB restore incomplete; metadata/digest verified) | `backup-restore.spec.ts`, `remediation-regression.spec.ts` | **PARTIAL** |
| `SUB-001` | Billing & Plans | Quotas, suspension precedence, webhook replay x5 | `subscriptions-entitlements.spec.ts`, `tests/security_hardening` | PASS |
| `ADMIN-001` | Super Admin | 6 platform pages, outbox cron, `SUPPORT` role 403 | `02-super-admin.spec.ts`, `remediation-regression.spec.ts` | PASS |
| `OFFLINE-001` | Offline Sync | IndexedDB queue & reconnect flush | `offline-sync.spec.ts` | PASS |
