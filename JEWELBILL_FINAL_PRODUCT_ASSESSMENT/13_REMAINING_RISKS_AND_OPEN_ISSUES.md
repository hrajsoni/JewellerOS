# JewelBill: Remaining Risks & Open Issues

| ID | Risk / Limitation | Severity | Status | Why Open / Mitigation |
| :--- | :--- | :--- | :--- | :--- |
| **JB-PAY-001** | Live Razorpay `rzp_live_` ₹1 payment capture & production webhook replay not executed | **P1 (Release Gate)** | **OPEN** | Current tests use Razorpay test/HMAC signatures; requires live merchant Razorpay keys in Vercel production |
| **JB-REC-001** | In-app backup logs SHA-256 metadata + local JSON download; no automated S3/R2 upload or automated DB restore drill | **P1 (Accepted Limitation)** | **ACCEPTED LIMITATION** | API now reports honest `archiveMode`; rely on Neon PITR + scheduled `pg_dump` to S3/R2 for production DR |
| **JB-NOTIF-001** | Live SMS (TextBee) & custom-domain Brevo email deliverability not verified in production | **P2 (Release Gate)** | **OPEN** | Configure Brevo custom sending domain (SPF/DKIM/DMARC) and verify SMS gateway before public signup |
| **JB-ENV-001** | Production Vercel environment secrets (`SESSION_SECRET`, `ADMIN_SESSION_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `CRON_SECRET`, `DATABASE_URL`) | **P0 (Deployment Gate)** | **OPEN** | Must be verified present and >= 32 chars on Vercel Production before merging `dev` -> `master` |
| **JB-QA-001** | Dedicated `mobile-chrome` / `tablet` Playwright device projects not run separately | **P3** | **OPEN** | `360px`–`1920px` responsive overflow passed on `chromium-desktop`; run device projects before mobile rollout |
