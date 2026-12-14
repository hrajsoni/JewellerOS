# JewelBill: Second-Pass Remaining Risks & Open Issues

| ID | Risk / Limitation | Severity | Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **JB-PAY-001** | Live Razorpay `rzp_live_` ₹1 payment capture & production webhook replay | **P1 (Release Gate)** | **OPEN** | Verified with test HMAC only; must be proved on production before self-serve paid billing |
| **JB-REC-001** | Automated cloud S3/R2 binary upload & full PostgreSQL DB restore | **P1 (Incomplete)** | **INCOMPLETE / ACCEPTED LIMITATION** | `POST /api/backup` logs SHA-256 metadata + local JSON download only; no in-app server-side DB restoration |
| **JB-CI-001** | GitHub Actions fresh-DB CI run on `remediation/second-pass-ca310a9` | **P1** | **PENDING CI EXECUTION** | `ciFixtures.ts` and `.github/workflows/ci.yml` fixed in repo; needs GitHub Actions push/PR verification |
| **JB-QA-002** | `firefox-smoke` & `webkit-smoke` matched `0` specs due to `testMatch` regex | **P3** | **OPEN** | `qa/config/playwright.config.ts` uses `/.*smoke.*\.spec\.ts/`, whereas smoke spec is `01-public-onboarding.spec.ts` |
| **JB-NOTIF-001** | Live TextBee SMS & custom-domain Brevo SPF/DKIM/DMARC deliverability | **P2 (Release Gate)** | **OPEN** | Verify in production before public merchant onboarding |
| **JB-ENV-001** | Production Vercel environment secrets (`SESSION_SECRET`, `ADMIN_SESSION_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `CRON_SECRET`, `DATABASE_URL`) | **P0 (Deploy Gate)** | **OPEN** | Verify on Vercel Production before merging |
