import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { getQaConfig, loadQaEnv } from "./env";

loadQaEnv();
const qaCfg = getQaConfig();

const baseURL = process.env.QA_BASE_URL || "http://127.0.0.1:3005";
const runExternalServer = Boolean(process.env.QA_EXTERNAL_SERVER === "true");

export default defineConfig({
  testDir: path.resolve(__dirname, ".."),
  testMatch: /.*\.spec\.ts/,
  timeout: 120_000,
  expect: {
    timeout: 25_000,
  },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,

  reporter: [
    ["list"],
    ["html", { outputFolder: path.resolve(__dirname, "../../playwright-report"), open: "never" }],
    ["json", { outputFile: path.resolve(__dirname, "../reports/raw/results.json") }],
  ],

  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 35_000,
    navigationTimeout: 45_000,
  },

  projects: [
    {
      name: "chromium-desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "chromium-mobile",
      testMatch: /.*(accessibility|visual|pos|smoke).*\.spec\.ts/,
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
    {
      name: "chromium-tablet",
      testMatch: /.*(visual|accessibility).*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], hasTouch: true, viewport: { width: 768, height: 1024 } },
    },
    {
      name: "firefox-smoke",
      testMatch: /.*smoke.*\.spec\.ts/,
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit-smoke",
      testMatch: /.*smoke.*\.spec\.ts/,
      use: { ...devices["Desktop Safari"] },
    },
  ],

  webServer: runExternalServer
    ? undefined
    : {
        command: "node node_modules/next/dist/bin/next start -p 3005",
        cwd: path.resolve(__dirname, "../.."),
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        timeout: 90_000,
        env: {
          ...process.env,
          DATABASE_URL: qaCfg.databaseUrl,
          SESSION_SECRET: qaCfg.sessionSecret,
          ADMIN_SESSION_SECRET: qaCfg.adminSessionSecret,
          PAYMENT_WEBHOOK_SECRET: qaCfg.paymentWebhookSecret,
          CRON_SECRET: qaCfg.cronSecret,
          RAZORPAY_KEY_ID: qaCfg.razorpayKeyId,
          RAZORPAY_KEY_SECRET: qaCfg.razorpayKeySecret,
        },
      },
});
