-- Phase 1 & Phase 2 Backward-Compatible Migration
-- Adds invoice idempotency/requestHash/rateSnapshot, business-scoped outbox uniqueness,
-- and branch/transactionType attribution on journal_entries and shop_expenses.

-- 1. Offline outbox tenant-scoped idempotency + payload hash + branch
DROP INDEX IF EXISTS "offline_outbox_mutations_idempotencyKey_key";
ALTER TABLE "offline_outbox_mutations"
  ADD COLUMN IF NOT EXISTS "branchId" TEXT,
  ADD COLUMN IF NOT EXISTS "requestHash" VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS "offline_outbox_mutations_businessId_idempotencyKey_key"
  ON "offline_outbox_mutations"("businessId", "idempotencyKey");

-- 2. Invoice idempotency + requestHash + pricing rateSnapshot & policy
ALTER TABLE "invoices"
  ADD COLUMN IF NOT EXISTS "idempotencyKey" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "requestHash" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "rateSnapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "pricingPolicy" VARCHAR(40);
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_businessId_idempotencyKey_key"
  ON "invoices"("businessId", "idempotencyKey");

-- 3. Journal entries branch & structured transactionType attribution
ALTER TABLE "journal_entries"
  ADD COLUMN IF NOT EXISTS "branchId" TEXT,
  ADD COLUMN IF NOT EXISTS "branchScopeKey" VARCHAR(60) NOT NULL DEFAULT 'HEAD_OFFICE',
  ADD COLUMN IF NOT EXISTS "transactionType" VARCHAR(40);
CREATE INDEX IF NOT EXISTS "journal_entries_businessId_branchScopeKey_date_idx"
  ON "journal_entries"("businessId", "branchScopeKey", "date" DESC);

-- 4. Shop expenses branch attribution & immutable reversal metadata
ALTER TABLE "shop_expenses"
  ADD COLUMN IF NOT EXISTS "branchId" TEXT,
  ADD COLUMN IF NOT EXISTS "branchScopeKey" VARCHAR(60) NOT NULL DEFAULT 'HEAD_OFFICE',
  ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'POSTED',
  ADD COLUMN IF NOT EXISTS "reversedById" TEXT,
  ADD COLUMN IF NOT EXISTS "reversedAt" TIMESTAMPTZ;
