# Safe Test Database Isolation Guide (JewelBill / JewellerOS)

JewelBill strictly separates **pure unit/mock tests** from **live PostgreSQL integration tests** so running the default test suite can never read, seed, migrate, or mutate your development or production `DATABASE_URL`.

## 1. Test Suites

| Command | Purpose | Requires DB? | Touches `DATABASE_URL`? |
| --- | --- | --- | --- |
| `npm test` | Alias for `npm run test:unit` | No | Never |
| `npm run test:unit` | Pure pricing, schema, RBAC, accounting mock, offline Dexie, UI contract & DB-guard tests | No | Never |
| `npm run test:integration` | End-to-end API/Prisma transaction & multi-tenant DB tests | Yes (`TEST_DATABASE_URL`) | Refused |
| `npm run test:browser` | Playwright browser smoke & workflow verification (`QA_DATABASE_URL`) | Yes (`QA_DATABASE_URL`) | Refused |
| `npm run test:all` | Runs `test:unit` followed by `test:integration` | Yes | Refused |

## 2. Required Environment Variables for Integration Tests

To run `npm run test:integration` locally against a **dedicated disposable PostgreSQL database** (e.g. Docker `postgres:16-alpine` or a separate Neon test branch):

```env
TEST_DATABASE_URL="postgresql://ci_user:ci_ephemeral_password@localhost:5432/jewelbill_test?schema=public"
TEST_EXPECTED_DB_NAME="jewelbill_test"
```

Safety rules enforced by `tests/helpers/testDbGuard.ts`:
1. `TEST_DATABASE_URL` (or `QA_DATABASE_URL`) **must** be explicitly set. There is **no fallback** to `DATABASE_URL`.
2. `TEST_EXPECTED_DB_NAME` (or `QA_EXPECTED_DB_NAME`) **must** match both the URL database path and the live `SELECT current_database()` query result before any fixture write occurs.
3. Any database URL or `current_database()` pointing to the same host/database as `DATABASE_URL` or matching production naming patterns (`prod`, `production`, `live`) is rejected with `SAFETY ABORT`.

## 3. Running with Disposable Local Docker PostgreSQL

```bash
docker run --name jewelbill-test-pg -e POSTGRES_USER=ci_user -e POSTGRES_PASSWORD=ci_ephemeral_password -e POSTGRES_DB=jewelbill_test -p 5433:5432 -d postgres:16-alpine

export TEST_DATABASE_URL="postgresql://ci_user:ci_ephemeral_password@localhost:5433/jewelbill_test?schema=public"
export TEST_EXPECTED_DB_NAME="jewelbill_test"

DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
npm run test:integration
```
