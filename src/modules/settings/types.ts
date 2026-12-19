import { StockItem } from "../inventory/types";
import { FinalizedInvoice } from "../invoicing/types";
import { Customer } from "../customers/types";
import { Karigar, KarigarTransaction, JobCard } from "../karigar/types";
import { SupplierProfile, PurchaseInvoice, SupplierPaymentRecord } from "../suppliers/types";
import { GirviLoan, GirviPaymentRecord } from "../girvi/types";
import { ConsignmentMemo, B2BPartnerProfile } from "../wholesale/types";
import { RepairJob, CustomBookingOrder } from "../repairs/types";
import { Account, ShopExpense, DailyCashClosing } from "../accounts/types";
import { StaffMember, StaffPaymentRecord } from "../staff/types";

export type PaperSize = "A4" | "thermal_80mm" | "thermal_58mm";

export type BrandIconId =
  | "none"
  | "diamond"
  | "crown"
  | "gem"
  | "sparkles"
  | "shield"
  | "scale"
  | "sun"
  | "lotus";

export type BrandFrameShape = "shield" | "circle" | "octagon" | "square" | "none";
export type BrandFontStyle = "royal_serif" | "heritage_bold" | "modern_sans" | "condensed";
export type BrandPresetPack =
  | "royal_heritage"
  | "modern_minimal"
  | "temple_gold"
  | "sarafa_bullion";

export interface BrandLogoConfig {
  mode: "auto_crest" | "uploaded";
  iconId: BrandIconId;
  frameShape: BrandFrameShape;
  fontStyle: BrandFontStyle;
  accentColor: string;
  presetPack: BrandPresetPack;
  uploadedLogoDataUrl?: string;
  monochromeThermal?: boolean;
}

export type BillTemplateId =
  | "classic_heritage"
  | "modern_minimal"
  | "counter_thermal"
  | "detailed_ledger";

export type BillHeaderAlignment = "left" | "center" | "split";
export type InvoiceRoundingRule = "nearest_1" | "nearest_5" | "nearest_10" | "exact";

export interface BillCustomField {
  id: string;
  label: string;
  value: string;
  placement: "header" | "customer" | "footer";
}

export interface BankPaymentDetails {
  accountName: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiVpa: string;
  branchName?: string;
}

export interface InvoicePrintConfig {
  paperSize: PaperSize;
  invoicePrefix: string;
  invoiceStartNumber: number;
  showLogo: boolean;
  showHuidHallmark: boolean;
  showOldGoldDeductionBreakdown: boolean;
  defaultPaymentTermsDays: number;
  termsAndConditions: string[];
  bankDetails: BankPaymentDetails;
  // Flexible owner bill customizer fields
  templateId?: BillTemplateId;
  headerAlignment?: BillHeaderAlignment;
  headerBadgeText?: string;
  customHeaderNote?: string;
  customFooterNote?: string;
  signatureLabel?: string;
  signatureImageDataUrl?: string;
  bilingualMode?: boolean;
  showWatermark?: boolean;
  showUpiQr?: boolean;
  showBankDetails?: boolean;
  showDeclaration?: boolean;
  showTagline?: boolean;
  showGstin?: boolean;
  showBisLicense?: boolean;
  showCustomerPhone?: boolean;
  showCustomerCity?: boolean;
  showCustomerGstin?: boolean;
  showPurityColumn?: boolean;
  showGrossWeightColumn?: boolean;
  showStoneWeightColumn?: boolean;
  showNetWeightColumn?: boolean;
  showWastageColumn?: boolean;
  showRateColumn?: boolean;
  showMakingColumn?: boolean;
  showHsnColumn?: boolean;
  customFields?: BillCustomField[];
  estimatePrefix?: string;
  girviPrefix?: string;
  creditNotePrefix?: string;
  roundingRule?: InvoiceRoundingRule;
}

export type TagShapePreset = "butterfly_50x25" | "dumbbell_38x25" | "box_60x40";
export type TagLayoutMode = "barcode_standard" | "qr_smart" | "minimal_showroom";

export interface BarcodeLabelConfig {
  labelWidthMm: number;
  labelHeightMm: number;
  showGrossWeight: boolean;
  showNetWeight: boolean;
  showPurity: boolean;
  showHuid: boolean;
  showPriceEstimate: boolean;
  // Visual tag designer extensions
  tagShapePreset?: TagShapePreset;
  tagLayoutMode?: TagLayoutMode;
  leftWingFields?: string[];
  rightWingFields?: string[];
  showShopLogoOnTag?: boolean;
  showSecretCostCode?: boolean;
  secretCostCipher?: string;
}

export interface WhatsAppShareConfig {
  includeItemizedWeights: boolean;
  includeMakingBreakdown: boolean;
  storeMapsLink: string;
  googleReviewLink: string;
  festiveBannerText: string;
}

export interface ReminderTemplatesConfig {
  udharDue: string;
  girviInterest: string;
  repairReady: string;
}

export interface ShowroomExperienceConfig {
  rateDisplayUnit: "per_10g" | "per_1g";
  customPurityLabels: Record<string, string>;
  whatsAppConfig: WhatsAppShareConfig;
  reminderTemplates: ReminderTemplatesConfig;
  defaultThemeId: "light" | "dark" | "emerald" | "sapphire";
  pinnedQuickActions: string[];
}

export interface BranchConfig {
  branchCode: string; // e.g. "MAIN-01", "CITY-02"
  branchName: string; // e.g. "Sarafa Bazar Flagship Showroom"
  city: string;
  address: string;
  counterTerminalCount: number;
  safeVaultName: string;
  activeStatus: boolean;
}

export type CloudBackupProvider = "aws_s3" | "google_drive" | "custom_webhook";
export type CloudBackupSchedule = "hourly" | "daily" | "weekly";

export interface CloudBackupConfig {
  enabled: boolean;
  provider: CloudBackupProvider;
  schedule: CloudBackupSchedule;
  endpointUrl: string;
  apiKey?: string;
  targetBucket?: string;
  lastSyncAt?: string;
  lastSyncStatus?: "IDLE" | "SUCCESS" | "FAILED" | "SYNCING";
  lastSyncMessage?: string;
}

export interface ShowroomMasterSettings {
  tenantId: string;
  businessName: string;
  legalFirmName: string;
  tagline: string;
  phone: string;
  whatsappSupport: string;
  email: string;
  city: string;
  stateCode: string; // e.g. "08" (Rajasthan)
  address: string;
  gstin: string;
  bisLicenseNumber: string;
  defaultGoldRate24k: number;
  defaultSilverRateKg: number;
  defaultMakingPercentage: number;
  printConfig: InvoicePrintConfig;
  barcodeConfig: BarcodeLabelConfig;
  brandLogoConfig?: BrandLogoConfig;
  experienceConfig?: ShowroomExperienceConfig;
  branches: BranchConfig[];
  cloudBackup?: CloudBackupConfig;
  updatedAt: string;
}

export interface BackupDataSnapshot {
  version: string;
  exportedAt: string;
  tenantId: string;
  shopName: string;
  data: {
    settings?: ShowroomMasterSettings;
    invoices: FinalizedInvoice[];
    stockItems: StockItem[];
    customers: Customer[];
    karigars: Karigar[];
    karigarTxns: KarigarTransaction[];
    jobCards: JobCard[];
    suppliers: SupplierProfile[];
    purchases: PurchaseInvoice[];
    supplierPayments: SupplierPaymentRecord[];
    girviLoans: GirviLoan[];
    girviPayments: GirviPaymentRecord[];
    memos: ConsignmentMemo[];
    b2bPartners: B2BPartnerProfile[];
    repairs: RepairJob[];
    bookings: CustomBookingOrder[];
    accounts: Account[];
    expenses: ShopExpense[];
    dailyClosings: DailyCashClosing[];
    staff: StaffMember[];
    staffPayments: StaffPaymentRecord[];
  };
}
