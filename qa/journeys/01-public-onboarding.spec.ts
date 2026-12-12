import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { getQaConfig } from "../config/env";
import { uniqueQaRunTag } from "../factories/syntheticData";
import { attachPageTelemetry } from "../utils/telemetry";

test.describe("PUB-001 / AUTH-001 / AUTH-002: Public Pages & New Merchant Onboarding [smoke]", () => {
  test("Public legal & contact pages render cleanly without console errors", async ({ page }) => {
    const telemetry = attachPageTelemetry(page);
    for (const route of ["/contact", "/privacy", "/terms", "/refund-policy", "/cancellation-policy"]) {
      await page.goto(route);
      await expect(page.locator("h1").first()).toBeVisible();
    }
    telemetry.assertClean();
  });

  test("Unauthenticated visitor sees Showroom Access Gate on / and /admin redirects to /admin/login", async ({ page }) => {
    const telemetry = attachPageTelemetry(page);
    await page.goto("/");
    await expect(page.getByText(/Showroom Access/i)).toBeVisible();

    await page.goto("/admin");
    await page.waitForURL("**/admin/login**");
    await expect(page.getByRole("heading", { name: /JewelBill Platform Control/i })).toBeVisible();
    telemetry.assertClean({ allowStatuses: [401] });
  });

  test("New Merchant registration provisions showroom + 30-day TRIALING subscription in PostgreSQL", async ({ page }) => {
    const cfg = getQaConfig();
    const tag = uniqueQaRunTag().toLowerCase();
    const regEmail = `qa_reg_${tag}@jewelbill.qa`;
    const bizName = `QA Auto Jewellers ${tag}`;

    const telemetry = attachPageTelemetry(page);
    await page.goto("/");

    // Switch to Register tab in AuthGateScreen
    await page.getByRole("button", { name: /^Register$/i }).click();

    await page.getByPlaceholder(/Rajesh Soni/i).fill("QA Onboarding Owner");
    await page.getByPlaceholder(/Royal Jewellers/i).fill(bizName);
    await page.getByPlaceholder(/owner@royaljewels\.in/i).fill(regEmail);
    await page.getByPlaceholder("••••••").fill(cfg.testPin);

    // Trigger OTP dispatch via UI
    const otpSendPromise = page.waitForResponse((res) => res.url().includes("/api/auth/otp/send"));
    await page.getByRole("button", { name: /Continue & Verify OTP/i }).click();
    const otpSendRes = await otpSendPromise;
    expect(otpSendRes.status()).toBe(200);
    const otpSendJson = await otpSendRes.json();
    expect(otpSendJson.challengeId).toBeTruthy();

    // Inject known verification code into Postgres challenge for deterministic E2E OTP entry
    const prisma = new PrismaClient({ datasources: { db: { url: cfg.databaseUrl } } });
    try {
      const testOtpCode = "482910";
      await prisma.otpChallenge.update({
        where: { id: otpSendJson.challengeId },
        data: { codeHash: await bcrypt.hash(testOtpCode, 8) },
      });

      await page.getByPlaceholder("123456").fill(testOtpCode);

      const registerResPromise = page.waitForResponse((res) => res.url().includes("/api/auth/register"));
      await page.getByRole("button", { name: /Verify & Launch Showroom/i }).click();
      const regRes = await registerResPromise;
      expect([200, 201]).toContain(regRes.status());

      // Wait for authenticated dashboard load and verify 30-day trial strip
      await expect(page.getByText(bizName).first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/30-Day Free Trial/i).first()).toBeVisible({ timeout: 10_000 });

      // Persist session across full browser reload
      await page.reload();
      await expect(page.getByText(bizName).first()).toBeVisible({ timeout: 15_000 });

      // Independent PostgreSQL DB Verification
      const dbUser = await prisma.user.findUnique({
        where: { email: regEmail },
        include: { business: { include: { subscriptions: { include: { plan: true } } } } },
      });
      expect(dbUser).toBeTruthy();
      expect(dbUser!.role).toBe("OWNER");
      const sub = dbUser!.business.subscriptions[0];
      expect(sub).toBeTruthy();
      expect(sub.status).toBe("TRIALING");
      expect(sub.trialEndsAt).toBeTruthy();
      const diffDays = Math.round((sub.trialEndsAt!.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      expect(diffDays).toBeGreaterThanOrEqual(29);
      expect(diffDays).toBeLessThanOrEqual(31);
    } finally {
      await prisma.otpChallenge.deleteMany({ where: { id: otpSendJson.challengeId } }).catch(() => {});
      await prisma.$disconnect();
    }

    telemetry.assertClean({ allowStatuses: [401] });
  });
});
