import { test, expect } from "@playwright/test";
import { getQaConfig } from "../config/env";
import { PERSONA_ROUTE_MATRIX } from "../personas/permissionMatrix";
import { createMerchantSessionContext } from "../utils/sessionHelper";

test.describe("AUTH-003: Multi-Role RBAC Personas & Staff Switcher Security [workflows]", () => {
  test("Disabled employee cannot log in via PIN endpoint or UI", async ({ request }) => {
    const cfg = getQaConfig();
    const res = await request.post("/api/auth/login", {
      data: {
        emailOrPhone: "disabled.a@jewelbill.qa",
        pin: cfg.testPin,
      },
    });
    expect([401, 403]).toContain(res.status());
  });

  test("Staff Switcher never leaks plaintext PINs and requires PIN before role change", async ({ browser }) => {
    const salesBundle = await createMerchantSessionContext(browser, "sales.a@jewelbill.qa");
    const { context, page, telemetry } = salesBundle;

    try {
      await page.goto("/");
      await expect(page.getByText(/QA Golden Crown Jewellers/i).first()).toBeVisible();

      // Open Role Switcher modal via Sidebar user card
      await page.getByRole("button", { name: /Sunil Sales/i }).first().click();
      await expect(page.locator('[role="dialog"]')).toBeVisible();

      // Assert no plaintext PIN string is rendered anywhere in Staff Switcher
      const modalText = await page.locator('[role="dialog"]').innerText();
      expect(modalText).not.toMatch(/PIN:\s*\d{4,}/i);
      expect(modalText).toContain("Requires PIN to switch");

      // Click Owner row -> must transition to PIN entry rather than switching directly
      await page.locator('[role="dialog"]').getByRole("button", { name: /Aarav Soni/i }).click();
      await expect(page.locator('[role="dialog"] input[type="password"]')).toBeVisible();

      telemetry.assertClean();
    } finally {
      await context.close();
    }
  });

  for (const persona of PERSONA_ROUTE_MATRIX.filter((p) =>
    ["OWNER", "ACCOUNTANT", "SALESPERSON", "INVENTORY_CLERK", "KARIGAR_MANAGER"].includes(p.role)
  )) {
    const emailMap: Record<string, string> = {
      OWNER: "owner.a@jewelbill.qa",
      ACCOUNTANT: "accountant.a@jewelbill.qa",
      SALESPERSON: "sales.a@jewelbill.qa",
      INVENTORY_CLERK: "clerk.a@jewelbill.qa",
      KARIGAR_MANAGER: "karigarmgr.a@jewelbill.qa",
    };

    test(`Persona ${persona.role} enforces UI sidebar locks and confidential financial masking`, async ({ browser }) => {
      const { context, page, telemetry } = await createMerchantSessionContext(
        browser,
        emailMap[persona.role]
      );

      try {
        await page.goto("/");
        await expect(page.getByText(/QA Golden Crown Jewellers/i).first()).toBeVisible();

        if (!persona.canViewOwnerReports) {
          // Front-counter & clerk views must show restricted terminal instead of owner profit margins
          await expect(page.getByText(/Front-Counter Billing Terminal/i)).toBeVisible();
        } else {
          await expect(page.getByText(/Today's Sales Turnover/i)).toBeVisible();
        }

        // Check sidebar item titles for restricted routes
        for (const restrictedHref of persona.restrictedRoutes.slice(0, 3)) {
          const hrefNameMap: Record<string, string> = {
            "/girvi": "Girvi Loans",
            "/karigar": "Karigar",
            "/purchases": "Purchases",
            "/wholesale": "Wholesale",
            "/accounts": "Accounts",
            "/staff": "Staff & Payroll",
            "/reports": "Reports",
          };
          const label = hrefNameMap[restrictedHref];
          if (!label) continue;
          const navBtn = page.locator("aside nav button", { hasText: label }).first();
          if (await navBtn.count()) {
            const titleAttr = await navBtn.getAttribute("title");
            expect(titleAttr || "").toMatch(/Switch staff profile|Upgrade plan/i);
          }
        }

        telemetry.assertClean();
      } finally {
        await context.close();
      }
    });
  }
});
