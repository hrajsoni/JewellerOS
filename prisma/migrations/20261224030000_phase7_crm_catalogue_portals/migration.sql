-- Phase 7: Customer CRM, Shareable Digital Catalogue, Repair Tracking & Karigar Portal

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "birthDate" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "anniversaryDate" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "consentUpdatedAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "isMerged" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mergedIntoId" VARCHAR(100);

ALTER TABLE "repair_jobs"
  ADD COLUMN IF NOT EXISTS "trackingTokenHash" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "publicNotes" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "repair_jobs_trackingTokenHash_key"
  ON "repair_jobs"("trackingTokenHash");

CREATE TABLE IF NOT EXISTS "customer_follow_ups" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "title" VARCHAR(150) NOT NULL,
  "notes" TEXT,
  "dueDate" TIMESTAMPTZ NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "assignedToId" TEXT,
  "completedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_follow_ups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_follow_ups_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "customer_follow_ups_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "customer_follow_ups_businessId_status_dueDate_idx"
  ON "customer_follow_ups"("businessId", "status", "dueDate");
CREATE INDEX IF NOT EXISTS "customer_follow_ups_customerId_idx"
  ON "customer_follow_ups"("customerId");

CREATE TABLE IF NOT EXISTS "loyalty_point_transactions" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "deltaPoints" INTEGER NOT NULL,
  "txnType" VARCHAR(20) NOT NULL,
  "sourceType" VARCHAR(40),
  "sourceId" VARCHAR(100),
  "notes" TEXT,
  "actorId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_point_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_point_transactions_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "loyalty_point_transactions_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "loyalty_point_transactions_businessId_customerId_createdAt_idx"
  ON "loyalty_point_transactions"("businessId", "customerId", "createdAt");

CREATE TABLE IF NOT EXISTS "shareable_catalogues" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "title" VARCHAR(150) NOT NULL,
  "description" TEXT,
  "tokenHash" VARCHAR(64) NOT NULL,
  "tokenPreview" VARCHAR(16) NOT NULL,
  "showPrices" BOOLEAN NOT NULL DEFAULT true,
  "showAvailability" BOOLEAN NOT NULL DEFAULT true,
  "itemIdsJson" JSONB NOT NULL,
  "expiresAt" TIMESTAMPTZ,
  "isRevoked" BOOLEAN NOT NULL DEFAULT false,
  "viewCount" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shareable_catalogues_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shareable_catalogues_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "shareable_catalogues_tokenHash_key"
  ON "shareable_catalogues"("tokenHash");
CREATE INDEX IF NOT EXISTS "shareable_catalogues_businessId_isRevoked_idx"
  ON "shareable_catalogues"("businessId", "isRevoked");

CREATE TABLE IF NOT EXISTS "catalogue_enquiries" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "catalogueId" TEXT NOT NULL,
  "stockItemId" TEXT,
  "customerName" VARCHAR(100) NOT NULL,
  "customerPhone" VARCHAR(20) NOT NULL,
  "message" TEXT,
  "status" VARCHAR(20) NOT NULL DEFAULT 'NEW',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "catalogue_enquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "catalogue_enquiries_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "catalogue_enquiries_catalogueId_fkey" FOREIGN KEY ("catalogueId") REFERENCES "shareable_catalogues"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "catalogue_enquiries_businessId_status_createdAt_idx"
  ON "catalogue_enquiries"("businessId", "status", "createdAt");

CREATE TABLE IF NOT EXISTS "karigar_portal_tokens" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "karigarId" TEXT NOT NULL,
  "tokenHash" VARCHAR(64) NOT NULL,
  "label" VARCHAR(100) NOT NULL,
  "expiresAt" TIMESTAMPTZ,
  "isRevoked" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "karigar_portal_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "karigar_portal_tokens_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "karigar_portal_tokens_tokenHash_key"
  ON "karigar_portal_tokens"("tokenHash");
CREATE INDEX IF NOT EXISTS "karigar_portal_tokens_businessId_karigarId_idx"
  ON "karigar_portal_tokens"("businessId", "karigarId");

CREATE TABLE IF NOT EXISTS "karigar_job_progress_updates" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "karigarId" TEXT NOT NULL,
  "jobCardId" TEXT NOT NULL,
  "stage" VARCHAR(50) NOT NULL,
  "note" TEXT,
  "updatedByActor" VARCHAR(100) NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "karigar_job_progress_updates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "karigar_job_progress_updates_businessId_jobCardId_createdAt_idx"
  ON "karigar_job_progress_updates"("businessId", "jobCardId", "createdAt");
