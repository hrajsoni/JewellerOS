# JewelBill / JewellerOS — Disaster Recovery & Operations Runbook

## 1. Tenant Backup Export & Integrity Verification (DR Drill)
1. Authenticate as Showroom **OWNER** (`DELETE_RECORDS` permission).
2. Export full tenant package:
   `GET /api/backup?exportPackage=1`
   Returns `{ manifest: { schemaVersion, businessId, exportedAt, sha256, recordCounts }, data }`.
3. Run isolated **Dry-Run Restore Verification** (does NOT mutate production tables):
   `POST /api/backup` with `{ "action": "verify_restore_dry_run", "package": <exportedPackage> }`.
   Confirms SHA-256 integrity, zero foreign-tenant contamination, and 100% double-entry journal parity (`sum(debits) === sum(credits)`).
4. **Full Database Branch Restore Test (Neon / PostgreSQL)**:
   - Provision a clean isolated branch (`jewelbill-test` or disposable Docker Postgres).
   - Set `TEST_DATABASE_URL` in `.env.qa` (never `DATABASE_URL`).
   - Run `npx prisma migrate deploy` followed by `npm run test:integration` to confirm schema & referential parity.

## 2. Secret & Signing Key Rotation
1. Rotate `SESSION_SECRET`, `ADMIN_SESSION_SECRET`, `PAYMENT_WEBHOOK_SECRET`, or `ADMIN_MFA_TOTP_SECRET` in Vercel Environment Variables (`Production` + `Preview`).
2. Redeploy. Note:
   - Rotating `SESSION_SECRET` immediately invalidates all active merchant cookies (`credDigest` / HMAC signature verification fails closed).
   - Resetting a staff PIN or deactivating a user immediately revokes existing sessions via `credDigest` check in `requireMerchantSession`.

## 3. Outbox & Payment Webhook Replay
1. Check queue health via `GET /api/health` (`queues.failedOutboxCount`, `queues.syncConflictsCount`).
2. Payment webhooks are idempotent per Razorpay `paymentId` / `orderId` (`PlatformSubscriptionPayment`). Failed webhook notifications can be safely re-triggered from Razorpay Dashboard or `/api/admin/subscriptions`.
3. Offline POS counter sync conflicts (`CONFLICT` status in `OfflineOutboxMutation`) are resolved by the cashier inside the Counter POS **Sync Console Modal** (`SyncConsoleModal.tsx`) without discarding customer billing data.

## 4. Incident Rollback Procedure
1. Freeze merges to `master` and revert via Vercel previous ready deployment if a regression occurs.
2. Financial & metal ledger corrections MUST be performed via documented reversal APIs (`/api/accounts` journal reversal, `/api/invoices` sales return, `/api/metal-ledger` movement reversal) — never delete finalized records in SQL.
