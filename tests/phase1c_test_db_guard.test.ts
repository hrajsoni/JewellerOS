import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  resolveIsolatedTestDatabaseUrl,
  verifyLiveTestDatabaseIdentity,
} from "./helpers/testDbGuard";

describe("Phase 1C: Safe Test Database Isolation & Guards", () => {
  it("fails closed when TEST_DATABASE_URL / QA_DATABASE_URL is missing even if DATABASE_URL is present", () => {
    assert.throws(
      () =>
        resolveIsolatedTestDatabaseUrl({
          env: {
            DATABASE_URL: "postgresql://user:pass@localhost:5432/jewelbill_dev",
          },
        }),
      /TEST_DATABASE_URL \(or QA_DATABASE_URL\) is required/
    );
  });

  it("refuses when TEST_DATABASE_URL targets the exact same host/db as application DATABASE_URL", () => {
    assert.throws(
      () =>
        resolveIsolatedTestDatabaseUrl({
          env: {
            DATABASE_URL: "postgresql://user:pass@db.example.com:5432/jewelbill_main",
            TEST_DATABASE_URL: "postgresql://user:pass@db.example.com:5432/jewelbill_main",
            TEST_EXPECTED_DB_NAME: "jewelbill_main",
          },
        }),
      /targets the exact same database as application DATABASE_URL/
    );
  });

  it("rejects production-like database URLs and mismatched expected database names", () => {
    assert.throws(
      () =>
        resolveIsolatedTestDatabaseUrl({
          env: {
            TEST_DATABASE_URL: "postgresql://ci:pw@localhost:5432/jewelbill_production",
            TEST_EXPECTED_DB_NAME: "jewelbill_production",
          },
        }),
      /looks like a production target/
    );

    assert.throws(
      () =>
        resolveIsolatedTestDatabaseUrl({
          env: {
            TEST_DATABASE_URL: "postgresql://ci:pw@localhost:5432/jewelbill_ci",
            TEST_EXPECTED_DB_NAME: "wrong_db_name",
          },
        }),
      /does not match expected/
    );

    assert.throws(
      () =>
        resolveIsolatedTestDatabaseUrl({
          env: {
            TEST_DATABASE_URL: "postgresql://ci:pw@localhost:5432/jewelbill_ci",
          },
        }),
      /TEST_EXPECTED_DB_NAME \(or QA_EXPECTED_DB_NAME\) is required/
    );
  });

  it("verifies live SELECT current_database() identity before any DB write", async () => {
    const validEnv = {
      DATABASE_URL: "postgresql://app:pw@neon.example.com:5432/app_dev",
      TEST_DATABASE_URL: "postgresql://ci:pw@localhost:5432/jewelbill_ci",
      TEST_EXPECTED_DB_NAME: "jewelbill_ci",
    };

    const resolved = resolveIsolatedTestDatabaseUrl({ env: validEnv });
    assert.equal(resolved.expectedDbName, "jewelbill_ci");

    const okName = await verifyLiveTestDatabaseIdentity(
      { $queryRaw: async () => [{ db: "jewelbill_ci" }] },
      { env: validEnv }
    );
    assert.equal(okName, "jewelbill_ci");

    await assert.rejects(
      () =>
        verifyLiveTestDatabaseIdentity(
          { $queryRaw: async () => [{ db: "other_database" }] },
          { env: validEnv }
        ),
      /Connected database 'other_database' does not match expected 'jewelbill_ci'/
    );

    await assert.rejects(
      () =>
        verifyLiveTestDatabaseIdentity(
          { $queryRaw: async () => [{ db: "jewelbill_prod" }] },
          { env: validEnv }
        ),
      /restricted production pattern/
    );
  });
});
