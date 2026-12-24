-- Phase 6: Bank & UPI Reconciliation + Configurable Approval Workflows

DO $$ BEGIN
  CREATE TYPE "BankLineStatus" AS ENUM (
    'UNMATCHED',
    'SUGGESTED',
    'MATCHED',
    'PARTIAL',
    'AMBIGUOUS',
    'DISPUTED'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ApprovalActionType" AS ENUM (
    'LARGE_DISCOUNT',
    'INVOICE_REFUND',
    'STOCK_ADJUSTMENT',
    'EXCESS_WASTAGE',
    'CASH_VARIANCE',
    'RATE_OVERRIDE',
    'PAYROLL_CORRECTION'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ApprovalStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'EXECUTED',
    'EXPIRED'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "bank_statement_lines" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "branchId" TEXT,
  "accountCode" VARCHAR(20) NOT NULL DEFAULT '1020',
  "txnDate" TIMESTAMPTZ NOT NULL,
  "valueDate" TIMESTAMPTZ,
  "narration" TEXT NOT NULL,
  "referenceNumber" VARCHAR(100),
  "direction" VARCHAR(10) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "matchedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "fingerprint" VARCHAR(64) NOT NULL,
  "status" "BankLineStatus" NOT NULL DEFAULT 'UNMATCHED',
  "importBatchId" VARCHAR(100),
  "importedById" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_statement_lines_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "bank_statement_lines_businessId_fingerprint_key"
  ON "bank_statement_lines"("businessId", "fingerprint");
CREATE INDEX IF NOT EXISTS "bank_statement_lines_businessId_status_txnDate_idx"
  ON "bank_statement_lines"("businessId", "status", "txnDate");
CREATE INDEX IF NOT EXISTS "bank_statement_lines_businessId_referenceNumber_idx"
  ON "bank_statement_lines"("businessId", "referenceNumber");

CREATE TABLE IF NOT EXISTS "bank_reconciliation_matches" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "statementLineId" TEXT NOT NULL,
  "targetType" VARCHAR(40) NOT NULL,
  "targetId" VARCHAR(100) NOT NULL,
  "matchedAmount" DECIMAL(14,2) NOT NULL,
  "confidenceScore" INTEGER NOT NULL DEFAULT 100,
  "matchMethod" VARCHAR(40) NOT NULL,
  "notes" TEXT,
  "matchedById" TEXT,
  "glVoucherNumber" VARCHAR(50),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bank_reconciliation_matches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bank_reconciliation_matches_statementLineId_fkey" FOREIGN KEY ("statementLineId") REFERENCES "bank_statement_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "bank_reconciliation_matches_businessId_targetType_targetId_idx"
  ON "bank_reconciliation_matches"("businessId", "targetType", "targetId");
CREATE INDEX IF NOT EXISTS "bank_reconciliation_matches_statementLineId_idx"
  ON "bank_reconciliation_matches"("statementLineId");

CREATE TABLE IF NOT EXISTS "approval_policies" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "actionType" "ApprovalActionType" NOT NULL,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "thresholdValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "requireDualApproval" BOOLEAN NOT NULL DEFAULT false,
  "approverRoles" TEXT[] NOT NULL DEFAULT ARRAY['OWNER', 'ADMIN', 'MANAGER']::TEXT[],
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "approval_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "approval_policies_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "approval_policies_businessId_actionType_key"
  ON "approval_policies"("businessId", "actionType");

CREATE TABLE IF NOT EXISTS "approval_requests" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "branchId" TEXT,
  "actionType" "ApprovalActionType" NOT NULL,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "requestedById" TEXT NOT NULL,
  "requestedByName" VARCHAR(100),
  "requestedByRole" VARCHAR(30),
  "entityType" VARCHAR(50) NOT NULL,
  "entityId" VARCHAR(100),
  "summary" VARCHAR(250) NOT NULL,
  "reason" TEXT NOT NULL,
  "requestedValue" DECIMAL(14,2) NOT NULL,
  "payloadJson" JSONB NOT NULL,
  "idempotencyKey" VARCHAR(100),
  "reviewedById" TEXT,
  "reviewedByName" VARCHAR(100),
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMPTZ,
  "executedAt" TIMESTAMPTZ,
  "executionResultJson" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "approval_requests_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "approval_requests_businessId_idempotencyKey_key"
  ON "approval_requests"("businessId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "approval_requests_businessId_status_createdAt_idx"
  ON "approval_requests"("businessId", "status", "createdAt");
