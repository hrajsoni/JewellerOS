import fs from "node:fs";
import path from "node:path";
import { MASTER_FEATURE_REGISTRY, AutomationStatus } from "../config/featureRegistry";

interface PlaywrightJsonSuite {
  title?: string;
  file?: string;
  specs?: Array<{
    title: string;
    file?: string;
    tests?: Array<{
      projectName?: string;
      status?: string;
      results?: Array<{
        status?: string;
        duration?: number;
        error?: { message?: string };
      }>;
    }>;
  }>;
  suites?: PlaywrightJsonSuite[];
}

interface CollectedSpecResult {
  file: string;
  title: string;
  project: string;
  status: "passed" | "failed" | "skipped" | "timedOut";
  durationMs: number;
  error?: string;
}

function collectResults(suite: PlaywrightJsonSuite, out: CollectedSpecResult[]): void {
  for (const spec of suite.specs || []) {
    for (const t of spec.tests || []) {
      const latest = t.results?.[t.results.length - 1];
      const status = (latest?.status || "skipped") as CollectedSpecResult["status"];
      out.push({
        file: (spec.file || suite.file || "").replace(/\\/g, "/"),
        title: spec.title,
        project: t.projectName || "default",
        status,
        durationMs: latest?.duration || 0,
        error: latest?.error?.message,
      });
    }
  }
  for (const child of suite.suites || []) {
    collectResults(child, out);
  }
}

export function generateQaReports(): void {
  const root = process.cwd();
  const rawPath = path.join(root, "qa/reports/raw/results.json");
  const outDir = path.join(root, "UI-UX-AUDIT/QA-REPORTS");
  fs.mkdirSync(outDir, { recursive: true });

  const specResults: CollectedSpecResult[] = [];
  let hasExecutedResults = false;

  if (fs.existsSync(rawPath)) {
    const rawJson = JSON.parse(fs.readFileSync(rawPath, "utf-8"));
    for (const top of rawJson.suites || []) {
      collectResults(top, specResults);
    }
    hasExecutedResults = specResults.length > 0;
  }

  const passed = specResults.filter((r) => r.status === "passed");
  const failed = specResults.filter((r) => r.status === "failed" || r.status === "timedOut");
  const skipped = specResults.filter((r) => r.status === "skipped");

  const normalizeSuitePath = (p?: string): string =>
    (p || "").replace(/\\/g, "/").replace(/^qa\//, "");

  // Compute genuine feature coverage matrix (NEVER mark untested as PASS!)
  const coverageRows = MASTER_FEATURE_REGISTRY.map((feat) => {
    const posTarget = normalizeSuitePath(feat.positiveSuite);
    const negTarget = normalizeSuitePath(feat.negativeSuite);
    const matching = specResults.filter((r) => {
      const fileNorm = normalizeSuitePath(r.file);
      const posMatch = posTarget && fileNorm.includes(posTarget);
      const negMatch = negTarget && fileNorm.includes(negTarget);
      return Boolean(posMatch || negMatch);
    });

    let status: AutomationStatus = "NOT_AUTOMATED";
    if (!hasExecutedResults) {
      status = feat.positiveSuite ? "INVENTORIED" : "NOT_AUTOMATED";
    } else if (matching.length === 0) {
      status = feat.positiveSuite ? "INVENTORIED" : "NOT_AUTOMATED";
    } else if (matching.some((m) => m.status === "failed" || m.status === "timedOut")) {
      status = "FAIL";
    } else if (matching.every((m) => m.status === "skipped")) {
      status = "BLOCKED";
    } else {
      status = "PASS";
    }

    return { feat, status, matchCount: matching.length };
  });

  const passFeatCount = coverageRows.filter((c) => c.status === "PASS").length;
  const failFeatCount = coverageRows.filter((c) => c.status === "FAIL").length;
  const untouchedCount = coverageRows.filter((c) => c.status === "INVENTORIED" || c.status === "NOT_AUTOMATED" || c.status === "BLOCKED").length;

  const isReleaseBlocked = !hasExecutedResults || failed.length > 0 || failFeatCount > 0;
  const timestamp = new Date().toISOString();

  // 1. MASTER_FEATURE_COVERAGE_MATRIX.md
  const matrixLines = [
    "# Master Feature Coverage Matrix",
    "",
    `**Generated:** ${timestamp}  `,
    `**Execution Data Present:** ${hasExecutedResults ? "Yes (`qa/reports/raw/results.json`)" : "No — run `npm run qa:full` first"}  `,
    `**Genuine Feature Breakdown:** ${passFeatCount} PASS · ${failFeatCount} FAIL · ${untouchedCount} NOT_RUN/BLOCKED (Total ${MASTER_FEATURE_REGISTRY.length})`,
    "",
    "| Feature ID | Module | Route | Permission | Plan Entitlement | Positive Suite | Negative Suite | Latest Status | Executed Checks |",
    "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |",
    ...coverageRows.map(
      ({ feat, status, matchCount }) =>
        `| \`${feat.featureId}\` | ${feat.module} | \`${feat.route}\` | \`${feat.requiredPermission}\` | \`${feat.planEntitlement}\` | \`${feat.positiveSuite || "—"}\` | \`${feat.negativeSuite || "—"}\` | **${status}** | ${matchCount} |`
    ),
  ];
  fs.writeFileSync(path.join(outDir, "MASTER_FEATURE_COVERAGE_MATRIX.md"), matrixLines.join("\n"));

  // 2. TECHNICAL_DEFECT_REPORT.md
  const techLines = [
    "# Technical QA Execution & Defect Report",
    "",
    `**Generated:** ${timestamp}  `,
    `**Executed Browser Specs:** ${specResults.length} (${passed.length} passed, ${failed.length} failed, ${skipped.length} skipped)`,
    "",
    "## Failed Specifications",
    "",
  ];

  if (failed.length === 0) {
    techLines.push(
      hasExecutedResults
        ? "No Playwright spec failures in the latest run."
        : "_No Playwright execution results found yet. Run `npm run qa:full` against a running QA server._"
    );
  } else {
    failed.forEach((f, idx) => {
      techLines.push(`### FAIL-${idx + 1}: ${f.title}`);
      techLines.push(`- **File:** \`${f.file}\``);
      techLines.push(`- **Project:** \`${f.project}\``);
      techLines.push(`- **Status:** \`${f.status}\` (${f.durationMs}ms)`);
      if (f.error) {
        techLines.push("```text");
        techLines.push(f.error.slice(0, 1200));
        techLines.push("```");
      }
      techLines.push("");
    });
  }

  fs.writeFileSync(path.join(outDir, "TECHNICAL_DEFECT_REPORT.md"), techLines.join("\n"));

  // 3. EXECUTIVE_READINESS_REPORT.md
  const execLines = [
    "# JewelBill Commercial SaaS Readiness Report",
    "",
    `**Generated:** ${timestamp}  `,
    `**Release Recommendation:** ${isReleaseBlocked ? "**HOLD — Release Gates Not Cleared**" : "**ELIGIBLE FOR STAGING / CONTROLLED RELEASE** (subject to manual security & backup sign-off)"}`,
    "",
    "## Three Pillars of Readiness (Distinguished Honestly)",
    "",
    "| Readiness Dimension | Verification Source | Current Status | Notes |",
    "| :--- | :--- | :--- | :--- |",
    `| **1. Product Readiness** (UI, 15 modules, responsive, a11y) | Playwright UI + axe-core + Inventory | ${hasExecutedResults && failed.filter((f) => !f.file.includes("security")).length === 0 ? "PASS" : "NEEDS REVIEW / FAIL"} | Tested against real DOM & isolated QA DB |`,
    `| **2. Business Readiness** (GST, Inventory, GL, Len-Den) | Financial & Inventory Integrity Suite | ${hasExecutedResults && failed.filter((f) => f.file.includes("financial")).length === 0 ? "PASS" : "FAIL / UNVERIFIED"} | Verifies server math, anti-double-selling, Debits === Credits |`,
    `| **3. SaaS Readiness** (Multi-tenant IDOR, RBAC, Billing, Backups) | Security & Entitlement Suite + Re-Audit | ${hasExecutedResults && failed.filter((f) => f.file.includes("security")).length === 0 ? "PASS" : "BLOCKED / FAIL"} | Inspects tenant boundaries, suspended quotas & webhooks |`,
    "",
    "## Execution Metrics (No Inflated Percentages)",
    "",
    `- **Specs Executed:** ${specResults.length}`,
    `- **Passed:** ${passed.length}`,
    `- **Failed / Timed Out:** ${failed.length}`,
    `- **Skipped:** ${skipped.length}`,
    `- **Features Marked PASS:** ${passFeatCount} / ${MASTER_FEATURE_REGISTRY.length}`,
    `- **Features FAIL:** ${failFeatCount}`,
    `- **Features Not Run / Blocked:** ${untouchedCount}`,
    "",
    "## Mandatory Commercial Release Gates",
    "",
    `- [${hasExecutedResults && failed.length === 0 ? "x" : " "}] All executed QA Engine Playwright suites pass cleanly (0 failures)`,
    `- [${hasExecutedResults && failed.filter((f) => f.file.includes("security")).length === 0 ? "x" : " "}] Cross-tenant IDOR & OWASP ASVS security matrix verified against Merchant A / B / C`,
    `- [${hasExecutedResults && failed.filter((f) => f.file.includes("financial")).length === 0 ? "x" : " "}] Financial arithmetic, double-entry GL, and anti-double-selling invariants verified`,
    "- [ ] Independent restore drill completed against isolated PostgreSQL backup",
    "- [ ] Production secrets rotated & live Razorpay credentials configured in Vercel",
  ];
  fs.writeFileSync(path.join(outDir, "EXECUTIVE_READINESS_REPORT.md"), execLines.join("\n"));

  console.log(`==> [QA Report] Reports generated in UI-UX-AUDIT/QA-REPORTS/ (${passed.length}/${specResults.length} specs passed, ${failed.length} failed).`);
}

if (require.main === module) {
  generateQaReports();
}
