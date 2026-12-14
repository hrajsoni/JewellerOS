import { execSync } from "node:child_process";
import { getQaConfig } from "../config/env";
import { generateQaReports } from "../reports/generateReport";

function runStep(label: string, cmd: string): boolean {
  console.log(`\n==================== ${label} ====================`);
  try {
    execSync(cmd, { stdio: "inherit" });
    return true;
  } catch {
    console.error(`[QA Runner] Step failed: ${label}`);
    return false;
  }
}

function main() {
  // Initialize ephemeral per-run QA credentials & validate QA_DATABASE_URL once in parent process
  // so all child processes (setup, Next.js server, Playwright, cleanup) share identical values.
  getQaConfig();
  const setupOk = runStep("1. QA Isolated Setup", "node node_modules/tsx/dist/cli.mjs qa/database/setup.ts");
  if (!setupOk) {
    console.error("QA setup failed — aborting suite without reporting fake success.");
    process.exit(1);
  }

  let testsOk = true;
  try {
    testsOk = runStep(
      "2. Playwright Full Suite (Chromium Desktop)",
      "node node_modules/playwright/cli.js test -c qa/config/playwright.config.ts --project=chromium-desktop"
    );
  } finally {
    console.log("\n==================== 3. Generating Reports ====================");
    generateQaReports();
    runStep("4. QA Isolated Cleanup", "node node_modules/tsx/dist/cli.mjs qa/database/cleanup.ts");
  }

  if (!testsOk) {
    console.error("\n[QA Full] One or more QA suites FAILED. Review UI-UX-AUDIT/QA-REPORTS/ for details.");
    process.exit(1);
  }

  console.log("\n[QA Full] All configured QA suites PASSED cleanly.");
}

main();
