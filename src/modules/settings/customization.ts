import {
  ShowroomMasterSettings,
  BrandLogoConfig,
  BrandPresetPack,
  InvoicePrintConfig,
  BarcodeLabelConfig,
  ShowroomExperienceConfig,
  BillCustomField,
} from "./types";

const CUST_ENVELOPE_PREFIX = "JBCUST1:";
const MAX_CUSTOM_DATA_URL_LEN = 220_000;

export const BRAND_PRESET_PACKS: ReadonlyArray<{
  id: BrandPresetPack;
  title: string;
  subtitle: string;
  logo: Omit<BrandLogoConfig, "uploadedLogoDataUrl">;
  billTemplateId: NonNullable<InvoicePrintConfig["templateId"]>;
  headerAlignment: NonNullable<InvoicePrintConfig["headerAlignment"]>;
}> = [
  {
    id: "royal_heritage",
    title: "Royal Heritage",
    subtitle: "Chiseled serif crest, classic bordered tax bill",
    logo: {
      mode: "auto_crest",
      iconId: "crown",
      frameShape: "shield",
      fontStyle: "royal_serif",
      accentColor: "#B67B14",
      presetPack: "royal_heritage",
      monochromeThermal: false,
    },
    billTemplateId: "classic_heritage",
    headerAlignment: "center",
  },
  {
    id: "modern_minimal",
    title: "Modern Minimal",
    subtitle: "Clean diamond mark, crisp left-aligned luxury invoice",
    logo: {
      mode: "auto_crest",
      iconId: "diamond",
      frameShape: "circle",
      fontStyle: "modern_sans",
      accentColor: "#181A1F",
      presetPack: "modern_minimal",
      monochromeThermal: false,
    },
    billTemplateId: "modern_minimal",
    headerAlignment: "split",
  },
  {
    id: "temple_gold",
    title: "South Temple",
    subtitle: "Lotus emblem, ornate frame, full weight ledger sheet",
    logo: {
      mode: "auto_crest",
      iconId: "lotus",
      frameShape: "octagon",
      fontStyle: "heritage_bold",
      accentColor: "#B76E79",
      presetPack: "temple_gold",
      monochromeThermal: false,
    },
    billTemplateId: "detailed_ledger",
    headerAlignment: "center",
  },
  {
    id: "sarafa_bullion",
    title: "Sarafa Bullion",
    subtitle: "Precision scales seal, fast counter & bullion ledger",
    logo: {
      mode: "auto_crest",
      iconId: "scale",
      frameShape: "square",
      fontStyle: "condensed",
      accentColor: "#138650",
      presetPack: "sarafa_bullion",
      monochromeThermal: false,
    },
    billTemplateId: "counter_thermal",
    headerAlignment: "split",
  },
];

export function getDefaultBrandLogoConfig(): BrandLogoConfig {
  return {
    mode: "auto_crest",
    iconId: "diamond",
    frameShape: "shield",
    fontStyle: "royal_serif",
    accentColor: "#B67B14",
    presetPack: "royal_heritage",
    monochromeThermal: false,
  };
}

export function getDefaultExperienceConfig(): ShowroomExperienceConfig {
  return {
    rateDisplayUnit: "per_10g",
    customPurityLabels: {
      "24K": "24K (999)",
      "22K": "22K 916",
      "18K": "18K (750)",
      "14K": "14K (585)",
    },
    whatsAppConfig: {
      includeItemizedWeights: true,
      includeMakingBreakdown: true,
      storeMapsLink: "",
      googleReviewLink: "",
      festiveBannerText: "",
    },
    reminderTemplates: {
      udharDue:
        "Namaste {customerName}, gentle reminder from {shopName} regarding your pending balance of {amount}. Thank you!",
      girviInterest:
        "Namaste {customerName}, your Girvi pledge #{ticketNo} interest update is ready at {shopName}.",
      repairReady:
        "Namaste {customerName}, your ornament ({itemName}) is ready for pickup at {shopName}!",
    },
    defaultThemeId: "light",
    pinnedQuickActions: ["pos", "inventory", "customers", "girvi", "karigar"],
  };
}

export function getExtendedPrintDefaults(): Partial<InvoicePrintConfig> {
  return {
    templateId: "classic_heritage",
    headerAlignment: "split",
    headerBadgeText: "TAX INVOICE",
    customHeaderNote: "Govt. Approved BIS Hallmarked Jewellery & Bullion",
    customFooterNote: "Thank you for your patronage!",
    signatureLabel: "Authorized Signatory",
    bilingualMode: false,
    showWatermark: false,
    showUpiQr: true,
    showBankDetails: true,
    showDeclaration: true,
    showTagline: false,
    showGstin: true,
    showBisLicense: false,
    showCustomerPhone: true,
    showCustomerCity: true,
    showCustomerGstin: true,
    showPurityColumn: true,
    showGrossWeightColumn: true,
    showStoneWeightColumn: false,
    showNetWeightColumn: true,
    showWastageColumn: false,
    showRateColumn: true,
    showMakingColumn: true,
    showHsnColumn: true,
    customFields: [],
    estimatePrefix: "EST-2026-",
    girviPrefix: "GRV-2026-",
    creditNotePrefix: "CN-2026-",
    roundingRule: "nearest_1",
  };
}

export function getExtendedBarcodeDefaults(): Partial<BarcodeLabelConfig> {
  return {
    tagShapePreset: "butterfly_50x25",
    tagLayoutMode: "barcode_standard",
    leftWingFields: ["shopName", "sku", "barcode", "purity", "hsn"],
    rightWingFields: ["grossWeight", "stoneWeight", "netWeight", "making", "huid"],
    showShopLogoOnTag: false,
    showSecretCostCode: false,
    secretCostCipher: "GOLDMARKET",
  };
}

/**
 * Encodes a numeric cost/value using a 10-letter showroom secret cipher
 * where characters at index 0..8 represent digits 1..9 and index 9 represents 0.
 * Example: cipher "GOLDMARKET" -> 1=G, 2=O, 3=L, 4=D, 5=M, 6=A, 7=R, 8=K, 9=E, 0=T.
 */
export function encodeSecretCostCipher(amount: number, cipher: string = "GOLDMARKET"): string {
  const cleanAmount = Math.max(0, Math.round(amount));
  const letters = cipher
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  if (letters.length < 10) {
    return String(cleanAmount);
  }
  const mapDigits = letters.slice(0, 10); // 1..9 then 0 at index 9
  return String(cleanAmount)
    .split("")
    .map((ch) => {
      const digit = Number(ch);
      if (Number.isNaN(digit)) return ch;
      const idx = digit === 0 ? 9 : digit - 1;
      return mapDigits[idx] ?? ch;
    })
    .join("");
}

export function buildUpiPaymentUri(
  vpa: string,
  payeeName: string,
  amount: number,
  note?: string
): string {
  const trimmedVpa = vpa.trim();
  if (!trimmedVpa) return "";
  const params = new URLSearchParams({
    pa: trimmedVpa,
    pn: (payeeName || "Jewellery Showroom").trim().slice(0, 48),
    cu: "INR",
  });
  if (amount > 0) {
    params.set("am", amount.toFixed(2));
  }
  if (note && note.trim()) {
    params.set("tn", note.trim().slice(0, 50));
  }
  return `upi://pay?${params.toString()}`;
}

function sanitizeImageDataUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_CUSTOM_DATA_URL_LEN) return undefined;
  if (
    trimmed.startsWith("data:image/png;base64,") ||
    trimmed.startsWith("data:image/jpeg;base64,") ||
    trimmed.startsWith("data:image/webp;base64,") ||
    trimmed.startsWith("data:image/svg+xml") ||
    trimmed.startsWith("https://")
  ) {
    return trimmed;
  }
  return undefined;
}

function sanitizeCustomFields(fields: unknown): BillCustomField[] {
  if (!Array.isArray(fields)) return [];
  return fields
    .slice(0, 12)
    .map((f: any, idx) => ({
      id: typeof f?.id === "string" && f.id.trim() ? f.id.trim().slice(0, 40) : `cf-${idx + 1}`,
      label: String(f?.label ?? "").trim().slice(0, 48),
      value: String(f?.value ?? "").trim().slice(0, 120),
      placement:
        f?.placement === "header" || f?.placement === "footer" ? f.placement : ("customer" as const),
    }))
    .filter((f) => f.label.length > 0 || f.value.length > 0);
}

export function sanitizeSettingsForPersistence(
  settings: Partial<ShowroomMasterSettings>
): {
  brandLogoConfig: BrandLogoConfig;
  printConfig: InvoicePrintConfig;
  barcodeConfig: BarcodeLabelConfig;
  experienceConfig: ShowroomExperienceConfig;
} {
  const defLogo = getDefaultBrandLogoConfig();
  const rawLogo = settings.brandLogoConfig;
  const brandLogoConfig: BrandLogoConfig = {
    mode: rawLogo?.mode === "uploaded" ? "uploaded" : "auto_crest",
    iconId: rawLogo?.iconId ?? defLogo.iconId,
    frameShape: rawLogo?.frameShape ?? defLogo.frameShape,
    fontStyle: rawLogo?.fontStyle ?? defLogo.fontStyle,
    accentColor:
      typeof rawLogo?.accentColor === "string" && /^#[0-9A-Fa-f]{6}$/.test(rawLogo.accentColor)
        ? rawLogo.accentColor
        : defLogo.accentColor,
    presetPack: rawLogo?.presetPack ?? defLogo.presetPack,
    uploadedLogoDataUrl: sanitizeImageDataUrl(rawLogo?.uploadedLogoDataUrl),
    monochromeThermal: Boolean(rawLogo?.monochromeThermal),
  };

  const extPrint = getExtendedPrintDefaults();
  const rawPrint = settings.printConfig;
  const printConfig: InvoicePrintConfig = {
    paperSize:
      rawPrint?.paperSize === "thermal_80mm" || rawPrint?.paperSize === "thermal_58mm"
        ? rawPrint.paperSize
        : "A4",
    invoicePrefix: String(rawPrint?.invoicePrefix || "INV-2026-").slice(0, 24),
    invoiceStartNumber: Number(rawPrint?.invoiceStartNumber) || 1001,
    showLogo: rawPrint?.showLogo ?? true,
    showHuidHallmark: rawPrint?.showHuidHallmark ?? true,
    showOldGoldDeductionBreakdown: rawPrint?.showOldGoldDeductionBreakdown ?? true,
    defaultPaymentTermsDays: Number(rawPrint?.defaultPaymentTermsDays) || 7,
    termsAndConditions: Array.isArray(rawPrint?.termsAndConditions)
      ? rawPrint.termsAndConditions.slice(0, 12).map((t) => String(t).slice(0, 240))
      : [],
    bankDetails: {
      accountName: String(rawPrint?.bankDetails?.accountName || "").slice(0, 100),
      bankName: String(rawPrint?.bankDetails?.bankName || "").slice(0, 80),
      accountNumber: String(rawPrint?.bankDetails?.accountNumber || "").slice(0, 40),
      ifscCode: String(rawPrint?.bankDetails?.ifscCode || "").slice(0, 20),
      upiVpa: String(rawPrint?.bankDetails?.upiVpa || "").slice(0, 80),
      branchName: rawPrint?.bankDetails?.branchName
        ? String(rawPrint.bankDetails.branchName).slice(0, 80)
        : undefined,
    },
    templateId: rawPrint?.templateId ?? extPrint.templateId,
    headerAlignment: rawPrint?.headerAlignment ?? extPrint.headerAlignment,
    headerBadgeText: String(rawPrint?.headerBadgeText ?? extPrint.headerBadgeText).slice(0, 32),
    customHeaderNote: String(rawPrint?.customHeaderNote ?? extPrint.customHeaderNote).slice(0, 160),
    customFooterNote: String(rawPrint?.customFooterNote ?? extPrint.customFooterNote).slice(0, 160),
    signatureLabel: String(rawPrint?.signatureLabel ?? extPrint.signatureLabel).slice(0, 60),
    signatureImageDataUrl: sanitizeImageDataUrl(rawPrint?.signatureImageDataUrl),
    bilingualMode: rawPrint?.bilingualMode ?? extPrint.bilingualMode,
    showWatermark: rawPrint?.showWatermark ?? extPrint.showWatermark,
    showUpiQr: rawPrint?.showUpiQr ?? extPrint.showUpiQr,
    showBankDetails: rawPrint?.showBankDetails ?? extPrint.showBankDetails,
    showDeclaration: rawPrint?.showDeclaration ?? extPrint.showDeclaration,
    showTagline: rawPrint?.showTagline ?? extPrint.showTagline,
    showGstin: rawPrint?.showGstin ?? extPrint.showGstin,
    showBisLicense: rawPrint?.showBisLicense ?? extPrint.showBisLicense,
    showCustomerPhone: rawPrint?.showCustomerPhone ?? extPrint.showCustomerPhone,
    showCustomerCity: rawPrint?.showCustomerCity ?? extPrint.showCustomerCity,
    showCustomerGstin: rawPrint?.showCustomerGstin ?? extPrint.showCustomerGstin,
    showPurityColumn: rawPrint?.showPurityColumn ?? extPrint.showPurityColumn,
    showGrossWeightColumn: rawPrint?.showGrossWeightColumn ?? extPrint.showGrossWeightColumn,
    showStoneWeightColumn: rawPrint?.showStoneWeightColumn ?? extPrint.showStoneWeightColumn,
    showNetWeightColumn: rawPrint?.showNetWeightColumn ?? extPrint.showNetWeightColumn,
    showWastageColumn: rawPrint?.showWastageColumn ?? extPrint.showWastageColumn,
    showRateColumn: rawPrint?.showRateColumn ?? extPrint.showRateColumn,
    showMakingColumn: rawPrint?.showMakingColumn ?? extPrint.showMakingColumn,
    showHsnColumn: rawPrint?.showHsnColumn ?? extPrint.showHsnColumn,
    customFields: sanitizeCustomFields(rawPrint?.customFields),
    estimatePrefix: String(rawPrint?.estimatePrefix ?? extPrint.estimatePrefix).slice(0, 24),
    girviPrefix: String(rawPrint?.girviPrefix ?? extPrint.girviPrefix).slice(0, 24),
    creditNotePrefix: String(rawPrint?.creditNotePrefix ?? extPrint.creditNotePrefix).slice(0, 24),
    roundingRule: rawPrint?.roundingRule ?? extPrint.roundingRule,
  };

  const extBarcode = getExtendedBarcodeDefaults();
  const rawBarcode = settings.barcodeConfig;
  const barcodeConfig: BarcodeLabelConfig = {
    labelWidthMm: Math.min(100, Math.max(20, Number(rawBarcode?.labelWidthMm) || 50)),
    labelHeightMm: Math.min(80, Math.max(12, Number(rawBarcode?.labelHeightMm) || 25)),
    showGrossWeight: rawBarcode?.showGrossWeight ?? true,
    showNetWeight: rawBarcode?.showNetWeight ?? true,
    showPurity: rawBarcode?.showPurity ?? true,
    showHuid: rawBarcode?.showHuid ?? true,
    showPriceEstimate: rawBarcode?.showPriceEstimate ?? false,
    tagShapePreset: rawBarcode?.tagShapePreset ?? extBarcode.tagShapePreset,
    tagLayoutMode: rawBarcode?.tagLayoutMode ?? extBarcode.tagLayoutMode,
    leftWingFields: Array.isArray(rawBarcode?.leftWingFields)
      ? rawBarcode.leftWingFields.slice(0, 8).map(String)
      : extBarcode.leftWingFields,
    rightWingFields: Array.isArray(rawBarcode?.rightWingFields)
      ? rawBarcode.rightWingFields.slice(0, 8).map(String)
      : extBarcode.rightWingFields,
    showShopLogoOnTag: rawBarcode?.showShopLogoOnTag ?? extBarcode.showShopLogoOnTag,
    showSecretCostCode: rawBarcode?.showSecretCostCode ?? extBarcode.showSecretCostCode,
    secretCostCipher: String(rawBarcode?.secretCostCipher ?? extBarcode.secretCostCipher)
      .toUpperCase()
      .replace(/[^A-Z]/g, "")
      .slice(0, 10),
  };

  const defExp = getDefaultExperienceConfig();
  const rawExp = settings.experienceConfig;
  const experienceConfig: ShowroomExperienceConfig = {
    rateDisplayUnit: rawExp?.rateDisplayUnit === "per_1g" ? "per_1g" : "per_10g",
    customPurityLabels: {
      ...defExp.customPurityLabels,
      ...(rawExp?.customPurityLabels && typeof rawExp.customPurityLabels === "object"
        ? Object.fromEntries(
            Object.entries(rawExp.customPurityLabels)
              .slice(0, 8)
              .map(([k, v]) => [String(k).slice(0, 12), String(v).slice(0, 28)])
          )
        : {}),
    },
    whatsAppConfig: {
      includeItemizedWeights:
        rawExp?.whatsAppConfig?.includeItemizedWeights ?? defExp.whatsAppConfig.includeItemizedWeights,
      includeMakingBreakdown:
        rawExp?.whatsAppConfig?.includeMakingBreakdown ?? defExp.whatsAppConfig.includeMakingBreakdown,
      storeMapsLink: String(rawExp?.whatsAppConfig?.storeMapsLink || "").slice(0, 220),
      googleReviewLink: String(rawExp?.whatsAppConfig?.googleReviewLink || "").slice(0, 220),
      festiveBannerText: String(rawExp?.whatsAppConfig?.festiveBannerText || "").slice(0, 120),
    },
    reminderTemplates: {
      udharDue: String(rawExp?.reminderTemplates?.udharDue ?? defExp.reminderTemplates.udharDue).slice(
        0,
        320
      ),
      girviInterest: String(
        rawExp?.reminderTemplates?.girviInterest ?? defExp.reminderTemplates.girviInterest
      ).slice(0, 320),
      repairReady: String(
        rawExp?.reminderTemplates?.repairReady ?? defExp.reminderTemplates.repairReady
      ).slice(0, 320),
    },
    defaultThemeId:
      rawExp?.defaultThemeId === "dark" ||
      rawExp?.defaultThemeId === "emerald" ||
      rawExp?.defaultThemeId === "sapphire"
        ? rawExp.defaultThemeId
        : "light",
    pinnedQuickActions: Array.isArray(rawExp?.pinnedQuickActions)
      ? rawExp.pinnedQuickActions.slice(0, 8).map(String)
      : defExp.pinnedQuickActions,
  };

  return { brandLogoConfig, printConfig, barcodeConfig, experienceConfig };
}

export function encodeSettingsEnvelope(settings: Partial<ShowroomMasterSettings>): string {
  const payload = sanitizeSettingsForPersistence(settings);
  return `${CUST_ENVELOPE_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeSettingsEnvelope(rawLogoUrl?: string | null): Partial<ShowroomMasterSettings> | null {
  if (!rawLogoUrl || typeof rawLogoUrl !== "string") return null;
  if (rawLogoUrl.startsWith(CUST_ENVELOPE_PREFIX)) {
    try {
      const parsed = JSON.parse(rawLogoUrl.slice(CUST_ENVELOPE_PREFIX.length));
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }
  const safeImg = sanitizeImageDataUrl(rawLogoUrl);
  if (safeImg) {
    return {
      brandLogoConfig: {
        ...getDefaultBrandLogoConfig(),
        mode: "uploaded",
        uploadedLogoDataUrl: safeImg,
      },
    };
  }
  return null;
}

export function mergeWithCustomizationDefaults(
  base: ShowroomMasterSettings,
  envelope?: Partial<ShowroomMasterSettings> | null
): ShowroomMasterSettings {
  const mergedInput: ShowroomMasterSettings = {
    ...base,
    ...(envelope || {}),
    brandLogoConfig: envelope?.brandLogoConfig ?? base.brandLogoConfig,
    experienceConfig: envelope?.experienceConfig ?? base.experienceConfig,
    printConfig: {
      ...base.printConfig,
      ...(envelope?.printConfig || {}),
      bankDetails: {
        ...base.printConfig.bankDetails,
        ...(envelope?.printConfig?.bankDetails || {}),
      },
    },
    barcodeConfig: {
      ...base.barcodeConfig,
      ...(envelope?.barcodeConfig || {}),
    },
  };
  const sanitized = sanitizeSettingsForPersistence(mergedInput);
  return {
    ...mergedInput,
    brandLogoConfig: sanitized.brandLogoConfig,
    printConfig: {
      ...sanitized.printConfig,
      termsAndConditions: Array.isArray(envelope?.printConfig?.termsAndConditions)
        ? sanitized.printConfig.termsAndConditions
        : base.printConfig.termsAndConditions,
      bankDetails: {
        ...base.printConfig.bankDetails,
        ...sanitized.printConfig.bankDetails,
        accountName:
          sanitized.printConfig.bankDetails.accountName || base.printConfig.bankDetails.accountName,
        bankName:
          sanitized.printConfig.bankDetails.bankName || base.printConfig.bankDetails.bankName,
        accountNumber:
          sanitized.printConfig.bankDetails.accountNumber ||
          base.printConfig.bankDetails.accountNumber,
        ifscCode:
          sanitized.printConfig.bankDetails.ifscCode || base.printConfig.bankDetails.ifscCode,
        upiVpa: sanitized.printConfig.bankDetails.upiVpa || base.printConfig.bankDetails.upiVpa,
      },
    },
    barcodeConfig: sanitized.barcodeConfig,
    experienceConfig: sanitized.experienceConfig,
  };
}
