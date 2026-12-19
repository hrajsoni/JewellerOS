"use client";

import React, { useState } from "react";
import { Plus, Trash2, Upload } from "lucide-react";
import {
  ShowroomMasterSettings,
  BillTemplateId,
  BillHeaderAlignment,
  PaperSize,
  InvoiceRoundingRule,
} from "../../modules/settings/types";
import { getExtendedPrintDefaults } from "../../modules/settings/customization";
import { GlassInput } from "../glass/GlassInput";
import { CustomizableInvoiceDocument } from "../invoicing/CustomizableInvoiceDocument";
import { FinalizedInvoice } from "../../modules/invoicing/types";

export interface BillStudioTabProps {
  settings: ShowroomMasterSettings;
  onChange: (next: ShowroomMasterSettings) => void;
}

const TEMPLATES: ReadonlyArray<{ id: BillTemplateId; title: string; desc: string }> = [
  { id: "classic_heritage", title: "Classic Heritage", desc: "Bold serif border, traditional Sarafa layout" },
  { id: "modern_minimal", title: "Modern Minimal", desc: "Accent stripe, open luxury spacing" },
  { id: "counter_thermal", title: "Thermal Slip", desc: "Compact high-contrast 80mm roll style" },
  { id: "detailed_ledger", title: "Detailed Ledger", desc: "Full column breakdown for heavy items" },
];

const TOGGLE_SECTIONS: ReadonlyArray<{
  key: keyof ShowroomMasterSettings["printConfig"];
  label: string;
}> = [
  { key: "showLogo", label: "Showroom Logo & Crest" },
  { key: "showTagline", label: "Brand Tagline" },
  { key: "showGstin", label: "Showroom GSTIN" },
  { key: "showBisLicense", label: "BIS Hallmark License #" },
  { key: "showCustomerPhone", label: "Customer Phone" },
  { key: "showCustomerCity", label: "Customer City" },
  { key: "showCustomerGstin", label: "Customer GSTIN" },
  { key: "showPurityColumn", label: "Purity Column" },
  { key: "showGrossWeightColumn", label: "Gross Weight Column" },
  { key: "showStoneWeightColumn", label: "Stone Weight Column" },
  { key: "showNetWeightColumn", label: "Net Weight Column" },
  { key: "showWastageColumn", label: "Wastage % Column" },
  { key: "showRateColumn", label: "Metal Rate /g Column" },
  { key: "showMakingColumn", label: "Making Charges Column" },
  { key: "showHsnColumn", label: "HSN Code (7113)" },
  { key: "showHuidHallmark", label: "HUID per Item" },
  { key: "showOldGoldDeductionBreakdown", label: "Old Gold Exchange Box" },
  { key: "showBankDetails", label: "Bank Details Box" },
  { key: "showUpiQr", label: "Live UPI Payment QR" },
  { key: "showDeclaration", label: "Terms & Signature Block" },
  { key: "showWatermark", label: "Crest Watermark (A4)" },
  { key: "bilingualMode", label: "English + Hindi Labels" },
];

const SAMPLE_PREVIEW_INVOICE: FinalizedInvoice = {
  id: "preview-inv-1",
  invoiceNumber: "INV-2026-1042",
  invoiceDate: "2026-12-20",
  customer: {
    id: "cust-prev",
    name: "Ananya Sharma",
    phone: "+91 98290 55412",
    city: "Jaipur",
    gstin: "URP",
  },
  items: [
    {
      id: "item-1",
      name: "22K Gold Bridal Kundan Haram",
      metal: "gold",
      purity: "22K",
      purityDisplay: "22K 916",
      grossWeight: 32.5,
      stoneWeight: 1.5,
      netWeight: 31.0,
      wastagePercentage: 3.5,
      huid: "AR8842",
      metalRate: 137500,
      effectiveRatePerGram: 12600,
      metalValue: 390600,
      makingType: "percentage",
      makingRate: 12,
      makingCharges: 46800,
      stoneValue: 4500,
      discount: 0,
      fineWeight: 28.396,
      fineGoldValue24k: 390445,
      totalBeforeTax: 441900,
    },
  ],
  oldGoldExchange: [],
  oldGoldTotalCredit: 0,
  itemsSubtotal: 441900,
  discountTotal: 0,
  taxableAmount: 441900,
  gstPercentage: 3,
  cgstAmount: 6628.5,
  sgstAmount: 6628.5,
  totalGst: 13257,
  roundoff: 0,
  grandTotal: 455157,
  payments: [{ method: "UPI", amount: 455157, transactionRef: "UTR418829" }],
  totalPaid: 455157,
  balanceDue: 0,
  status: "paid",
  createdAt: "2026-12-20T10:00:00.000Z",
  shopSnapshot: {
    name: "Sandhya Jewellers",
    address: "142 Sarafa Bazar, M.I. Road, Jaipur, RJ 302001",
    phone: "+91 94140 12345",
    gstin: "08AAAAJ1234F1Z8",
  },
};

export const BillStudioTab: React.FC<BillStudioTabProps> = ({ settings, onChange }) => {
  const pc = { ...getExtendedPrintDefaults(), ...settings.printConfig };
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldValue, setNewFieldValue] = useState("");
  const [newFieldPlacement, setNewFieldPlacement] = useState<"header" | "customer" | "footer">("customer");
  const [newTerm, setNewTerm] = useState("");

  const updatePrint = (patch: Partial<ShowroomMasterSettings["printConfig"]>) => {
    onChange({
      ...settings,
      printConfig: { ...settings.printConfig, ...patch },
    });
  };

  const addCustomField = () => {
    if (!newFieldLabel.trim() || !newFieldValue.trim()) return;
    const current = pc.customFields ?? [];
    updatePrint({
      customFields: [
        ...current,
        {
          id: `cf-${Date.now()}`,
          label: newFieldLabel.trim(),
          value: newFieldValue.trim(),
          placement: newFieldPlacement,
        },
      ],
    });
    setNewFieldLabel("");
    setNewFieldValue("");
  };

  const removeCustomField = (id: string) => {
    updatePrint({
      customFields: (pc.customFields ?? []).filter((f) => f.id !== id),
    });
  };

  const addTerm = () => {
    if (!newTerm.trim()) return;
    updatePrint({
      termsAndConditions: [...(settings.printConfig.termsAndConditions || []), newTerm.trim()],
    });
    setNewTerm("");
  };

  const removeTerm = (idx: number) => {
    updatePrint({
      termsAndConditions: settings.printConfig.termsAndConditions.filter((_, i) => i !== idx),
    });
  };

  const handleSignatureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      if (res.length <= 160_000) {
        updatePrint({ signatureImageDataUrl: res });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Controls */}
        <div className="xl:col-span-6 space-y-5">
          {/* Template & Paper Size */}
          <div className="p-5 rounded-2xl glass-panel space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              1. Bill Template, Paper &amp; Alignment
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {TEMPLATES.map((tpl) => {
                const active = (pc.templateId ?? "classic_heritage") === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => updatePrint({ templateId: tpl.id })}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      active
                        ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)]"
                        : "bg-[var(--surface-secondary)]/50 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <div className="text-xs font-bold">{tpl.title}</div>
                    <div className="text-[11px] opacity-80 mt-0.5">{tpl.desc}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "A4" as PaperSize, label: "A4 Laser Sheet" },
                { id: "thermal_80mm" as PaperSize, label: '3" 80mm Thermal' },
                { id: "thermal_58mm" as PaperSize, label: '2" 58mm POS' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePrint({ paperSize: opt.id })}
                  className={`py-2 px-2 rounded-xl text-xs font-medium border text-center ${
                    settings.printConfig.paperSize === opt.id
                      ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)] font-semibold"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "split" as BillHeaderAlignment, label: "Logo Left · Info Right" },
                { id: "center" as BillHeaderAlignment, label: "Centered Crest" },
                { id: "left" as BillHeaderAlignment, label: "Left Compact" },
              ].map((al) => (
                <button
                  key={al.id}
                  type="button"
                  onClick={() => updatePrint({ headerAlignment: al.id })}
                  className={`py-1.5 px-2 rounded-lg text-[11px] border ${
                    (pc.headerAlignment ?? "split") === al.id
                      ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent font-semibold"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {al.label}
                </button>
              ))}
            </div>
          </div>

          {/* Add/Remove Any Field or Column */}
          <div className="p-5 rounded-2xl glass-panel space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                2. Tap to Add or Remove Bill Sections &amp; Columns
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Turn any bill detail or table column on/off—preview updates live on the right.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {TOGGLE_SECTIONS.map((item) => {
                const checked = Boolean((pc as any)[item.key]);
                return (
                  <button
                    key={String(item.key)}
                    type="button"
                    onClick={() => updatePrint({ [item.key]: !checked } as any)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                      checked
                        ? "bg-[var(--accent-brand-soft)] border-[var(--accent-brand-border)] text-[var(--accent-brand)] font-semibold"
                        : "bg-[var(--surface-secondary)]/40 border-[var(--border-subtle)] text-[var(--text-tertiary)] line-through"
                    }`}
                  >
                    {checked ? "✓ " : "+ "}
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Header / Footer / User-Added Fields */}
          <div className="p-5 rounded-2xl glass-panel space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              3. Custom Notes, Custom Fields &amp; Numbering
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Bill Badge Title"
                value={pc.headerBadgeText ?? "TAX INVOICE"}
                onChange={(e) => updatePrint({ headerBadgeText: e.target.value })}
              />
              <GlassInput
                label="Signature Title"
                value={pc.signatureLabel ?? "Authorized Signatory"}
                onChange={(e) => updatePrint({ signatureLabel: e.target.value })}
              />
            </div>
            <GlassInput
              label="Top Header Line"
              value={pc.customHeaderNote ?? ""}
              onChange={(e) => updatePrint({ customHeaderNote: e.target.value })}
            />
            <GlassInput
              label="Bottom Greeting Line"
              value={pc.customFooterNote ?? ""}
              onChange={(e) => updatePrint({ customFooterNote: e.target.value })}
            />

            {/* Owner-Added Custom Fields */}
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
              <span className="text-xs font-semibold text-[var(--text-primary)] block">
                Your Own Custom Lines on Bill (Salesperson, Counter, Hallmark Center, etc.)
              </span>
              {(pc.customFields ?? []).map((cf) => (
                <div
                  key={cf.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--surface-secondary)]/70 border border-[var(--border-subtle)] text-xs"
                >
                  <div className="min-w-0 truncate">
                    <span className="text-[10px] uppercase font-mono text-[var(--accent-gold-text)] mr-2">
                      [{cf.placement}]
                    </span>
                    <strong>{cf.label}:</strong> {cf.value}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeCustomField(cf.id)}
                    className="text-[var(--accent-coral)] p-1"
                    title="Remove custom field"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  placeholder="Field label (e.g. Salesman)"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  className="sm:col-span-4 px-2.5 py-1.5 rounded-lg glass-input text-xs"
                />
                <input
                  type="text"
                  placeholder="Value (e.g. Rajesh)"
                  value={newFieldValue}
                  onChange={(e) => setNewFieldValue(e.target.value)}
                  className="sm:col-span-4 px-2.5 py-1.5 rounded-lg glass-input text-xs"
                />
                <select
                  value={newFieldPlacement}
                  onChange={(e) => setNewFieldPlacement(e.target.value as any)}
                  className="sm:col-span-2 px-2 py-1.5 rounded-lg glass-input text-xs"
                >
                  <option value="customer">Billed To</option>
                  <option value="header">Header</option>
                  <option value="footer">Footer</option>
                </select>
                <button
                  type="button"
                  onClick={addCustomField}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold"
                >
                  <Plus size={13} /> Add
                </button>
              </div>
            </div>

            {/* Terms & Signature Image */}
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
              <span className="text-xs font-semibold text-[var(--text-primary)] block">
                Terms &amp; Conditions Lines
              </span>
              {settings.printConfig.termsAndConditions.map((term, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)]/50 text-[11px]"
                >
                  <span className="truncate">{term}</span>
                  <button
                    type="button"
                    onClick={() => removeTerm(idx)}
                    className="text-[var(--accent-coral)] shrink-0"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Add custom term (e.g. 100% Gold Buyback Guarantee)"
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg glass-input text-xs"
                />
                <button
                  type="button"
                  onClick={addTerm}
                  className="px-3 py-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs font-semibold"
                >
                  + Term
                </button>
              </div>
            </div>

            {/* Signature Stamp & Prefixes */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <GlassInput
                label="Invoice Prefix"
                value={settings.printConfig.invoicePrefix}
                onChange={(e) => updatePrint({ invoicePrefix: e.target.value })}
              />
              <GlassInput
                label="Estimate Prefix"
                value={pc.estimatePrefix ?? "EST-2026-"}
                onChange={(e) => updatePrint({ estimatePrefix: e.target.value })}
              />
              <GlassInput
                label="Girvi Prefix"
                value={pc.girviPrefix ?? "GRV-2026-"}
                onChange={(e) => updatePrint({ girviPrefix: e.target.value })}
              />
              <div>
                <label className="text-[11px] font-medium text-[var(--text-secondary)] block mb-1">
                  Bill Rounding
                </label>
                <select
                  value={pc.roundingRule ?? "nearest_1"}
                  onChange={(e) => updatePrint({ roundingRule: e.target.value as InvoiceRoundingRule })}
                  className="w-full px-2.5 py-2 rounded-xl glass-input text-xs"
                >
                  <option value="nearest_1">Nearest ₹1</option>
                  <option value="nearest_5">Nearest ₹5</option>
                  <option value="nearest_10">Nearest ₹10</option>
                  <option value="exact">Exact Paise</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs cursor-pointer hover:bg-[var(--surface-secondary)]">
                <Upload size={13} />
                <span>Upload Stamp / Signature PNG</span>
                <input type="file" accept="image/png,image/jpeg" onChange={handleSignatureUpload} className="hidden" />
              </label>
              {pc.signatureImageDataUrl && (
                <button
                  type="button"
                  onClick={() => updatePrint({ signatureImageDataUrl: undefined })}
                  className="text-xs text-[var(--accent-coral)]"
                >
                  Remove Stamp
                </button>
              )}
            </div>
          </div>

          {/* Bank & UPI Payment QR Details */}
          <div className="p-5 rounded-2xl glass-panel space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              4. Bank &amp; Dynamic UPI QR Details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Account Name"
                value={settings.printConfig.bankDetails.accountName}
                onChange={(e) =>
                  updatePrint({
                    bankDetails: { ...settings.printConfig.bankDetails, accountName: e.target.value },
                  })
                }
              />
              <GlassInput
                label="Showroom UPI VPA (for Live Bill QR)"
                value={settings.printConfig.bankDetails.upiVpa}
                onChange={(e) =>
                  updatePrint({
                    bankDetails: { ...settings.printConfig.bankDetails, upiVpa: e.target.value },
                  })
                }
              />
              <GlassInput
                label="Bank Name"
                value={settings.printConfig.bankDetails.bankName}
                onChange={(e) =>
                  updatePrint({
                    bankDetails: { ...settings.printConfig.bankDetails, bankName: e.target.value },
                  })
                }
              />
              <GlassInput
                label="Account Number"
                value={settings.printConfig.bankDetails.accountNumber}
                onChange={(e) =>
                  updatePrint({
                    bankDetails: { ...settings.printConfig.bankDetails, accountNumber: e.target.value },
                  })
                }
              />
            </div>
          </div>
        </div>

        {/* Right Live Interactive Bill Preview */}
        <div className="xl:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Live Interactive Bill Preview
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Updates instantly as you toggle fields
            </span>
          </div>
          <div className="p-3 rounded-2xl bg-black/15 border border-[var(--border-subtle)] overflow-x-auto">
            <CustomizableInvoiceDocument
              invoiceData={SAMPLE_PREVIEW_INVOICE}
              shop={{
                name: settings.businessName,
                address: settings.address,
                phone: settings.phone,
                gstin: settings.gstin,
              }}
              settings={settings}
              printLayout={settings.printConfig.paperSize === "A4" ? "a4" : "thermal"}
              documentId="bill-studio-preview"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
