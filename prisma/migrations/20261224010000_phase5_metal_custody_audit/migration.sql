-- Phase 5: Unified Precious-Metal Custody Ledger & Physical Stock Audit Workflow

DO $$ BEGIN
  CREATE TYPE "MetalCustodyLocation" AS ENUM (
    'VAULT',
    'SHOWCASE',
    'KARIGAR',
    'GIRVI_CUSTODY',
    'REPAIR_BENCH',
    'WHOLESALE_MEMO',
    'MELTING_SCRAP',
    'EXTERNAL_SOLD',
    'SUPPLIER_RETURNED'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "MetalOwnershipType" AS ENUM (
    'BUSINESS_OWNED',
    'CUSTOMER_OWNED'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "MetalMovementKind" AS ENUM (
    'INWARD',
    'TRANSFER',
    'KARIGAR_ISSUE',
    'KARIGAR_RETURN',
    'SCRAP_CONVERSION',
    'SALE',
    'SALES_RETURN',
    'OLD_GOLD_INTAKE',
    'GIRVI_PLEDGE_IN',
    'GIRVI_PLEDGE_RELEASE',
    'REPAIR_IN',
    'REPAIR_DELIVER',
    'WHOLESALE_MEMO_OUT',
    'WHOLESALE_MEMO_RETURN',
    'WHOLESALE_MEMO_SALE',
    'AUDIT_ADJUSTMENT',
    'ASSAY_ADJUSTMENT',
    'REVERSAL'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "StockAuditStatus" AS ENUM (
    'IN_PROGRESS',
    'PENDING_REVIEW',
    'APPROVED',
    'CANCELLED'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "AuditScanResult" AS ENUM (
    'PENDING',
    'FOUND',
    'MISSING',
    'UNEXPECTED',
    'DUPLICATE_SCAN',
    'BULK_VARIANCE',
    'SOLD_DURING_AUDIT',
    'TRANSFERRED_DURING_AUDIT'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "metal_custody_movements" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "branchId" TEXT,
  "custodyLocation" "MetalCustodyLocation" NOT NULL,
  "ownershipType" "MetalOwnershipType" NOT NULL DEFAULT 'BUSINESS_OWNED',
  "metal" "MetalType" NOT NULL,
  "purityKey" VARCHAR(20) NOT NULL,
  "finenessRatio" DECIMAL(8,6) NOT NULL,
  "grossWeightDelta" DECIMAL(12,3) NOT NULL,
  "netWeightDelta" DECIMAL(12,3) NOT NULL,
  "fineWeightDelta" DECIMAL(12,3) NOT NULL,
  "movementKind" "MetalMovementKind" NOT NULL,
  "pairGroupId" VARCHAR(100),
  "stockItemId" TEXT,
  "sourceType" VARCHAR(50) NOT NULL,
  "sourceId" VARCHAR(100) NOT NULL,
  "reversesMovementId" TEXT,
  "actorId" TEXT,
  "notes" TEXT,
  "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "metal_custody_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "metal_custody_movements_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "metal_custody_movements_businessId_metal_custodyLocation_idx"
  ON "metal_custody_movements"("businessId", "metal", "custodyLocation");
CREATE INDEX IF NOT EXISTS "metal_custody_movements_businessId_ownershipType_custodyLocation_idx"
  ON "metal_custody_movements"("businessId", "ownershipType", "custodyLocation");
CREATE INDEX IF NOT EXISTS "metal_custody_movements_businessId_sourceType_sourceId_idx"
  ON "metal_custody_movements"("businessId", "sourceType", "sourceId");
CREATE INDEX IF NOT EXISTS "metal_custody_movements_pairGroupId_idx"
  ON "metal_custody_movements"("pairGroupId");

CREATE TABLE IF NOT EXISTS "stock_audit_sessions" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "branchId" TEXT,
  "auditNumber" VARCHAR(50) NOT NULL,
  "trayLocation" VARCHAR(120) NOT NULL,
  "category" VARCHAR(50),
  "status" "StockAuditStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "expectedCount" INTEGER NOT NULL DEFAULT 0,
  "scannedCount" INTEGER NOT NULL DEFAULT 0,
  "missingCount" INTEGER NOT NULL DEFAULT 0,
  "unexpectedCount" INTEGER NOT NULL DEFAULT 0,
  "expectedTotalNetGrams" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "measuredTotalNetGrams" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "netVarianceGrams" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "expectedSnapshotJson" JSONB NOT NULL,
  "startedById" TEXT,
  "startedByName" VARCHAR(100),
  "submittedById" TEXT,
  "approvedById" TEXT,
  "approvalNotes" TEXT,
  "missingAction" VARCHAR(50),
  "reconciliationGlVoucher" VARCHAR(50),
  "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submittedAt" TIMESTAMPTZ,
  "approvedAt" TIMESTAMPTZ,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_audit_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_audit_sessions_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "stock_audit_sessions_businessId_auditNumber_key"
  ON "stock_audit_sessions"("businessId", "auditNumber");
CREATE INDEX IF NOT EXISTS "stock_audit_sessions_businessId_status_startedAt_idx"
  ON "stock_audit_sessions"("businessId", "status", "startedAt");

CREATE TABLE IF NOT EXISTS "stock_audit_scan_items" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "stockItemId" TEXT,
  "barcode" VARCHAR(100) NOT NULL,
  "sku" VARCHAR(100),
  "title" VARCHAR(150) NOT NULL,
  "category" VARCHAR(50),
  "metal" "MetalType",
  "purityKey" VARCHAR(20),
  "trayLocation" VARCHAR(120),
  "isBulkLot" BOOLEAN NOT NULL DEFAULT false,
  "expectedStatus" VARCHAR(40),
  "expectedNetWeight" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "expectedPieces" INTEGER NOT NULL DEFAULT 1,
  "measuredNetWeight" DECIMAL(12,3),
  "measuredPieces" INTEGER,
  "weightVariance" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "scanCount" INTEGER NOT NULL DEFAULT 0,
  "scanResult" "AuditScanResult" NOT NULL DEFAULT 'PENDING',
  "adjustmentApproved" BOOLEAN NOT NULL DEFAULT false,
  "resolutionNote" TEXT,
  "lastScannedAt" TIMESTAMPTZ,
  CONSTRAINT "stock_audit_scan_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_audit_scan_items_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "stock_audit_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "stock_audit_scan_items_sessionId_scanResult_idx"
  ON "stock_audit_scan_items"("sessionId", "scanResult");
CREATE INDEX IF NOT EXISTS "stock_audit_scan_items_sessionId_barcode_idx"
  ON "stock_audit_scan_items"("sessionId", "barcode");
