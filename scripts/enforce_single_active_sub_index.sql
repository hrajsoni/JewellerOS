-- Run ONLY AFTER scripts/repair_saas_subscriptions.ts --apply --confirm-reconciled
-- has resolved multi-active rows and confirmed 0 duplicate live rows per business.

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS business_subscriptions_one_live_per_business_idx
ON "business_subscriptions" ("businessId")
WHERE status IN ('ACTIVE', 'TRIALING', 'GRACE_PERIOD', 'PAST_DUE');
