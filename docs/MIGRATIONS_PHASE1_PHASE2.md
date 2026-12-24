# Phase 1 & Phase 2 Migration Instructions

## Migration Added
- [migration.sql](file:///e:/Downloadss/jewellery-os/prisma/migrations/20261223223000_phase1_phase2_invoice_idempotency_branch_ledger/migration.sql)

## Summary of Backward-Compatible Changes
1. **`offline_outbox_mutations`**: Replaces global `idempotencyKey` uniqueness with tenant-scoped `@@unique([businessId, idempotencyKey])`, and adds nullable `branchId` and `requestHash`.
2. **`invoices`**: Adds nullable `idempotencyKey`, `requestHash`, `rateSnapshot`, and `pricingPolicy` plus `@@unique([businessId, idempotencyKey])`.
3. **`journal_entries`**: Adds nullable `branchId`, `branchScopeKey` (defaults existing rows safely to `'HEAD_OFFICE'`), `transactionType`, and index `(businessId, branchScopeKey, date DESC)`.
4. **`shop_expenses`**: Adds nullable `branchId`, `branchScopeKey` (defaults to `'HEAD_OFFICE'`), `status` (`'POSTED'`), `reversedById`, and `reversedAt`.

## Applying Safely
- **Dedicated Test / CI Database (`TEST_DATABASE_URL`):**
  ```bash
  npx prisma migrate deploy
  ```
- **Production / Staging (after backup verification):**
  1. Take a Neon branch snapshot or `pg_dump` before applying.
  2. Run `npx prisma migrate deploy` with the target `DATABASE_URL`.
  3. Existing rows remain valid without downtime; legacy `journal_entries` automatically receive `branchScopeKey = 'HEAD_OFFICE'`.
