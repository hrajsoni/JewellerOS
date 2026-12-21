import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  signUserSession,
  requireBranchScope,
  getSessionPermissions,
} from "../src/lib/authSessionHelper";
import { ROLE_PERMISSIONS, hasPermission } from "../src/modules/auth/permissions";
import {
  redactSettingsForPermissions,
  redactStockItemForPermissions,
  redactRawStockForPermissions,
} from "../src/lib/prismaMappers";
import { getDefaultShowroomSettings } from "../src/modules/settings/store";
import { mergeWithCustomizationDefaults } from "../src/modules/settings/customization";

import { GET as staffGet } from "../src/app/api/staff/route";
import { GET as accountsGet } from "../src/app/api/accounts/route";
import { GET as purchasesGet } from "../src/app/api/purchases/route";
import { GET as suppliersGet } from "../src/app/api/suppliers/route";
import { GET as karigarGet } from "../src/app/api/karigar/route";
import { GET as girviGet } from "../src/app/api/girvi/route";
import { GET as wholesaleGet, POST as wholesalePost, PATCH as wholesalePatch } from "../src/app/api/wholesale/route";
import {
  GET as repairsGet,
  POST as repairsPost,
  PATCH as repairsPatch,
} from "../src/app/api/repairs/route";
import { GET as bootstrapGet } from "../src/app/api/bootstrap/route";
import { GET as stockGet, POST as stockPost } from "../src/app/api/stock/route";
import { GET as invoicesGet, POST as invoicesPost } from "../src/app/api/invoices/route";
import { GET as searchGet } from "../src/app/api/products/search/route";
import { POST as outboxPost } from "../src/app/api/sync/outbox/route";

describe("Gate A1: Security Lockdown, RBAC, Cost Redaction & Branch Isolation", () => {
  const bizId = "qa_a1_sec_biz";
  const branchA = "branch-jaipur-main";
  const branchB = "branch-udaipur-sub";

  const salesToken = signUserSession({
    businessId: bizId,
    branchId: branchA,
    branchName: "Jaipur Main",
    role: "SALESPERSON",
    fullName: "Salesperson A",
  });

  const accountantToken = signUserSession({
    businessId: bizId,
    role: "ACCOUNTANT",
    fullName: "Accountant A",
  });

  const karigarToken = signUserSession({
    businessId: bizId,
    role: "KARIGAR_MANAGER",
    fullName: "Karigar Manager",
  });

  it("blocks SALESPERSON (403) from all sensitive GET routes: staff, accounts, purchases, suppliers, karigar, girvi, wholesale", async () => {
    const authHeaders = { Authorization: `Bearer ${salesToken}` };

    const checks: Array<[string, Promise<Response>]> = [
      ["GET /api/staff", staffGet(new Request("http://localhost/api/staff", { headers: authHeaders }))],
      ["GET /api/accounts", accountsGet(new Request("http://localhost/api/accounts", { headers: authHeaders }))],
      ["GET /api/purchases", purchasesGet(new Request("http://localhost/api/purchases", { headers: authHeaders }))],
      ["GET /api/suppliers", suppliersGet(new Request("http://localhost/api/suppliers", { headers: authHeaders }))],
      ["GET /api/karigar", karigarGet(new Request("http://localhost/api/karigar", { headers: authHeaders }))],
      ["GET /api/girvi", girviGet(new Request("http://localhost/api/girvi", { headers: authHeaders }))],
      ["GET /api/wholesale", wholesaleGet(new Request("http://localhost/api/wholesale", { headers: authHeaders }))],
    ];

    for (const [label, resPromise] of checks) {
      const res = await resPromise;
      assert.equal(res.status, 403, `${label} must return 403 for SALESPERSON`);
    }
  });

  it("enforces MANAGE_REPAIRS & wholesale mutation permissions strictly across roles", async () => {
    assert.equal(hasPermission("OWNER", "MANAGE_REPAIRS"), true);
    assert.equal(hasPermission("MANAGER", "MANAGE_REPAIRS"), true);
    assert.equal(hasPermission("KARIGAR_MANAGER", "MANAGE_REPAIRS"), true);
    assert.equal(hasPermission("SALESPERSON", "MANAGE_REPAIRS"), false);
    assert.equal(hasPermission("ACCOUNTANT", "MANAGE_REPAIRS"), false);

    // SALESPERSON blocked from wholesale mutations & repair PATCH overrides (403)
    const wsRes = await wholesalePost(
      new Request("http://localhost/api/wholesale", {
        method: "POST",
        headers: { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add_partner", payload: { businessName: "Rogue" } }),
      })
    );
    assert.equal(wsRes.status, 403);

    const wsPatchRes = await wholesalePatch(
      new Request("http://localhost/api/wholesale", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ memoId: "memo-1", action: "return_items" }),
      })
    );
    assert.equal(wsPatchRes.status, 403);

    const repPatchRes = await repairsPatch(
      new Request("http://localhost/api/repairs", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: "rep-1", status: "delivered", finalCharges: 0 }),
      })
    );
    assert.equal(repPatchRes.status, 403);

    // ACCOUNTANT blocked from GET / POST /api/repairs (403)
    const acctRepGet = await repairsGet(
      new Request("http://localhost/api/repairs", {
        headers: { Authorization: `Bearer ${accountantToken}` },
      })
    );
    assert.equal(acctRepGet.status, 403);

    const acctRepPost = await repairsPost(
      new Request("http://localhost/api/repairs", {
        method: "POST",
        headers: { Authorization: `Bearer ${accountantToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_repair", payload: { customerName: "Test" } }),
      })
    );
    assert.equal(acctRepPost.status, 403);

    // KARIGAR_MANAGER & ACCOUNTANT blocked from POST /api/sync/outbox (403)
    const karigarOutbox = await outboxPost(
      new Request("http://localhost/api/sync/outbox", {
        method: "POST",
        headers: { Authorization: `Bearer ${karigarToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ mutations: [{ idempotencyKey: "k1", payload: {} }] }),
      })
    );
    assert.equal(karigarOutbox.status, 403);
  });

  it("rejects cross-branch requests (403) for branch-assigned staff across branch-scoped endpoints", async () => {
    const reqHeaders = { Authorization: `Bearer ${salesToken}`, "Content-Type": "application/json" };

    // Unit check on requireBranchScope
    await assert.rejects(
      () =>
        requireBranchScope(
          new Request(`http://localhost/api/stock?branchId=${branchB}`),
          { businessId: bizId, branchId: branchA, role: "SALESPERSON" }
        ),
      /Cross-branch access forbidden/
    );

    const effective = await requireBranchScope(
      new Request("http://localhost/api/stock"),
      { businessId: bizId, branchId: branchA, role: "SALESPERSON" }
    );
    assert.equal(effective, branchA);

    // Route-level 403 before DB touch on cross-branch query/body
    const bootstrapCross = await bootstrapGet(
      new Request(`http://localhost/api/bootstrap?branchId=${branchB}`, { headers: reqHeaders })
    );
    assert.equal(bootstrapCross.status, 403);

    const stockCross = await stockGet(
      new Request(`http://localhost/api/stock?branchId=${branchB}`, { headers: reqHeaders })
    );
    assert.equal(stockCross.status, 403);

    const invGetCross = await invoicesGet(
      new Request(`http://localhost/api/invoices?branchId=${branchB}`, { headers: reqHeaders })
    );
    assert.equal(invGetCross.status, 403);

    const invPostCross = await invoicesPost(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        headers: reqHeaders,
        body: JSON.stringify({
          branchId: branchB,
          customerName: "Walk-in",
          items: [{ description: "Ring", grossWeight: 5, netWeight: 5, itemSubtotal: 70000 }],
          grandTotal: 72100,
        }),
      })
    );
    assert.equal(invPostCross.status, 403);

    const searchCross = await searchGet(
      new Request(`http://localhost/api/products/search?branchId=${branchB}`, { headers: reqHeaders })
    );
    assert.equal(searchCross.status, 403);

    const stockPostCross = await stockPost(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${signUserSession({
            businessId: bizId,
            branchId: branchA,
            role: "INVENTORY_CLERK",
          })}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ branchId: branchB, barcode: "B1", sku: "S1", title: "Ring", grossWeight: 5, netWeight: 5 }),
      })
    );
    assert.equal(stockPostCross.status, 403);
  });

  it("redacts acquisitionCost, supplier attribution, and secretCostCipher for unprivileged roles while preserving OWNER visibility", () => {
    const salesPerms = ROLE_PERMISSIONS.SALESPERSON;
    const ownerPerms = ROLE_PERMISSIONS.OWNER;
    const clerkPerms = ROLE_PERMISSIONS.INVENTORY_CLERK;
    const karigarPerms = ROLE_PERMISSIONS.KARIGAR_MANAGER;

    const baseSettings = getDefaultShowroomSettings(bizId);
    baseSettings.barcodeConfig.secretCostCipher = "ROYALJPRYX";

    const salesSettings = redactSettingsForPermissions(baseSettings, salesPerms);
    const karigarSettings = redactSettingsForPermissions(baseSettings, karigarPerms);
    const clerkSettings = redactSettingsForPermissions(baseSettings, clerkPerms);
    const ownerSettings = redactSettingsForPermissions(baseSettings, ownerPerms);

    assert.equal(salesSettings.barcodeConfig.secretCostCipher, undefined);
    assert.equal(karigarSettings.barcodeConfig.secretCostCipher, undefined);
    assert.equal(clerkSettings.barcodeConfig.secretCostCipher, "ROYALJPRYX");
    assert.equal(ownerSettings.barcodeConfig.secretCostCipher, "ROYALJPRYX");

    const mappedStock = {
      id: "stk-1",
      sku: "RNG-1",
      barcode: "JB-001",
      name: "22K Gold Ring",
      category: "Rings" as const,
      metal: "gold" as const,
      purity: "22K" as const,
      purityDisplay: "22K",
      grossWeight: 10,
      stoneWeight: 0,
      otherDeductions: 0,
      netWeight: 10,
      fineWeight: 9.167,
      stockMode: "single" as const,
      hsnCode: "7113",
      acquisitionCost: 112500,
      defaultMakingType: "percentage" as const,
      defaultMakingValue: 18,
      trayLocation: "Tray 1",
      supplierName: "Kalyan Bullion Pvt Ltd",
      localSourceJeweller: "Sarafa Wholesale",
      status: "in_showcase" as const,
      dateAdded: "2026-12-21T00:00:00.000Z",
    };

    const salesStock = redactStockItemForPermissions(mappedStock, salesPerms);
    assert.equal(salesStock.acquisitionCost, 0);
    assert.equal(salesStock.supplierName, undefined);
    assert.equal(salesStock.localSourceJeweller, undefined);

    const ownerStock = redactStockItemForPermissions(mappedStock, ownerPerms);
    assert.equal(ownerStock.acquisitionCost, 112500);
    assert.equal(ownerStock.supplierName, "Kalyan Bullion Pvt Ltd");

    const rawStock = redactRawStockForPermissions(
      { id: "stk-1", title: "Ring", acquisitionCost: "112500.00", supplierId: "sup-1", supplier: { name: "Kalyan" } },
      getSessionPermissions({ businessId: bizId, role: "SALESPERSON" })
    );
    assert.equal(rawStock.acquisitionCost, null);
    assert.equal("supplierId" in rawStock, false);
    assert.equal("supplier" in rawStock, false);
  });

  it("merges partial PATCH settings customization without resetting sibling studio configs", () => {
    const existing = getDefaultShowroomSettings(bizId);
    existing.printConfig.headerBadgeText = "CUSTOM TAX BILL";
    existing.barcodeConfig.secretCostCipher = "JAIPURGOLD";
    if (existing.experienceConfig) {
      existing.experienceConfig.defaultThemeId = "emerald";
    }

    const afterPartialUpdate = mergeWithCustomizationDefaults(existing, {
      brandLogoConfig: {
        mode: existing.brandLogoConfig?.mode ?? "auto_crest",
        frameShape: existing.brandLogoConfig?.frameShape ?? "shield",
        fontStyle: existing.brandLogoConfig?.fontStyle ?? "royal_serif",
        presetPack: existing.brandLogoConfig?.presetPack ?? "royal_heritage",
        ...(existing.brandLogoConfig || {}),
        iconId: "lotus",
        accentColor: "#991122",
      },
    });

    assert.equal(afterPartialUpdate.brandLogoConfig?.iconId, "lotus");
    assert.equal(afterPartialUpdate.printConfig.headerBadgeText, "CUSTOM TAX BILL");
    assert.equal(afterPartialUpdate.barcodeConfig.secretCostCipher, "JAIPURGOLD");
    assert.equal(afterPartialUpdate.experienceConfig?.defaultThemeId, "emerald");
  });
});
