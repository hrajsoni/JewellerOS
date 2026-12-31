-- Migration: Additive SaaS Lifecycle, Multi-Business Membership, Plan Versioning, Webhooks, Refunds, Support & Announcements
ALTER TABLE "businesses"
  ADD COLUMN IF NOT EXISTS "businessType" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "gstRegistered" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "businessCategory" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "financialYearStart" INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS "onboardingChecklistJson" JSONB;

ALTER TABLE "business_subscriptions"
  ADD COLUMN IF NOT EXISTS "scheduledPlanId" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "scheduledInterval" "BillingInterval",
  ADD COLUMN IF NOT EXISTS "scheduledEffectiveAt" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "planVersionId" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "entitlementsSnapshot" JSONB;

CREATE TABLE IF NOT EXISTS "business_memberships" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "branchId" TEXT,
  "role" "RoleType" NOT NULL DEFAULT 'OWNER',
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "business_memberships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "business_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "business_memberships_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "business_memberships_userId_businessId_key" ON "business_memberships"("userId", "businessId");
CREATE INDEX IF NOT EXISTS "business_memberships_businessId_isActive_idx" ON "business_memberships"("businessId", "isActive");

CREATE TABLE IF NOT EXISTS "plan_versions" (
  "id" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "monthlyPrice" DECIMAL(12,2) NOT NULL,
  "quarterlyPrice" DECIMAL(12,2),
  "yearlyPrice" DECIMAL(12,2),
  "entitlementsJson" JSONB NOT NULL,
  "effectiveFrom" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "plan_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "plan_versions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "plan_versions_planId_version_key" ON "plan_versions"("planId", "version");

CREATE TABLE IF NOT EXISTS "payment_webhook_events" (
  "id" TEXT NOT NULL,
  "provider" VARCHAR(40) NOT NULL,
  "externalEventId" VARCHAR(150) NOT NULL,
  "eventType" VARCHAR(80) NOT NULL,
  "payload" JSONB NOT NULL,
  "processedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_webhook_events_externalEventId_key" ON "payment_webhook_events"("externalEventId");
CREATE INDEX IF NOT EXISTS "payment_webhook_events_provider_processedAt_idx" ON "payment_webhook_events"("provider", "processedAt");

CREATE TABLE IF NOT EXISTS "subscription_refunds" (
  "id" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "reason" TEXT NOT NULL,
  "gatewayRefundId" VARCHAR(100),
  "status" VARCHAR(30) NOT NULL DEFAULT 'PROCESSED',
  "issuedByAdminId" VARCHAR(100),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "subscription_refunds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscription_refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "subscription_payments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "subscription_refunds_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "business_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "subscription_refunds_paymentId_idx" ON "subscription_refunds"("paymentId");

CREATE TABLE IF NOT EXISTS "support_tickets" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "createdByUserId" TEXT,
  "subject" VARCHAR(200) NOT NULL,
  "category" VARCHAR(40) NOT NULL DEFAULT 'GENERAL',
  "priority" VARCHAR(20) NOT NULL DEFAULT 'NORMAL',
  "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
  "assignedAdminId" VARCHAR(100),
  "messagesJson" JSONB NOT NULL,
  "internalNotes" TEXT,
  "resolvedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_tickets_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "support_tickets_businessId_status_createdAt_idx" ON "support_tickets"("businessId", "status", "createdAt");

CREATE TABLE IF NOT EXISTS "platform_announcements" (
  "id" TEXT NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "message" TEXT NOT NULL,
  "severity" VARCHAR(20) NOT NULL DEFAULT 'INFO',
  "targetPlanSlug" VARCHAR(50),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "startsAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMPTZ,
  "createdById" VARCHAR(100),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_announcements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "platform_announcements_isActive_startsAt_idx" ON "platform_announcements"("isActive", "startsAt");
