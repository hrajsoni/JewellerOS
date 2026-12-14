# JewelBill: Second-Pass Inventory & Sales Return Verification

## 1. Inventory Integrity (`POST` & `PATCH /api/stock`)
- **Authorization:** Requires `MANAGE_INVENTORY` (`OWNER`, `ADMIN`, `MANAGER`, `INVENTORY_CLERK`). `SALESPERSON` is blocked (`403`).
- **SOLD Barcode Protection:** Duplicate `POST /api/stock` targeting a `SOLD` barcode is rejected with `409 Conflict` (never resets `SOLD` -> `IN_SHOWCASE`).
- **Bulk-Weight Lots vs. Serialized Items:** Serialized duplicate barcodes in `IN_SHOWCASE` are rejected (`409`); `bulk_weight` replenishment on an existing `IN_SHOWCASE` lot increments `grossWeight`, `netWeight`, `fineGoldEq`, and `pieceCount` with a `BULK_REPLENISHMENT` `StockMovement`.
- **State Machine & Validation:** `ALLOWED_STOCK_TRANSITIONS` blocks `SOLD -> IN_SHOWCASE` (`409`) and `edit_item` on `SOLD`, `IN_REPAIR`, `WITH_KARIGAR`, `ON_MEMO`, `RETURNED_TO_SUPPLIER` (`409`). Negative weights, negative deductions, `stoneWeight + otherDeductions > grossWeight`, and negative `pieceCount` are rejected (`400`).
- **Explicit Re-Intake:** `action: "reintake"` requires `MANAGE_EMPLOYEES` + audit reason (`>= 5` chars) and transitions `SOLD -> IN_VAULT` with `StockMovement` + `AuditLog`.

## 2. Sales Return & Refund Integrity (`PATCH /api/invoices`)
- **Authorization:** Requires `PROCESS_SALES_RETURN` (`OWNER`, `ADMIN`, `MANAGER`). `SALESPERSON` is blocked (`403`).
- **Validation & Idempotency:**
  - Rejects missing/invalid `originalInvoiceNumber` (`404`).
  - Rejects returned items not belonging to `invoice.items` (`400`).
  - Tracks prior returns via `AuditLog` (`SALES_RETURN_RECORDED`) and `JournalEntry` (`VCH-CN-${creditNoteNumber}`), rejecting duplicate `creditNoteNumber` or re-returning an already-returned item (`409`).
  - Rejects refunds exceeding remaining eligible `invoice.grandTotal - alreadyRefundedAmount` (`400`).
  - Restocks only `SOLD` items and posts an atomic balanced `JournalEntry` (`3010` Debit, `1010`/`1020`/`1030`/`2030` Credit).
