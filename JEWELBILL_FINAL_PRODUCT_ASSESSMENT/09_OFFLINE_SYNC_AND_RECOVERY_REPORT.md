# JewelBill: Offline Sync & Recovery Report

## 1. What Works Offline (Verified)
- **POS Draft Queuing & Sync:** Verified via `qa/workflows/offline-sync.spec.ts` (`Disconnect network -> invoice queued in IndexedDB -> persists across reload -> flushes on reconnect`).
- Dexie IndexedDB stores pending offline mutations (`SyncOutboxItem`) and flushes them through `POST /api/sync/outbox` when connectivity returns.

## 2. What Requires Active Internet Connectivity
- Real-time multi-device stock locking (`POST /api/pos/lock` / `POST /api/invoices` anti-double-selling).
- Super Admin portal, subscription upgrades, Razorpay payment verification, OTP delivery via Brevo, and full cross-module reports.

## 3. Backup & Disaster Recovery (Classified Incomplete / Partial)
- `GET /api/backup` generates a tenant-scoped JSON snapshot across 14 modules with a SHA-256 digest.
- `POST /api/backup` logs the SHA-256 checksum, record counts, and payload size to `AuditLog`, and optionally notifies `BACKUP_NOTIFICATION_WEBHOOK_URL` (SSRF-safe server env var). It returns `archiveMode: "METADATA_LOGGED_DOWNLOAD_LOCAL"` (or `"WEBHOOK_METADATA_DISPATCHED"`).
- **Incomplete / Accepted Limitation:** Automated binary upload to AWS S3 / Cloudflare R2 and full server-side PostgreSQL restoration (`pg_restore` / Neon PITR drill) are **not** implemented in-app. `qa/database/backup-restore.spec.ts` verifies metadata logging, SHA-256 digest, and SSRF protection only — full backup restoration is explicitly marked **INCOMPLETE** and remains an operational release gate.
