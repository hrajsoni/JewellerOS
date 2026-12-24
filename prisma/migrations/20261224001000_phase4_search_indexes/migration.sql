-- Phase 4B: Inventory Search & Database Query Optimization Indexes
-- Safe, additive, idempotent index creation matching prisma/schema.prisma.
-- Note: "stock_items_businessId_barcode_key" UNIQUE INDEX already exists on ("businessId", "barcode")
--       from migration 20261130211500 and powers O(log N) exact barcode point lookups.

-- ==========================================
-- 1. PRODUCT CATALOG COMPOSITE INDEXES
-- ==========================================

-- Accelerates catalog filtering by tenant + metal + defaultPurity
CREATE INDEX IF NOT EXISTS "products_businessId_metal_defaultPurity_idx"
  ON "products"("businessId", "metal", "defaultPurity");

-- Accelerates category + metal product joins during faceted search & category facet aggregation
CREATE INDEX IF NOT EXISTS "products_businessId_category_metal_idx"
  ON "products"("businessId", "category", "metal");

-- ==========================================
-- 2. STOCK ITEM SEARCH & FACET AGGREGATION INDEXES
-- ==========================================

-- Accelerates branch-scoped inventory listings, status filtering, and DB groupBy(status, branchId)
CREATE INDEX IF NOT EXISTS "stock_items_businessId_status_branchId_idx"
  ON "stock_items"("businessId", "status", "branchId");

-- Accelerates metal + purityKey faceted filtering and DB groupBy(metal, purityKey)
CREATE INDEX IF NOT EXISTS "stock_items_businessId_metal_purityKey_idx"
  ON "stock_items"("businessId", "metal", "purityKey");

-- Accelerates DB groupBy(productId) category facet aggregation & product-level availability lookups
CREATE INDEX IF NOT EXISTS "stock_items_businessId_productId_status_idx"
  ON "stock_items"("businessId", "productId", "status");

-- Accelerates default paginated inventory listing with stable tie-breaker (dateAcquired DESC, id DESC)
CREATE INDEX IF NOT EXISTS "stock_items_businessId_dateAcquired_id_idx"
  ON "stock_items"("businessId", "dateAcquired" DESC, "id" DESC);

-- Accelerates tenant-scoped SKU lookups
CREATE INDEX IF NOT EXISTS "stock_items_businessId_sku_idx"
  ON "stock_items"("businessId", "sku");

-- Accelerates tenant-scoped tray/vault location filtering and audit reconciliation
CREATE INDEX IF NOT EXISTS "stock_items_businessId_trayLocation_idx"
  ON "stock_items"("businessId", "trayLocation");

-- Accelerates tenant-scoped netWeight range queries (minWeight / maxWeight) and weight sorting
CREATE INDEX IF NOT EXISTS "stock_items_businessId_netWeight_idx"
  ON "stock_items"("businessId", "netWeight");

-- ==========================================
-- 3. INVOICE REGISTER & LEDGER INDEXES
-- ==========================================

-- Accelerates branch-scoped invoice history pagination and daily cash closing aggregations
CREATE INDEX IF NOT EXISTS "invoices_businessId_branchId_invoiceDate_idx"
  ON "invoices"("businessId", "branchId", "invoiceDate" DESC);

-- Accelerates status-scoped GST & billing ledger queries ordered newest-first
CREATE INDEX IF NOT EXISTS "invoices_businessId_status_invoiceDate_idx"
  ON "invoices"("businessId", "status", "invoiceDate" DESC);

-- Accelerates customer purchase history and outstanding ledger lookups ordered newest-first
CREATE INDEX IF NOT EXISTS "invoices_businessId_customerId_invoiceDate_idx"
  ON "invoices"("businessId", "customerId", "invoiceDate" DESC);

-- Accelerates fast POS invoice lookup by customer phone number
CREATE INDEX IF NOT EXISTS "invoices_businessId_customerPhone_idx"
  ON "invoices"("businessId", "customerPhone");
