# JewelBill: Inventory & POS Workflow Verification

## 1. End-to-End Showroom Billing Flow
Verified via `qa/workflows/pos-billing-inventory.spec.ts`:
1. Ornament added to inventory with metal, purity (`22K`), gross/net weight, making charges, and barcode.
2. Item selected / scanned into POS Counter (`src/app/pos/page.tsx`).
3. Customer selected, GST applied (`CGST + SGST` or `IGST`), split payments recorded (`Cash`, `UPI`, `Card`, `Udhar`).
4. `POST /api/invoices` (now gated by `requirePermission(req, "FINALIZE_RETAIL_BILL")`) validates stock ownership, transitions `StockItem.status` -> `SOLD`, records `Invoice` + `Payment`, and posts double-entry `JournalEntry` atomically.

## 2. Anti-Double-Selling Invariant
Verified via `qa/database/financial-integrity.spec.ts` (`Concurrent Counter Sale`):
- Two concurrent POS invoice requests targeting the same physical barcode cannot both succeed; PostgreSQL row locking ensures at most one sale succeeds and the second fails cleanly.

## 3. Sales Returns & Credit Notes
- `src/app/pos/page.tsx` now passes `onReturnProcessed` to `BillingWorkspace`, calling `neonApi.processSalesReturn(activeTenant.id, record)` + `refreshData()` so returned items restock to PostgreSQL instead of staying local-only.
