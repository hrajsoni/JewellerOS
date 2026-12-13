import { Browser, BrowserContext, expect, Page } from "@playwright/test";
import { getQaConfig } from "../config/env";
import { attachPageTelemetry, PageTelemetry } from "./telemetry";

export interface AuthenticatedContextBundle {
  context: BrowserContext;
  page: Page;
  telemetry: PageTelemetry;
}

/**
 * Signs into JewelBill via the actual POST /api/auth/login endpoint inside
 * an isolated Playwright BrowserContext so HttpOnly session cookies behave
 * identically to a real merchant user session.
 */
export async function createMerchantSessionContext(
  browser: Browser,
  email: string,
  pin?: string,
  viewport?: { width: number; height: number }
): Promise<AuthenticatedContextBundle> {
  const cfg = getQaConfig();
  const context = await browser.newContext({
    baseURL: cfg.baseUrl,
    viewport: viewport || { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const telemetry = attachPageTelemetry(page);

  let loginRes = await context.request.post("/api/auth/login", {
    timeout: 35_000,
    data: {
      emailOrPhone: email,
      pin: pin || cfg.testPin,
    },
  });
  if (loginRes.status() >= 500) {
    await new Promise((r) => setTimeout(r, 1200));
    loginRes = await context.request.post("/api/auth/login", {
      timeout: 35_000,
      data: {
        emailOrPhone: email,
        pin: pin || cfg.testPin,
      },
    });
  }
  expect(loginRes.status(), `Merchant login failed for ${email}`).toBe(200);

  return { context, page, telemetry };
}

/**
 * Signs in as a Platform Super Admin via /api/admin/auth/login.
 */
export async function createAdminSessionContext(
  browser: Browser,
  email?: string,
  password?: string
): Promise<AuthenticatedContextBundle> {
  const cfg = getQaConfig();
  const context = await browser.newContext({
    baseURL: cfg.baseUrl,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const telemetry = attachPageTelemetry(page);

  const loginRes = await context.request.post("/api/admin/auth/login", {
    timeout: 35_000,
    data: {
      email: email || cfg.adminEmail,
      password: password || cfg.adminPassword,
    },
  });
  expect(loginRes.status(), `Admin login failed for ${email || cfg.adminEmail}`).toBe(200);

  return { context, page, telemetry };
}
