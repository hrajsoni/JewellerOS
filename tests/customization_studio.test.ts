import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeSecretCostCipher,
  buildUpiPaymentUri,
  encodeSettingsEnvelope,
  decodeSettingsEnvelope,
  mergeWithCustomizationDefaults,
} from "../src/modules/settings/customization";
import { getDefaultShowroomSettings } from "../src/modules/settings/store";
import { calculateTagLayout } from "../src/lib/barcode/thermalTags";
import { generateQrSvg } from "../src/lib/barcode/code128";

test("encodeSecretCostCipher maps 1..9 and 0 using 10-letter cipher", () => {
  assert.equal(encodeSecretCostCipher(2450, "GOLDMARKET"), "ODMT");
  assert.equal(encodeSecretCostCipher(109, "GOLDMARKET"), "GTE");
  assert.equal(encodeSecretCostCipher(500, "SHORT"), "500");
});

test("buildUpiPaymentUri builds valid UPI deep link", () => {
  const uri = buildUpiPaymentUri("sandhya@hdfcbank", "Sandhya Jewellers", 12500.5, "INV-1001");
  assert.ok(uri.startsWith("upi://pay?"));
  assert.ok(uri.includes("pa=sandhya%40hdfcbank"));
  assert.ok(uri.includes("am=12500.50"));
  assert.ok(uri.includes("cu=INR"));
});

test("settings envelope round-trips Logo, Flexible Bill, Tag, and Experience configs", () => {
  const def = getDefaultShowroomSettings("biz-1");
  const customized = {
    ...def,
    brandLogoConfig: {
      ...def.brandLogoConfig!,
      iconId: "crown" as const,
      frameShape: "octagon" as const,
      accentColor: "#B76E79",
      uploadedLogoDataUrl: "javascript:alert(1)",
    },
    printConfig: {
      ...def.printConfig,
      templateId: "modern_minimal" as const,
      bilingualMode: true,
      showStoneWeightColumn: true,
      showGrossWeightColumn: false,
      customFields: [
        { id: "cf-1", label: "Salesperson", value: "Rajesh", placement: "customer" as const },
      ],
    },
    barcodeConfig: {
      ...def.barcodeConfig,
      tagShapePreset: "box_60x40" as const,
      tagLayoutMode: "qr_smart" as const,
      showSecretCostCode: true,
      secretCostCipher: "SILVERKING",
    },
  };

  const encoded = encodeSettingsEnvelope(customized);
  assert.ok(encoded.startsWith("JBCUST1:"));
  const decoded = decodeSettingsEnvelope(encoded);
  const merged = mergeWithCustomizationDefaults(def, decoded);

  assert.equal(merged.brandLogoConfig?.iconId, "crown");
  assert.equal(merged.brandLogoConfig?.frameShape, "octagon");
  assert.equal(merged.brandLogoConfig?.uploadedLogoDataUrl, undefined); // unsafe scheme stripped
  assert.equal(merged.printConfig.templateId, "modern_minimal");
  assert.equal(merged.printConfig.bilingualMode, true);
  assert.equal(merged.printConfig.showStoneWeightColumn, true);
  assert.equal(merged.printConfig.showGrossWeightColumn, false);
  assert.equal(merged.printConfig.customFields?.[0]?.label, "Salesperson");
  assert.equal(merged.barcodeConfig.tagShapePreset, "box_60x40");
  assert.equal(merged.barcodeConfig.tagLayoutMode, "qr_smart");
  assert.equal(merged.barcodeConfig.secretCostCipher, "SILVERKING");
});

test("box_60x40 thermal tag preset and QR code generator work cleanly", async () => {
  const layout = calculateTagLayout("box_60x40");
  assert.equal(layout.dimensionsMm.width, 60);
  assert.equal(layout.dimensionsMm.height, 40);
  const qr = await generateQrSvg("upi://pay?pa=sandhya@hdfcbank&cu=INR");
  assert.ok(qr.includes("<svg"));
});
