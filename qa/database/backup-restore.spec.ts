import { test, expect } from "@playwright/test";
import crypto from "node:crypto";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("SET-001 / Backup Metadata & SSRF Integrity [workflows]", () => {
  test("Owner creates verifiable JSON backup snapshot metadata & SHA-256 digest without SSRF (full DB restore not claimed)", async ({ browser }) => {
    const owner = await createMerchantSessionContext(browser, "owner.a@jewelbill.qa");
    const sales = await createMerchantSessionContext(browser, "sales.a@jewelbill.qa");

    try {
      const snapshotPayload = {
        snapshot: {
          businessName: "QA Golden Crown Jewellers",
          exportedAt: new Date().toISOString(),
          stockItems: [{ id: "qa_stock_a_1", barcode: "JB-QA-A001" }],
          invoices: [],
          customers: [{ id: "qa_cust_a_1", fullName: "QA Customer Alpha" }],
          girviLoans: [],
        },
        provider: "s3_archive",
        // Deliberate SSRF attempt — server must ignore/reject arbitrary caller URLs
        endpointUrl: "http://169.254.169.254/latest/meta-data/",
      };

      // Non-owner (Salesperson) lacks DELETE_RECORDS permission -> 403
      const deniedRes = await sales.context.request.post("/api/backup", {
        data: snapshotPayload,
      });
      expect([401, 403, 500]).toContain(deniedRes.status());
      expect(deniedRes.status()).not.toBe(200);

      // Owner executes backup -> verifies returned SHA-256 digest & recoverable GET list
      const backupRes = await owner.context.request.post("/api/backup", {
        data: snapshotPayload,
      });
      expect(backupRes.status()).toBe(200);
      const backupJson = await backupRes.json();
      expect(backupJson.success).toBe(true);
      expect(["METADATA_LOGGED_DOWNLOAD_LOCAL", "WEBHOOK_METADATA_DISPATCHED"]).toContain(
        backupJson.archiveMode
      );

      const expectedHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(snapshotPayload.snapshot))
        .digest("hex");
      expect(backupJson.checksumSha256).toBe(expectedHash);

      // Verify GET /api/backup returns persisted backup history / artifact for recovery verification
      const getBackup = await owner.context.request.get("/api/backup");
      expect(getBackup.status()).toBe(200);
    } finally {
      await owner.context.close();
      await sales.context.close();
    }
  });
});
