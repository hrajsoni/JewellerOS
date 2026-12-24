import { PrismaClient } from "@prisma/client";

export interface TestDbValidationOptions {
  env?: Record<string, string | undefined>;
  allowSharedWithAppEnv?: boolean;
}

const PRODUCTION_NAME_PATTERNS = [
  "prod",
  "production",
  "live",
  "primary-db",
  "customer-data",
];

/**
 * Resolves an explicit isolated test database URL.
 * NEVER falls back to application `DATABASE_URL`.
 */
export function resolveIsolatedTestDatabaseUrl(
  options?: TestDbValidationOptions
): {
  databaseUrl: string;
  expectedDbName: string;
} {
  const env = options?.env ?? process.env;
  const candidate = (env.TEST_DATABASE_URL || env.QA_DATABASE_URL || "").trim();

  if (!candidate) {
    throw new Error(
      "SAFETY ABORT: TEST_DATABASE_URL (or QA_DATABASE_URL) is required for database integration tests. Fallback to DATABASE_URL is disabled."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(
      "SAFETY ABORT: TEST_DATABASE_URL / QA_DATABASE_URL is not a valid database URL."
    );
  }

  const appDbUrl = (env.DATABASE_URL || "").trim();
  if (
    appDbUrl &&
    !options?.allowSharedWithAppEnv &&
    env.ALLOW_SHARED_TEST_DB !== "true"
  ) {
    try {
      const appParsed = new URL(appDbUrl);
      if (
        appParsed.host === parsed.host &&
        appParsed.pathname === parsed.pathname &&
        appParsed.username === parsed.username
      ) {
        throw new Error(
          "SAFETY ABORT: TEST_DATABASE_URL targets the exact same database as application DATABASE_URL. Configure a separate disposable test database."
        );
      }
    } catch (err: any) {
      if (String(err?.message || "").startsWith("SAFETY ABORT:")) {
        throw err;
      }
    }
  }

  const lowerUrl = candidate.toLowerCase();
  if (
    PRODUCTION_NAME_PATTERNS.some(
      (pat) =>
        lowerUrl.includes(`/${pat}`) ||
        lowerUrl.includes(`-${pat}`) ||
        lowerUrl.includes(`${pat}.`) ||
        lowerUrl.includes(`_${pat}`)
    ) &&
    env.QA_ALLOW_REMOTE_TEST_DB !== "true"
  ) {
    throw new Error(
      `SAFETY ABORT: Test database URL '${parsed.host}${parsed.pathname}' looks like a production target.`
    );
  }

  const expectedDbName = (
    env.TEST_EXPECTED_DB_NAME ||
    env.QA_EXPECTED_DB_NAME ||
    ""
  ).trim();
  if (!expectedDbName) {
    throw new Error(
      "SAFETY ABORT: TEST_EXPECTED_DB_NAME (or QA_EXPECTED_DB_NAME) is required before any integration write."
    );
  }

  const urlDbName = parsed.pathname.replace(/^\/+/, "").split("/")[0] || "";
  if (urlDbName && urlDbName !== expectedDbName) {
    throw new Error(
      `SAFETY ABORT: Database name in URL ('${urlDbName}') does not match expected '${expectedDbName}'.`
    );
  }

  if (!parsed.searchParams.has("connect_timeout")) {
    parsed.searchParams.set("connect_timeout", "15");
  }
  if (!parsed.searchParams.has("connection_limit")) {
    parsed.searchParams.set("connection_limit", "5");
  }

  return {
    databaseUrl: parsed.toString(),
    expectedDbName,
  };
}

/**
 * Verifies the live connected PostgreSQL database matches expected test identity
 * and does not point to any production-named schema/database.
 */
export async function verifyLiveTestDatabaseIdentity(
  prismaClient: { $queryRaw: any },
  options?: TestDbValidationOptions
): Promise<string> {
  const { expectedDbName } = resolveIsolatedTestDatabaseUrl(options);
  const env = options?.env ?? process.env;

  const rows = (await prismaClient.$queryRaw`SELECT current_database() AS db`) as Array<{
    db: string;
  }>;
  const connectedDb = String(rows?.[0]?.db || "").trim();

  if (!connectedDb) {
    throw new Error("SAFETY ABORT: Could not verify live current_database() identity.");
  }

  const lowerDb = connectedDb.toLowerCase();
  if (
    PRODUCTION_NAME_PATTERNS.some((pat) => lowerDb.includes(pat)) &&
    env.QA_ALLOW_REMOTE_TEST_DB !== "true"
  ) {
    throw new Error(
      `SAFETY ABORT: Connected database '${connectedDb}' matches a restricted production pattern.`
    );
  }

  if (connectedDb !== expectedDbName) {
    throw new Error(
      `SAFETY ABORT: Connected database '${connectedDb}' does not match expected '${expectedDbName}'.`
    );
  }

  return connectedDb;
}

/**
 * Creates a standalone PrismaClient bound strictly to the validated isolated test database URL.
 */
export function createIsolatedTestPrismaClient(options?: TestDbValidationOptions): {
  prisma: PrismaClient;
  databaseUrl: string;
  expectedDbName: string;
} {
  const resolved = resolveIsolatedTestDatabaseUrl(options);
  // Set DATABASE_URL in process only AFTER strict validation passes
  process.env.DATABASE_URL = resolved.databaseUrl;
  const prisma = new PrismaClient({
    datasources: { db: { url: resolved.databaseUrl } },
  });
  return {
    prisma,
    ...resolved,
  };
}
