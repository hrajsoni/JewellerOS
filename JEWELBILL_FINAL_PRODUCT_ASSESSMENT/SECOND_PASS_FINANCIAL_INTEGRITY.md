# JewelBill: Second-Pass Financial Integrity Verification

## 1. Authoritative Server-Side Invoice & Payment Reconciliation (`POST /api/invoices`)
- Independently validates every line item (`metalValue` vs `netWeight * (effectiveRatePerGram ?? metalRate)`, `itemSubtotal` vs `metalValue + makingCharges + stoneValue - discount`, rejecting negative values).
- Independently validates `taxableAmount`, `grandTotal`, `totalPaid` (against sum of `payments`), and `balanceDue` (against `netPayable - totalPaid`).
- Tested end-to-end via `qa/workflows/pos-billing-inventory.spec.ts` (legitimate Counter POS bill -> `201`) and `qa/database/financial-integrity.spec.ts` (tampered totals rejected).

## 2. Atomic Journal Posting & Rollback (`POST /api/invoices`)
- Removed the `try/catch` wrapper around `postBalancedJournalEntry()` inside `prisma.$transaction`.
- Verified in `tests/second_pass_remediation.test.ts`: when `postBalancedJournalEntry` fails (`x-test-force-journal-fail: 1` in non-production), the HTTP response is `500`, **0** `Invoice` rows are created, and `StockItem.status` remains `IN_SHOWCASE`.
- Verified reconciliation in `tests/second_pass_remediation.test.ts` and `qa/database/financial-integrity.spec.ts`: every `FINALIZED` invoice has its corresponding `JournalEntry` (`VCH-${invoiceNumber}`) with `SUM(debitAmount) === SUM(creditAmount)`.

## 3. Customer Balance Ledger Integrity (`PATCH /api/customers`)
- `collect_udhar` and `credit_adjustment` reject amounts exceeding `outstandingDue` (`400`), preventing silent negative `outstandingDue`.
- Advances must use `record_advance` (crediting `2030` Customer Advances Liability).
- Duplicate `idempotencyKey` submissions return `409 Conflict`.
- Every mutation posts a balanced `JournalEntry` + `AuditLog` (`CUSTOMER_LEDGER_ENTRY`) atomically.
