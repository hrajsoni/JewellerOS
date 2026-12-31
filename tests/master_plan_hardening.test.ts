import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  assertLaunchModuleEnabled,
  assertFeatureKeyLaunchFlag,
  getAllLaunchModuleFlags,
  isLaunchModuleEnabled,
  PILOT_DISABLED_MODULES,
} from "../src/lib/featureFlags";
import { checkFeatureAccess } from "../src/lib/entitlements/service";
import {
  STATUTORY_LIMITS,
  evaluateCashReceiptLimit,
  evaluatePanOrForm97Requirement,
  evaluateCashOutflowThreshold,
  extractCashPaymentTotal,
  sumCustomerSameDayCashInTx,
} from "../src/lib/compliance/indianTaxRules";
import { formatFySequenceNumber } from "../src/lib/accounting/sequenceService";
import {
  validateAndNormalizeInvoicePayload,
  InvoiceValidationError,
} from "../src/lib/invoicing/finalizeInvoiceService";
import { escapeCsvCell, serializeSafeCsv } from "../src/lib/security/csvSafe";
import { validateProductionSecrets } from "../src/lib/envValidation";
import { GET as getHealth } from "../src/app/api/health/route";
import { POST as postDemoRequest } from "../src/app/api/demo-request/route";
import { SHOWROOM_CHAPTERS } from "../src/components/landing/chapters/chapters.config";
import {
  CHAPTER_MEDIA_MAP,
  CHAPTER_MEDIA_ORDER,
  SCRUB_HERO,
} from "../src/components/landing/video/chapterMedia";

function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const previous = new Map<string, string | undefined>();
  for (const key of Object.keys(vars)) {
    previous.set(key, process.env[key]);
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }
  const restore = () => {
    for (const [key, val] of previous.entries()) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  };
  try {
    const res = fn();
    if (res && typeof (res as Promise<void>).then === "function") {
      return (res as Promise<void>).finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

test("F-01: pilot_retail launch mode gates specialized modules and permits core retail billing", async () => {
  await withEnv(
    {
      JEWELBILL_LAUNCH_MODE: "pilot_retail",
      JEWELBILL_FLAG_GIRVI: undefined,
      JEWELBILL_FLAG_KARIGAR: undefined,
      JEWELBILL_FLAG_WHOLESALE: undefined,
      JEWELBILL_FLAG_REPAIRS: undefined,
      JEWELBILL_FLAG_PAYROLL: undefined,
      JEWELBILL_FLAG_EINVOICE: undefined,
      JEWELBILL_FLAG_MULTI_BRANCH: undefined,
      JEWELBILL_FLAG_OFFLINE_SYNC: undefined,
    },
    async () => {
      for (const mod of PILOT_DISABLED_MODULES) {
        assert.equal(isLaunchModuleEnabled(mod), false, `Expected ${mod} disabled in pilot_retail`);
        const gate = assertLaunchModuleEnabled(mod);
        assert.equal(gate.allowed, false);
        assert.match(gate.reason || "", /Launch Gate F-01/);
      }
      assert.equal(isLaunchModuleEnabled("offline_sync"), true);

      const featureCheck = await checkFeatureAccess("biz-pilot-test", "module.girvi");
      assert.equal(featureCheck.allowed, false);
      assert.match(featureCheck.reason || "", /Launch Gate F-01/);

      assert.equal(assertFeatureKeyLaunchFlag("module.karigar").allowed, false);
      assert.equal(assertFeatureKeyLaunchFlag("module.pos").allowed, true);
    }
  );

  withEnv(
    {
      JEWELBILL_LAUNCH_MODE: "full",
      JEWELBILL_FLAG_GIRVI: undefined,
      JEWELBILL_FLAG_WHOLESALE: "false",
    },
    () => {
      const flags = getAllLaunchModuleFlags();
      assert.equal(flags.girvi, true);
      assert.equal(flags.karigar, true);
      assert.equal(flags.wholesale, false, "Explicit false flag must override full launch mode");
    }
  );
});

test("FIN-03: rejects Rs 1.00 subtotal, GST, metalValue, grandTotal, and roundOff tampering", () => {
  const validPayload = {
    customerName: "Asha Mehta",
    type: "RETAIL_GST",
    gstPercentage: 3,
    items: [
      {
        name: "22K Gold Chain",
        netWeight: 10,
        metalRate: 7000,
        metalValue: 70000,
        makingCharges: 5000,
        stoneValue: 0,
        itemSubtotal: 75000,
      },
    ],
    discountTotal: 0,
    taxableAmount: 75000,
    cgstAmount: 1125,
    sgstAmount: 1125,
    igstAmount: 0,
    roundOff: 0,
    grandTotal: 77250,
    payments: [{ method: "UPI", amount: 77250 }],
    totalPaid: 77250,
    balanceDue: 0,
  };

  // Control passes
  const normalized = validateAndNormalizeInvoicePayload(validPayload);
  assert.equal(normalized.grandTotal, 77250);

  // Reject Rs 1 grandTotal tamper (old tolerance was Rs 2)
  assert.throws(
    () =>
      validateAndNormalizeInvoicePayload({
        ...validPayload,
        grandTotal: 77249,
        payments: [{ method: "UPI", amount: 77249 }],
        totalPaid: 77249,
      }),
    (err: unknown) => err instanceof InvoiceValidationError && /Invoice total mismatch/i.test(err.message)
  );

  // Reject Rs 1 metalValue tamper
  assert.throws(
    () =>
      validateAndNormalizeInvoicePayload({
        ...validPayload,
        items: [{ ...validPayload.items[0], metalValue: 69999, itemSubtotal: 74999 }],
        taxableAmount: 74999,
        grandTotal: 77249,
        payments: [{ method: "UPI", amount: 77249 }],
        totalPaid: 77249,
      }),
    (err: unknown) => err instanceof InvoiceValidationError && /metalValue/i.test(err.message)
  );

  // Reject Rs 1.50 GST tamper
  assert.throws(
    () =>
      validateAndNormalizeInvoicePayload({
        ...validPayload,
        cgstAmount: 1124.25,
        sgstAmount: 1124.25,
        grandTotal: 77248.5,
        payments: [{ method: "UPI", amount: 77248.5 }],
        totalPaid: 77248.5,
      }),
    (err: unknown) => err instanceof InvoiceValidationError && /GST amount mismatch/i.test(err.message)
  );

  // Reject roundOff > Rs 1.00
  assert.throws(
    () =>
      validateAndNormalizeInvoicePayload({
        ...validPayload,
        roundOff: 1.5,
        grandTotal: 77251.5,
        payments: [{ method: "UPI", amount: 77251.5 }],
        totalPaid: 77251.5,
      }),
    (err: unknown) => err instanceof InvoiceValidationError && /roundOff/i.test(err.message)
  );
});

test("FIN-04: formatFySequenceNumber enforces CGST Rule 46(b) 16-character ceiling", () => {
  const ok = formatFySequenceNumber("JB", "26-27", 42);
  assert.equal(ok, "JB-26-27-0042");
  assert.ok(ok.length <= 16);

  assert.throws(
    () => formatFySequenceNumber("JEWELBILL", "2026-27", 12345),
    /GST Rule 46\(b\).*exceeds 16 characters/
  );
});

test("LAW-01 / LAW-02 / LAW-03: enforces Income-tax Act 2025 Sec 186/451, Rule 159/Form 97, and Sec 36(4)", async () => {
  assert.equal(STATUTORY_LIMITS.CASH_RECEIPT_CEILING_INR, 200000);
  assert.equal(STATUTORY_LIMITS.PAN_RULE159_THRESHOLD_INR, 200000);
  assert.equal(STATUTORY_LIMITS.CASH_EXPENSE_SECTION_36_4_INR, 10000);

  // Split cash payment totaling exactly ₹2,00,000 is blocked
  const cashSum = extractCashPaymentTotal([
    { method: "CASH", amount: 120000 },
    { method: "CASH", amount: 80000 },
    { method: "UPI", amount: 5000 },
  ]);
  assert.equal(cashSum, 200000);
  const blockSplit = evaluateCashReceiptLimit({ cashOnThisInvoice: cashSum, priorSameDayCashForCustomer: 0 });
  assert.equal(blockSplit.allowed, false);
  assert.match(blockSplit.reason || "", /Section 186/);

  // Prior same-day cash + new cash >= ₹2,00,000 is blocked
  const mockTx = {
    invoice: {
      findMany: async () => [{ payments: [{ method: "CASH", amount: 150000 }] }],
    },
  };
  const priorSameDay = await sumCustomerSameDayCashInTx(mockTx, {
    businessId: "biz-1",
    customerId: "cust-1",
    invoiceDate: new Date("2026-12-31T08:00:00.000Z"),
  });
  assert.equal(priorSameDay, 150000);
  const blockCombined = evaluateCashReceiptLimit({
    cashOnThisInvoice: 50000,
    priorSameDayCashForCustomer: priorSameDay,
  });
  assert.equal(blockCombined.allowed, false);

  // Below ₹2,00,000 combined is allowed
  const okCombined = evaluateCashReceiptLimit({
    cashOnThisInvoice: 49999,
    priorSameDayCashForCustomer: priorSameDay,
  });
  assert.equal(okCombined.allowed, true);

  // Rule 159 / Form 97 above ₹2,00,000
  const missingPan = evaluatePanOrForm97Requirement({ grandTotal: 250000 });
  assert.equal(missingPan.required, true);
  assert.equal(missingPan.satisfied, false);
  assert.match(missingPan.reason || "", /Rule 159/);

  const invalidPan = evaluatePanOrForm97Requirement({ grandTotal: 250000, customerPan: "BADPAN12" });
  assert.equal(invalidPan.satisfied, false);

  const validPan = evaluatePanOrForm97Requirement({ grandTotal: 250000, customerPan: "ABCDE1234F" });
  assert.equal(validPan.satisfied, true);

  const form97Ok = evaluatePanOrForm97Requirement({
    grandTotal: 250000,
    form97Submitted: true,
    form97Reference: "F97-2026-009",
  });
  assert.equal(form97Ok.satisfied, true);

  // Section 36(4) cash outflow & PMLA ₹10L detection
  assert.equal(evaluateCashOutflowThreshold({ paymentMode: "CASH", amount: 9500 }).exceedsSection36_4, false);
  const sec36 = evaluateCashOutflowThreshold({ paymentMode: "CASH", amount: 15000 });
  assert.equal(sec36.exceedsSection36_4, true);
  assert.equal(sec36.exceedsPmla, false);
  assert.match(sec36.warningMessage || "", /Section 36\(4\)/);

  const pmla = evaluateCashOutflowThreshold({ paymentMode: "CASH", amount: 1000000 });
  assert.equal(pmla.exceedsSection36_4, true);
  assert.equal(pmla.exceedsPmla, true);
  assert.match(pmla.warningMessage || "", /PMLA/);
});

test("SEC-08 & F-04: neutralizes spreadsheet CSV formulas and rejects weak/dev secrets", () => {
  assert.equal(escapeCsvCell("=CMD|'/C calc'!A0"), `"'=CMD|'/C calc'!A0"`);
  assert.equal(escapeCsvCell("+SUM(A1:A2)"), `"'+SUM(A1:A2)"`);
  assert.equal(escapeCsvCell("-100"), `"'-100"`);
  assert.equal(escapeCsvCell("@HYPERLINK"), `"'@HYPERLINK"`);
  assert.equal(escapeCsvCell('Gold "22K"'), '"Gold ""22K"""');
  const csv = serializeSafeCsv(["Name", "Formula"], [["Normal Ring", "=1+1"]]);
  assert.equal(csv, `"Name","Formula"\r\n"Normal Ring","'=1+1"`);

  const weakRes = validateProductionSecrets({
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@host/db",
    SESSION_SECRET: "dev_local_merchant_session_secret_at_least_32_characters_for_hmac_safety",
    ADMIN_SESSION_SECRET: "",
  } as unknown as NodeJS.ProcessEnv);
  assert.equal(weakRes.valid, false);
  assert.deepEqual(weakRes.missing, ["ADMIN_SESSION_SECRET"]);
  assert.deepEqual(weakRes.weak, ["SESSION_SECRET"]);

  const strongRes = validateProductionSecrets({
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@host/db",
    SESSION_SECRET: "a".repeat(48),
    ADMIN_SESSION_SECRET: "b".repeat(48),
  } as unknown as NodeJS.ProcessEnv);
  assert.equal(strongRes.valid, true);
});

test("ENG-07: /api/health hides telemetry and systemMetrics unless inspector token is provided", async () => {
  await withEnv({ HEALTH_METRICS_TOKEN: "test-health-secret-token" }, async () => {
    const publicRes = await getHealth(new Request("http://localhost:3000/api/health"));
    const publicBody = await publicRes.json();
    assert.equal(publicBody.telemetry, undefined);
    assert.equal(publicBody.systemMetrics, undefined);
    assert.equal(publicBody.queues, undefined);

    const authRes = await getHealth(
      new Request("http://localhost:3000/api/health", {
        headers: { "x-health-token": "test-health-secret-token" },
      })
    );
    const authBody = await authRes.json();
    assert.ok(authBody.systemMetrics && typeof authBody.systemMetrics.uptimeSeconds === "number");
    assert.ok(authBody.telemetry !== undefined);
    assert.ok(authBody.queues !== undefined);
  });
});

test("Landing Blueprint: enforces 7 showroom chapters, -Z camera order, claim guardrails, and demo request validation", async () => {
  assert.equal(SHOWROOM_CHAPTERS.length, 7);
  let prevZ = Infinity;
  for (const ch of SHOWROOM_CHAPTERS) {
    const z = ch.camera.position[2];
    assert.ok(z < prevZ, `Expected monotonically deeper -Z camera for ${ch.id}, got ${z} >= ${prevZ}`);
    prevZ = z;
  }

  const combinedCopy = SHOWROOM_CHAPTERS.map((c) => `${c.title} ${c.subtitle} ${c.chips.map((x) => x.label).join(" ")}`).join(" ");
  assert.doesNotMatch(combinedCopy, /100% GST compliant/i);
  assert.doesNotMatch(combinedCopy, /staff cannot see accounts/i);
  assert.doesNotMatch(combinedCopy, /zero stock loss/i);
  assert.doesNotMatch(combinedCopy, /complete double-entry ledger/i);

  const badRes = await postDemoRequest(
    new Request("http://localhost:3000/api/demo-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "A",
        shopName: "Test Shop",
        city: "Jaipur",
        whatsapp: "12345",
        shopSize: "single_counter",
      }),
    })
  );
  assert.equal(badRes.status, 400);

  const botRes = await postDemoRequest(
    new Request("http://localhost:3000/api/demo-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bot",
        shopName: "Spam",
        city: "Delhi",
        whatsapp: "9829000000",
        shopSize: "single_counter",
        website: "https://spam.example.com",
      }),
    })
  );
  assert.equal(botRes.status, 200);
  const botBody = await botRes.json();
  assert.equal(botBody.success, true);

  // Scroll-synced landing video & poster media verification
  assert.equal(SCRUB_HERO, false);
  assert.equal(CHAPTER_MEDIA_ORDER.length, 7);
  for (const id of CHAPTER_MEDIA_ORDER) {
    const media = CHAPTER_MEDIA_MAP[id];
    assert.ok(media, `Expected media entry for ${id}`);
    const posterAbs = path.join(process.cwd(), "public", media.posterSrc.replace(/^\//, ""));
    assert.ok(fs.existsSync(posterAbs), `Expected poster file at ${posterAbs}`);
    if (media.videoSrc) {
      const videoAbs = path.join(process.cwd(), "public", media.videoSrc.replace(/^\//, ""));
      assert.ok(fs.existsSync(videoAbs), `Expected video file at ${videoAbs}`);
    }
  }
});

