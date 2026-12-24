import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Loads `.env.qa` (first priority) or `.env` (fallback) into process.env
 * without overriding already-set CI / shell variables.
 */
export function loadQaEnv(): void {
  const root = process.cwd();
  const candidates = [path.join(root, ".env.qa"), path.join(root, ".env")];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

export interface QaEnvConfig {
  baseUrl: string;
  databaseUrl: string;
  sessionSecret: string;
  adminSessionSecret: string;
  paymentWebhookSecret: string;
  cronSecret: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  testPin: string;
  adminEmail: string;
  adminPassword: string;
  externalMode: "mock" | "sandbox";
}

export function getQaConfig(): QaEnvConfig {
  if (process.env.QA_SKIP_ENV_FILES !== "1") {
    loadQaEnv();
  }

  const rawDatabaseUrl = process.env.QA_DATABASE_URL || "";
  if (!rawDatabaseUrl) {
    throw new Error(
      "QA_DATABASE_URL is required and must be configured explicitly (fallback to application DATABASE_URL is disabled for safety)."
    );
  }

  let databaseUrl = rawDatabaseUrl;
  try {
    const parsedUrl = new URL(rawDatabaseUrl);
    if (!parsedUrl.searchParams.has("connect_timeout")) {
      parsedUrl.searchParams.set("connect_timeout", "15");
    }
    if (!parsedUrl.searchParams.has("pool_timeout")) {
      parsedUrl.searchParams.set("pool_timeout", "30");
    }
    if (!parsedUrl.searchParams.has("connection_limit")) {
      parsedUrl.searchParams.set("connection_limit", "5");
    }
    databaseUrl = parsedUrl.toString();
  } catch {
    databaseUrl = rawDatabaseUrl;
  }

  // Safety guard: refuse to execute against URLs explicitly marked as production
  const lowerUrl = databaseUrl.toLowerCase();
  if (
    (lowerUrl.includes("prod.") || lowerUrl.includes("-prod-") || lowerUrl.includes("production")) &&
    process.env.QA_ALLOW_REMOTE_TEST_DB !== "true"
  ) {
    throw new Error(
      "SAFETY ABORT: Database URL appears to target a production cluster. Refusing destructive QA setup."
    );
  }

  // Ensure Prisma uses the resolved QA database URL
  process.env.DATABASE_URL = databaseUrl;

  if (!process.env.QA_TEST_PIN) {
    process.env.QA_TEST_PIN = String(crypto.randomInt(100000, 999999));
  }
  if (!process.env.QA_ADMIN_PASSWORD) {
    process.env.QA_ADMIN_PASSWORD = `Qa!${crypto.randomBytes(10).toString("hex")}`;
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = `qa_ephemeral_session_${crypto.randomBytes(24).toString("hex")}`;
  }
  if (!process.env.ADMIN_SESSION_SECRET) {
    process.env.ADMIN_SESSION_SECRET = `qa_ephemeral_admin_${crypto.randomBytes(24).toString("hex")}`;
  }
  if (!process.env.PAYMENT_WEBHOOK_SECRET) {
    process.env.PAYMENT_WEBHOOK_SECRET = `whsec_qa_${crypto.randomBytes(16).toString("hex")}`;
  }
  if (!process.env.CRON_SECRET) {
    process.env.CRON_SECRET = `cron_qa_${crypto.randomBytes(16).toString("hex")}`;
  }

  return {
    baseUrl: process.env.QA_BASE_URL || "http://127.0.0.1:3005",
    databaseUrl,
    sessionSecret: process.env.SESSION_SECRET,
    adminSessionSecret: process.env.ADMIN_SESSION_SECRET,
    paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET,
    cronSecret: process.env.CRON_SECRET,
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || "",
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || "",
    testPin: process.env.QA_TEST_PIN,
    adminEmail: process.env.QA_ADMIN_EMAIL || "qa-superadmin@jewelbill.qa",
    adminPassword: process.env.QA_ADMIN_PASSWORD,
    externalMode: process.env.QA_EXTERNAL_PROVIDERS_MODE === "sandbox" ? "sandbox" : "mock",
  };
}

/**
 * Verifies the live connected PostgreSQL database name against expected QA identity
 * before running destructive QA cleanup or seeding.
 */
export async function verifyQaDatabaseIdentity(prismaClient: { $queryRaw: any }): Promise<string> {
  const rows = (await prismaClient.$queryRaw`SELECT current_database() AS db`) as Array<{ db: string }>;
  const dbName = String(rows?.[0]?.db || "");
  if (!dbName) {
    throw new Error("SAFETY ABORT: Unable to verify connected QA database identity.");
  }
  const lowerDb = dbName.toLowerCase();
  if (lowerDb.includes("prod") && process.env.QA_ALLOW_REMOTE_TEST_DB !== "true") {
    throw new Error(`SAFETY ABORT: Connected database '${dbName}' appears to be production.`);
  }
  const expectedDb = process.env.QA_EXPECTED_DB_NAME;
  if (expectedDb && dbName !== expectedDb) {
    throw new Error(
      `SAFETY ABORT: Connected database '${dbName}' does not match QA_EXPECTED_DB_NAME='${expectedDb}'.`
    );
  }
  return dbName;
}

export const QA_IDS = {
  // Three isolated active businesses (Multi-Tenant Matrix)
  MERCHANT_A_ID: "qa_merchant_a",
  MERCHANT_B_ID: "qa_merchant_b",
  MERCHANT_C_ID: "qa_merchant_c",
  // Special lifecycle account states
  MERCHANT_SUSPENDED_ID: "qa_merchant_suspended",
  MERCHANT_EXPIRED_ID: "qa_merchant_expired",
  // Branches
  BRANCH_A_MAIN_ID: "qa_branch_a_main",
  BRANCH_A_SEC_ID: "qa_branch_a_sec",
  BRANCH_B_MAIN_ID: "qa_branch_b_main",
  BRANCH_C_MAIN_ID: "qa_branch_c_main",
  // Platform Admin
  ADMIN_SUPER_ID: "qa_admin_super",
  ADMIN_SUPPORT_ID: "qa_admin_support",
  ADMIN_BILLING_ID: "qa_admin_billing",
} as const;
