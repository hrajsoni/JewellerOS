"use client";

import React from "react";
import { Barcode, Lock } from "lucide-react";
import {
  ShowroomMasterSettings,
  TagShapePreset,
  TagLayoutMode,
} from "../../modules/settings/types";
import {
  encodeSecretCostCipher,
  getExtendedBarcodeDefaults,
} from "../../modules/settings/customization";
import { ThermalBarcodeTag } from "../barcode/ThermalBarcodeTag";
import { GlassInput } from "../glass/GlassInput";

export interface TagStudioTabProps {
  settings: ShowroomMasterSettings;
  onChange: (next: ShowroomMasterSettings) => void;
}

const SHAPES: ReadonlyArray<{
  id: TagShapePreset;
  title: string;
  sizeText: string;
  useCase: string;
  w: number;
  h: number;
}> = [
  { id: "butterfly_50x25", title: "Butterfly Tag", sizeText: "50 × 25 mm", useCase: "Rings, Tops, Bangles", w: 50, h: 25 },
  { id: "dumbbell_38x25", title: "Dumbbell Tag", sizeText: "38 × 25 mm", useCase: "Chains, Bracelets", w: 38, h: 25 },
  { id: "box_60x40", title: "Bridal Box Card", sizeText: "60 × 40 mm", useCase: "Necklace Sets, Trays", w: 60, h: 40 },
];

const LAYOUT_MODES: ReadonlyArray<{ id: TagLayoutMode; title: string; desc: string }> = [
  { id: "barcode_standard", title: "Code-128 Barcode", desc: "Works with every laser & USB barcode gun" },
  { id: "qr_smart", title: "QR Smart Tag", desc: "Scans instant from phone cameras & CameraX" },
  { id: "minimal_showroom", title: "Minimal Showroom", desc: "Clean weight + HUID, hides stone & making" },
];

export const TagStudioTab: React.FC<TagStudioTabProps> = ({ settings, onChange }) => {
  const bc = { ...getExtendedBarcodeDefaults(), ...settings.barcodeConfig };

  const updateTag = (patch: Partial<ShowroomMasterSettings["barcodeConfig"]>) => {
    onChange({
      ...settings,
      barcodeConfig: { ...settings.barcodeConfig, ...patch },
    });
  };

  const sampleEncoded = encodeSecretCostCipher(2450, bc.secretCostCipher || "GOLDMARKET");

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-6 p-5 rounded-2xl glass-panel space-y-5">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1.5">
            <Barcode size={14} className="text-[var(--accent-gold)]" />
            1. Physical Tag Sticker Shape
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-2.5">
            {SHAPES.map((s) => {
              const active = (bc.tagShapePreset ?? "butterfly_50x25") === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    updateTag({ tagShapePreset: s.id, labelWidthMm: s.w, labelHeightMm: s.h })
                  }
                  className={`p-3 rounded-xl border text-left transition-all ${
                    active
                      ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)]"
                      : "bg-[var(--surface-secondary)]/50 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  <div className="text-xs font-bold">{s.title}</div>
                  <div className="text-[11px] font-mono text-[var(--accent-gold-text)]">{s.sizeText}</div>
                  <div className="text-[10px] opacity-80 mt-0.5">{s.useCase}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-2">
            2. Barcode vs QR Tag Style
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {LAYOUT_MODES.map((m) => {
              const active = (bc.tagLayoutMode ?? "barcode_standard") === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => updateTag({ tagLayoutMode: m.id })}
                  className={`p-3 rounded-xl border text-left ${
                    active
                      ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  <div className="text-xs font-bold">{m.title}</div>
                  <div className="text-[10px] opacity-85 mt-0.5">{m.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block">
            3. Fields Printed on Tag
          </span>
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "showGrossWeight", label: "Gross Weight (GW)" },
              { key: "showNetWeight", label: "Net Weight (NW)" },
              { key: "showPurity", label: "Purity Badge (22K 916)" },
              { key: "showHuid", label: "BIS HUID Code" },
              { key: "showPriceEstimate", label: "Selling Price Label" },
              { key: "showSecretCostCode", label: "Secret Making/Cost Cipher" },
            ].map((t) => {
              const on = Boolean((bc as any)[t.key]);
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => updateTag({ [t.key]: !on } as any)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] border font-medium ${
                    on
                      ? "bg-[var(--accent-brand-soft)] border-[var(--accent-brand-border)] text-[var(--accent-brand)] font-semibold"
                      : "border-[var(--border-subtle)] text-[var(--text-tertiary)]"
                  }`}
                >
                  {on ? "✓ " : "+ "}
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-secondary)]/60 border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
              <Lock size={13} className="text-[var(--accent-gold)]" />
              Sarafa Secret Cost Cipher (10 Unique Letters = Digits 1..9, 0)
            </span>
            <span className="text-[11px] font-mono text-[var(--accent-gold-text)]">
              ₹2,450 → {sampleEncoded}
            </span>
          </div>
          <GlassInput
            label="10-Letter Code Word (e.g. GOLDMARKET)"
            value={bc.secretCostCipher ?? "GOLDMARKET"}
            onChange={(e) =>
              updateTag({
                secretCostCipher: e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 10),
              })
            }
          />
          <p className="text-[10px] text-[var(--text-secondary)]">
            Only your staff knows what each letter means—keeps customer tags clean while showing coded making/cost at counter.
          </p>
        </div>
      </div>

      {/* Right Live Scale Tag Preview */}
      <div className="lg:col-span-6 p-5 rounded-2xl glass-panel flex flex-col justify-between">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-3">
            Live Thermal Tag Preview ({bc.labelWidthMm} × {bc.labelHeightMm} mm)
          </h3>
          <ThermalBarcodeTag
            item={{
              name: "22K Heritage Signet Ring",
              sku: "RNG-22K-084",
              barcode: "8901840001",
              purity: "22K 916",
              grossWeight: 15.42,
              stoneWeight: 0.62,
              netWeight: 14.8,
              defaultMakingType: "fixed",
              defaultMakingValue: 2450,
              huid: "AR8842",
              hsnCode: "7113",
            }}
            shopName={settings.businessName}
            barcodeConfig={bc}
            showControls={false}
          />
        </div>
        <p className="text-[11px] text-[var(--text-tertiary)] text-center mt-4">
          Compatible with TSC, Zebra, Citizen &amp; Godex 203/300 DPI thermal jewellery label printers.
        </p>
      </div>
    </div>
  );
};
