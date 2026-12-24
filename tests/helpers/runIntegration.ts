import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  resolveIsolatedTestDatabaseUrl,
  createIsolatedTestPrismaClient,
  verifyLiveTestDatabaseIdentity,
} from "./testDbGuard";

function parseEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return out;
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
    out[key] = val;
  }
  return out;
}

const INTEGRATION_FILES = [
  "tests/a1_security_lockdown.test.ts",
  "tests/b1_staff_closing_ui_contracts.test.ts",
  "tests/c1_karigar_girvi_purchases_bookings.test.ts",
  "tests/cross_system_propagation.test.ts",
  "tests/entitlements.test.ts",
  "tests/milestone9_acceptance.test.ts",
  "tests/promos.test.ts",
  "tests/sarafa_accounting_and_tax.test.ts",
  "tests/second_pass_remediation.test.ts",
  "tests/security_and_payments.test.ts",
];

async function main() {
  const root = process.cwd();
  const qaEnv = parseEnvFile(path.join(root, ".env.qa"));
  const appEnv = parseEnvFile(path.join(root, ".env"));

  // Load .env.qa values without clobbering explicit shell overrides
  for (const [k, v] of Object.entries(qaEnv)) {
    if (!process.env[k]) {
      process.env[k] = v;
    }
  }

  // Ensure guard checks against .env's application DATABASE_URL too
  const guardEnv: Record<string, string | undefined> = {
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL || appEnv.DATABASE_URL,
  };

  const resolved = resolveIsolatedTestDatabaseUrl({ env: guardEnv });
  const { prisma } = createIsolatedTestPrismaClient({ env: guardEnv });
  try {
    const dbName = await verifyLiveTestDatabaseIdentity(prisma, { env: guardEnv });
    console.log(
      `==> [Integration Guard] Verified isolated test DB '${dbName}' cleanly separated from app DATABASE_URL.`
    );
  } finally {
    await prisma.$disconnect();
  }

  const tsxBin = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  const child = spawnSync(tsxBin, ["--test", "--test-concurrency=1", ...INTEGRATION_FILES], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      JEWELBILL_INTEGRATION_VERIFIED: "1",
      DATABASE_URL: resolved.databaseUrl,
      TEST_DATABASE_URL: resolved.databaseUrl,
      TEST_EXPECTED_DB_NAME: resolved.expectedDbName,
      ADMIN_SESSION_SECRET:
        process.env.ADMIN_SESSION_SECRET ||
        "qa_ephemeral_admin_session_secret_key_32bytes_2026",
      SESSION_SECRET:
        process.env.SESSION_SECRET ||
        "qa_ephemeral_merchant_session_secret_key_32bytes_2026",
      PAYMENT_WEBHOOK_SECRET:
        process.env.PAYMENT_WEBHOOK_SECRET || "whsec_qa_ephemeral_webhook_2026",
      CRON_SECRET: process.env.CRON_SECRET || "cron_qa_ephemeral_2026",
    },
  });

  process.exit(child.status ?? 1);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
