-- Phase 3 Backward-Compatible Schema Hardening
-- 1. Karigar enum & work-order custody fields
ALTER TYPE "KarigarTxnType" ADD VALUE IF NOT EXISTS 'RETURN_SCRAP';
ALTER TYPE "KarigarTxnType" ADD VALUE IF NOT EXISTS 'WASTAGE_ADJUSTMENT';

ALTER TABLE "karigar_transactions"
  ADD COLUMN IF NOT EXISTS "jobCardId" TEXT,
  ADD COLUMN IF NOT EXISTS "wastageGrams" DECIMAL(10,3),
  ADD COLUMN IF NOT EXISTS "wastageApprovedById" TEXT,
  ADD COLUMN IF NOT EXISTS "huid" VARCHAR(20);

ALTER TABLE "job_cards"
  ADD COLUMN IF NOT EXISTS "returnedFineWeightGrams" DECIMAL(10,3) NOT NULL DEFAULT 0;

-- 2. Girvi accrual policy & release authorization
ALTER TABLE "girvi_loans"
  ADD COLUMN IF NOT EXISTS "interestPolicy" VARCHAR(30) NOT NULL DEFAULT 'SIMPLE_MONTHLY',
  ADD COLUMN IF NOT EXISTS "releaseAuthorizedById" TEXT;

-- 3. Purchase input-tax eligibility, document link & supplier payment reversals
ALTER TABLE "purchase_invoices"
  ADD COLUMN IF NOT EXISTS "inputTaxEligible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "documentUrl" TEXT;

ALTER TABLE "supplier_payments"
  ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'POSTED',
  ADD COLUMN IF NOT EXISTS "reversedById" TEXT,
  ADD COLUMN IF NOT EXISTS "reversedAt" TIMESTAMPTZ;

-- 4. Repairs & Custom Bookings lifecycle tracking
ALTER TABLE "repair_jobs"
  ADD COLUMN IF NOT EXISTS "conditionNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "agreedServices" TEXT,
  ADD COLUMN IF NOT EXISTS "intakePhotosJson" JSONB;

ALTER TABLE "custom_booking_orders"
  ADD COLUMN IF NOT EXISTS "pricingPolicy" VARCHAR(30) NOT NULL DEFAULT 'LOCKED_RATE',
  ADD COLUMN IF NOT EXISTS "refundedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "cancelReason" TEXT,
  ADD COLUMN IF NOT EXISTS "finalInvoiceId" TEXT;
