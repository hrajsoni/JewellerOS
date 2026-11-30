-- SaaS Billing, Entitlement Engine, Media Assets, Outbox & Multi-Tenant Composite Indexes
-- Migration: 20261130211500_saas_billing_entitlements_and_multitenant_indexes

-- Alter existing tables
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "entitlementVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "productCode" VARCHAR(50);
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "subCategory" VARCHAR(50);
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "attributes" JSONB;
ALTER TABLE "stock_items" ADD COLUMN IF NOT EXISTS "variantId" TEXT;

-- Composite Barcode Uniqueness per Business (Zero-Trust Multi-Tenancy)
DROP INDEX IF EXISTS "barcode_tags_businessId_barcode_idx";
DROP INDEX IF EXISTS "stock_items_barcode_key";
DROP INDEX IF EXISTS "stock_items_businessId_barcode_idx";

-- CreateEnum
CREATE TYPE "MediaType" AS ENUM ('DESIGN_RENDER', 'PIECE_PHOTO', 'HALLMARK_MACRO', 'CERTIFICATE', 'GENERAL_DOCUMENT');

-- CreateEnum
CREATE TYPE "BarcodeTargetType" AS ENUM ('STOCK_ITEM', 'PRODUCT_VARIANT');

-- CreateEnum
CREATE TYPE "TagFormat" AS ENUM ('BUTTERFLY_50x25', 'DUMBBELL_38x25', 'RECTANGLE_35x20');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('QUEUED', 'SYNCING', 'SYNCED', 'CONFLICT', 'FAILED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'PAUSED', 'CANCELLED', 'EXPIRED', 'SUSPENDED', 'SUPERSEDED', 'PENDING_PAYMENT');

-- CreateEnum
CREATE TYPE "OutboxEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'QUARTERLY', 'YEARLY', 'LIFETIME');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FLAT');

-- CreateTable
CREATE TABLE "product_variants" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sku" VARCHAR(50) NOT NULL,
    "variantName" VARCHAR(150) NOT NULL,
    "referenceWeight" DECIMAL(10,3),
    "masterBarcode" VARCHAR(50),
    "attributes" JSONB,
    "isSerialized" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "productId" TEXT,
    "stockItemId" TEXT,
    "mediaType" "MediaType" NOT NULL DEFAULT 'DESIGN_RENDER',
    "storageKey" VARCHAR(500) NOT NULL,
    "fileName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "thumbnails" JSONB,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "caption" VARCHAR(255),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "barcode_tags" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "barcode" VARCHAR(50) NOT NULL,
    "targetType" "BarcodeTargetType" NOT NULL DEFAULT 'STOCK_ITEM',
    "stockItemId" TEXT,
    "variantId" TEXT,
    "symbology" VARCHAR(20) NOT NULL DEFAULT 'CODE_128',
    "tagFormat" "TagFormat" NOT NULL DEFAULT 'BUTTERFLY_50x25',
    "printCount" INTEGER NOT NULL DEFAULT 0,
    "lastPrinted" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "barcode_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offline_outbox_mutations" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "deviceId" VARCHAR(50) NOT NULL,
    "idempotencyKey" VARCHAR(100) NOT NULL,
    "mutationType" VARCHAR(50) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "syncedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "offline_outbox_mutations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_admins" (
    "id" TEXT NOT NULL,
    "email" VARCHAR(150) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "role" VARCHAR(50) NOT NULL DEFAULT 'SUPER_ADMIN',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(50) NOT NULL,
    "description" TEXT,
    "badge" VARCHAR(50),
    "monthlyPrice" DECIMAL(12,2) NOT NULL,
    "quarterlyPrice" DECIMAL(12,2),
    "yearlyPrice" DECIMAL(12,2),
    "currency" VARCHAR(5) NOT NULL DEFAULT 'INR',
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "trialDays" INTEGER NOT NULL DEFAULT 14,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_entitlements" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "featureKey" VARCHAR(100) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "limitValue" INTEGER,
    "unit" VARCHAR(30),

    CONSTRAINT "plan_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_subscriptions" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
    "billingInterval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
    "agreedPrice" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(5) NOT NULL DEFAULT 'INR',
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trialEndsAt" TIMESTAMPTZ,
    "currentPeriodStart" TIMESTAMPTZ,
    "currentPeriodEnd" TIMESTAMPTZ,
    "graceEndsAt" TIMESTAMPTZ,
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "cancelledAt" TIMESTAMPTZ,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "business_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_payments" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "invoiceNumber" VARCHAR(50),
    "amount" DECIMAL(12,2) NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "netPaid" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(5) NOT NULL DEFAULT 'INR',
    "paymentMethod" VARCHAR(50) NOT NULL,
    "gateway" VARCHAR(50),
    "gatewayOrderId" VARCHAR(100),
    "gatewayPaymentId" VARCHAR(100),
    "gatewaySignature" VARCHAR(255),
    "rejectionReason" TEXT,
    "approvedByAdminId" VARCHAR(100),
    "promoCodeId" TEXT,
    "status" VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
    "notes" TEXT,
    "verifiedByAdminId" TEXT,
    "paidAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_addons" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "addonType" VARCHAR(50) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "pricePerUnit" DECIMAL(12,2) NOT NULL,
    "totalPrice" DECIMAL(12,2) NOT NULL,
    "activatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_addons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "description" TEXT,
    "discountType" "DiscountType" NOT NULL DEFAULT 'PERCENTAGE',
    "discountValue" DECIMAL(10,2) NOT NULL,
    "maxDiscount" DECIMAL(10,2),
    "minOrderValue" DECIMAL(10,2),
    "maxUses" INTEGER,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "validFrom" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMPTZ,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_code_plans" (
    "id" TEXT NOT NULL,
    "promoCodeId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,

    CONSTRAINT "promo_code_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entitlement_overrides" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "featureKey" VARCHAR(100) NOT NULL,
    "enabled" BOOLEAN,
    "limitValue" INTEGER,
    "reason" VARCHAR(255) NOT NULL,
    "grantedById" TEXT,
    "expiresAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entitlement_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_counters" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "metricKey" VARCHAR(100) NOT NULL,
    "periodStart" TIMESTAMPTZ NOT NULL,
    "periodEnd" TIMESTAMPTZ NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "usage_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_events" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "eventType" VARCHAR(50) NOT NULL,
    "previousPlanId" VARCHAR(50),
    "newPlanId" VARCHAR(50),
    "actorType" VARCHAR(30) NOT NULL,
    "actorId" VARCHAR(100),
    "details" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_audit_logs" (
    "id" TEXT NOT NULL,
    "adminId" TEXT,
    "action" VARCHAR(100) NOT NULL,
    "targetType" VARCHAR(50) NOT NULL,
    "targetId" VARCHAR(100) NOT NULL,
    "details" JSONB,
    "ipAddress" VARCHAR(50),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_outbox_events" (
    "id" TEXT NOT NULL,
    "eventType" VARCHAR(100) NOT NULL,
    "businessId" VARCHAR(100),
    "aggregateType" VARCHAR(50) NOT NULL,
    "aggregateId" VARCHAR(100) NOT NULL,
    "idempotencyKey" VARCHAR(150) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxEventStatus" NOT NULL DEFAULT 'PENDING',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "maxRetries" INTEGER NOT NULL DEFAULT 5,
    "lastError" TEXT,
    "processedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "platform_outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_variants_sku_idx" ON "product_variants"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_productId_sku_key" ON "product_variants"("productId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "stock_items_businessId_barcode_key" ON "stock_items"("businessId", "barcode");

-- CreateIndex
CREATE INDEX "media_assets_businessId_mediaType_idx" ON "media_assets"("businessId", "mediaType");

-- CreateIndex
CREATE INDEX "media_assets_productId_sortOrder_idx" ON "media_assets"("productId", "sortOrder");

-- CreateIndex
CREATE INDEX "media_assets_stockItemId_idx" ON "media_assets"("stockItemId");

-- CreateIndex
CREATE UNIQUE INDEX "barcode_tags_businessId_barcode_key" ON "barcode_tags"("businessId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "offline_outbox_mutations_idempotencyKey_key" ON "offline_outbox_mutations"("idempotencyKey");

-- CreateIndex
CREATE INDEX "offline_outbox_mutations_businessId_status_idx" ON "offline_outbox_mutations"("businessId", "status");

-- CreateIndex
CREATE INDEX "offline_outbox_mutations_deviceId_createdAt_idx" ON "offline_outbox_mutations"("deviceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "platform_admins_email_key" ON "platform_admins"("email");

-- CreateIndex
CREATE UNIQUE INDEX "plans_name_key" ON "plans"("name");

-- CreateIndex
CREATE UNIQUE INDEX "plans_slug_key" ON "plans"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "plan_entitlements_planId_featureKey_key" ON "plan_entitlements"("planId", "featureKey");

-- CreateIndex
CREATE INDEX "business_subscriptions_businessId_status_idx" ON "business_subscriptions"("businessId", "status");

-- CreateIndex
CREATE INDEX "business_subscriptions_status_currentPeriodEnd_idx" ON "business_subscriptions"("status", "currentPeriodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_invoiceNumber_key" ON "subscription_payments"("invoiceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_gatewayOrderId_key" ON "subscription_payments"("gatewayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_gatewayPaymentId_key" ON "subscription_payments"("gatewayPaymentId");

-- CreateIndex
CREATE INDEX "subscription_payments_subscriptionId_idx" ON "subscription_payments"("subscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");

-- CreateIndex
CREATE INDEX "promo_codes_code_isActive_idx" ON "promo_codes"("code", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "promo_code_plans_promoCodeId_planId_key" ON "promo_code_plans"("promoCodeId", "planId");

-- CreateIndex
CREATE INDEX "entitlement_overrides_businessId_featureKey_idx" ON "entitlement_overrides"("businessId", "featureKey");

-- CreateIndex
CREATE INDEX "usage_counters_businessId_metricKey_idx" ON "usage_counters"("businessId", "metricKey");

-- CreateIndex
CREATE UNIQUE INDEX "usage_counters_businessId_metricKey_periodStart_key" ON "usage_counters"("businessId", "metricKey", "periodStart");

-- CreateIndex
CREATE INDEX "subscription_events_subscriptionId_createdAt_idx" ON "subscription_events"("subscriptionId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "platform_audit_logs_action_createdAt_idx" ON "platform_audit_logs"("action", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "platform_outbox_events_idempotencyKey_key" ON "platform_outbox_events"("idempotencyKey");

-- CreateIndex
CREATE INDEX "platform_outbox_events_status_createdAt_idx" ON "platform_outbox_events"("status", "createdAt");

-- CreateIndex
CREATE INDEX "platform_outbox_events_businessId_eventType_idx" ON "platform_outbox_events"("businessId", "eventType");

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "barcode_tags" ADD CONSTRAINT "barcode_tags_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "barcode_tags" ADD CONSTRAINT "barcode_tags_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_entitlements" ADD CONSTRAINT "plan_entitlements_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_subscriptions" ADD CONSTRAINT "business_subscriptions_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_subscriptions" ADD CONSTRAINT "business_subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "business_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "promo_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_addons" ADD CONSTRAINT "subscription_addons_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "business_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_plans" ADD CONSTRAINT "promo_code_plans_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "promo_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_code_plans" ADD CONSTRAINT "promo_code_plans_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlement_overrides" ADD CONSTRAINT "entitlement_overrides_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_counters" ADD CONSTRAINT "usage_counters_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "business_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;


CREATE UNIQUE INDEX IF NOT EXISTS "barcode_tags_businessId_barcode_key" ON "barcode_tags"("businessId", "barcode");
CREATE UNIQUE INDEX IF NOT EXISTS "stock_items_businessId_barcode_key" ON "stock_items"("businessId", "barcode");
