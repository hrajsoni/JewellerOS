# JewelBill: Jewellery ERP Module Assessment (16 Modules)

| Module | Route / Surface | DB Persistence | RBAC Protected | Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| **1. POS & Billing** | `/pos` | PostgreSQL (`POST /api/invoices`) | `FINALIZE_RETAIL_BILL` | Verified (`pos-billing-inventory.spec.ts`) |
| **2. Inventory** | `/inventory` | PostgreSQL (`/api/stock`) | Tenant-scoped + plan quota | Verified (`pos-billing-inventory.spec.ts`) |
| **3. Catalogue** | `/catalogue` | PostgreSQL (`/api/products`) | Tenant-scoped | Verified (`explorer.spec.ts`, `unit tests`) |
| **4. Invoicing** | `/invoices` | PostgreSQL (`/api/invoices`) | Tenant-scoped + `FINALIZE_RETAIL_BILL` | Verified (`pos-billing-inventory.spec.ts`) |
| **5. Customers** | `/customers` | PostgreSQL (`neonApi.addCustomer`, `settleCustomerBalance`) | Tenant-scoped | **Fixed & Verified** (`remediation-regression.spec.ts`) |
| **6. Accounts & Cash Closing** | `/accounts` | PostgreSQL (`POST /api/accounts`) | `VIEW_OWNER_REPORTS` | **Fixed & Verified** (`financial-integrity.spec.ts`, `remediation-regression.spec.ts`) |
| **7. Girvi (Pledge Loans)** | `/girvi` | PostgreSQL (`/api/girvi`) | `MANAGE_GIRVI` + `module.girvi` | Verified (`erp-modules.spec.ts`, `remediation-regression.spec.ts`) |
| **8. Karigar (Workshop)** | `/karigar` | PostgreSQL (`/api/karigar`) | `MANAGE_KARIGAR` + `module.karigar` | Verified (`erp-modules.spec.ts`, `remediation-regression.spec.ts`) |
| **9. Purchases** | `/purchases` | PostgreSQL (`/api/purchases`) | `VIEW_PURCHASE_COSTS` | Verified (`erp-modules.spec.ts`, `remediation-regression.spec.ts`) |
| **10. Suppliers** | `/purchases` | PostgreSQL (`/api/suppliers`) | `VIEW_PURCHASE_COSTS` | Verified (`remediation-regression.spec.ts`) |
| **11. Wholesale / Len-Den** | `/wholesale` | PostgreSQL (`/api/wholesale`) | Tenant-scoped | Verified (`erp-modules.spec.ts`) |
| **12. Repairs & Custom Orders** | `/repairs` | PostgreSQL (`/api/repairs`) | Tenant-scoped | Verified (`erp-modules.spec.ts`) |
| **13. Staff & Payroll** | `/staff` | PostgreSQL (`neonApi.staffAction`) | `MANAGE_EMPLOYEES` | **Fixed & Verified** (`remediation-regression.spec.ts`) |
| **14. Reports & GSTR-1** | `/reports` | PostgreSQL (`/api/invoices`, `/api/karigar`) | `VIEW_OWNER_REPORTS` in UI | Verified (`erp-modules.spec.ts`, no fake fallbacks) |
| **15. Settings & Vault** | `/settings` | PostgreSQL (`/api/settings`, `/api/backup`, `/api/branches`) | `MANAGE_EMPLOYEES` | Verified (`backup-restore.spec.ts`, `remediation-regression.spec.ts`) |
| **16. Metal Rates & Calculator** | `/calculator`, `MetalRatesModal` | PostgreSQL (`POST /api/rates`) | `MANAGE_METAL_RATES` | **Fixed** (`MetalRatesModal` -> `neonApi.saveMetalRates`) |
