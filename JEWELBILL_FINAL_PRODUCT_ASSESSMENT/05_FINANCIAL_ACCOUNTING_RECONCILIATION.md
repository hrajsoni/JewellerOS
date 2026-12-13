# JewelBill: Financial & Accounting Reconciliation

## 1. Server-Side Invoice & GST Arithmetic
- `POST /api/invoices` independently recalculates line-item gold/silver/stone amounts, making charges, discounts, intra-state `CGST + SGST` vs inter-state `IGST`, round-off, and `grandTotal` server-side.
- Verified by `qa/database/financial-integrity.spec.ts` (`Server rejects tampered client-supplied invoice totals`), which asserts that client-manipulated totals are rejected.

## 2. Double-Entry Accounting (`JournalEntry`) Invariant
- `postBalancedJournalEntry` writes balanced debit/credit `JournalLine` entries and updates `Account.currentBalance` inside the same Prisma transaction.
- Verified in PostgreSQL by `qa/database/financial-integrity.spec.ts`: every `JournalEntry` for Merchant A satisfies `SUM(debitAmount) === SUM(creditAmount)`.
- Verified in unit/integration tests (`tests/milestone6_accounts.test.ts`): POS bills, purchases, supplier payments, wholesale memo conversions, Girvi disbursals/releases, and Karigar labour payments all reconcile across `1010` (Cash), `1020` (Bank), `1030` (UPI), `1050` (Receivables), `1060` (Girvi Book), `2020` (Karigar Payable), and `4010` (Expenses).

## 3. Daily Cash Closing (रोकड़ मिलान)
- Fixed `AccountsManager.tsx` so physical currency note counters initialize at `0` rather than a hardcoded `₹81,100` mock breakdown (`remediation-regression.spec.ts` confirms `"81,100"` is absent on initial render).
