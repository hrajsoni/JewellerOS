"use client";

import React, { useRef, useState } from "react";
import { Upload, Sparkles, Check, Trash2 } from "lucide-react";
import {
  ShowroomMasterSettings,
  BrandIconId,
  BrandFrameShape,
  BrandFontStyle,
} from "../../modules/settings/types";
import {
  BRAND_PRESET_PACKS,
  getDefaultBrandLogoConfig,
} from "../../modules/settings/customization";
import { ShowroomBrandMark } from "../glass/ShowroomBrandMark";

export interface BrandStudioTabProps {
  settings: ShowroomMasterSettings;
  onChange: (next: ShowroomMasterSettings) => void;
}

const ICONS: ReadonlyArray<{ id: BrandIconId; label: string }> = [
  { id: "diamond", label: "Diamond" },
  { id: "crown", label: "Crown" },
  { id: "lotus", label: "Lotus" },
  { id: "scale", label: "Sarafa Scales" },
  { id: "shield", label: "Hallmark Shield" },
  { id: "sparkles", label: "Star Spark" },
  { id: "sun", label: "Sunburst" },
  { id: "none", label: "Monogram Only" },
];

const FRAMES: ReadonlyArray<{ id: BrandFrameShape; label: string }> = [
  { id: "shield", label: "Double Crest" },
  { id: "circle", label: "Round Seal" },
  { id: "octagon", label: "Gem Cut" },
  { id: "square", label: "Classic Box" },
  { id: "none", label: "No Frame" },
];

const FONTS: ReadonlyArray<{ id: BrandFontStyle; label: string }> = [
  { id: "royal_serif", label: "Royal Serif" },
  { id: "heritage_bold", label: "Heritage Bold" },
  { id: "modern_sans", label: "Modern Clean" },
  { id: "condensed", label: "Wide Engraved" },
];

const ACCENTS = [
  { hex: "#B67B14", label: "24K Gold" },
  { hex: "#B76E79", label: "Rose Gold" },
  { hex: "#138650", label: "Emerald" },
  { hex: "#1D4ED8", label: "Royal Blue" },
  { hex: "#181A1F", label: "Thermal Black" },
];

function resizeImageToDataUrl(file: File, maxDim = 260): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.type === "image/svg+xml") {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read SVG file"));
      reader.readAsDataURL(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable"));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/png", 0.9));
      };
      img.onerror = () => reject(new Error("Invalid image file"));
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export const BrandStudioTab: React.FC<BrandStudioTabProps> = ({ settings, onChange }) => {
  const logo = settings.brandLogoConfig ?? getDefaultBrandLogoConfig();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const updateLogo = (patch: Partial<typeof logo>) => {
    onChange({
      ...settings,
      brandLogoConfig: { ...logo, ...patch },
    });
  };

  const applyPack = (packId: (typeof BRAND_PRESET_PACKS)[number]["id"]) => {
    const pack = BRAND_PRESET_PACKS.find((p) => p.id === packId);
    if (!pack) return;
    onChange({
      ...settings,
      brandLogoConfig: {
        ...pack.logo,
        uploadedLogoDataUrl: logo.uploadedLogoDataUrl,
      },
      printConfig: {
        ...settings.printConfig,
        templateId: pack.billTemplateId,
        headerAlignment: pack.headerAlignment,
      },
    });
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadErr(null);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      if (dataUrl.length > 180_000) {
        setUploadErr("Logo file is too large after compression. Please pick a simpler PNG/SVG.");
        return;
      }
      updateLogo({ mode: "uploaded", uploadedLogoDataUrl: dataUrl });
    } catch (err: any) {
      setUploadErr(err?.message || "Failed to load logo image");
    }
  };

  return (
    <div className="space-y-6">
      {/* Step 1: 1-Click Brand Packs */}
      <div className="p-5 rounded-2xl glass-panel space-y-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles size={15} className="text-[var(--accent-gold)]" />
            1-Click Showroom Identity Packs
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            New to design? Tap any style pack below—your logo crest, font, and bill layout configure automatically.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {BRAND_PRESET_PACKS.map((pack) => {
            const active = logo.presetPack === pack.id && logo.mode === "auto_crest";
            return (
              <button
                key={pack.id}
                type="button"
                onClick={() => applyPack(pack.id)}
                className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                  active
                    ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] ring-1 ring-[var(--accent-gold)]/30"
                    : "bg-[var(--surface-secondary)]/60 border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-black/20"
                    style={{ backgroundColor: pack.logo.accentColor }}
                  />
                  {active && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--accent-brand)]">
                      <Check size={11} /> Active
                    </span>
                  )}
                </div>
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)]">{pack.title}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">{pack.subtitle}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Custom Builder + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 p-5 rounded-2xl glass-panel space-y-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
              Customize Crest or Upload Your Own Logo
            </h3>
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => updateLogo({ mode: "auto_crest" })}
                className={`px-3 py-1 rounded-lg border font-medium ${
                  logo.mode === "auto_crest"
                    ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                Built-In Crest
              </button>
              <button
                type="button"
                onClick={() => updateLogo({ mode: "uploaded" })}
                className={`px-3 py-1 rounded-lg border font-medium ${
                  logo.mode === "uploaded"
                    ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                Own Logo Image
              </button>
            </div>
          </div>

          {logo.mode === "uploaded" ? (
            <div className="p-4 rounded-xl bg-[var(--surface-secondary)]/60 border border-dashed border-[var(--border-strong)] space-y-3">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleUploadLogo}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold"
                >
                  <Upload size={14} /> Choose PNG / SVG / JPG Logo
                </button>
                {logo.uploadedLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() => updateLogo({ uploadedLogoDataUrl: undefined, mode: "auto_crest" })}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--accent-coral-border)] text-[var(--accent-coral)] text-xs"
                  >
                    <Trash2 size={13} /> Remove Logo
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Auto-resized for fast sync across Web, Android, A4 invoices, and thermal printers.
              </p>
              {uploadErr && <p className="text-xs text-[var(--accent-coral)]">{uploadErr}</p>}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                  Jewellery Symbol
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ICONS.map((ic) => (
                    <button
                      key={ic.id}
                      type="button"
                      onClick={() => updateLogo({ iconId: ic.id })}
                      className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                        logo.iconId === ic.id
                          ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)] font-semibold"
                          : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {ic.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                  Crest Frame Shape
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {FRAMES.map((fr) => (
                    <button
                      key={fr.id}
                      type="button"
                      onClick={() => updateLogo({ frameShape: fr.id })}
                      className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                        logo.frameShape === fr.id
                          ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)] font-semibold"
                          : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {fr.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
              Firm Name Lettering Style
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updateLogo({ fontStyle: f.id })}
                  className={`py-2 px-2.5 rounded-lg text-xs border text-center ${
                    logo.fontStyle === f.id
                      ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)] font-semibold"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-subtle)]">
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                Crest Accent Colour
              </label>
              <div className="flex items-center gap-2">
                {ACCENTS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => updateLogo({ accentColor: c.hex })}
                    title={c.label}
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      logo.accentColor === c.hex ? "scale-110 border-[var(--text-primary)]" : "border-white/30"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(logo.monochromeThermal)}
                onChange={(e) => updateLogo({ monochromeThermal: e.target.checked })}
                className="accent-[#C5A059] rounded"
              />
              <span>Preview Thermal B&amp;W Contrast</span>
            </label>
          </div>
        </div>

        {/* Live Previews */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-5 rounded-2xl glass-panel space-y-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block">
              Live App &amp; Dashboard Preview
            </span>
            <ShowroomBrandMark
              name={settings.businessName}
              cityBadge={settings.city}
              subtitle={settings.tagline}
              logoConfig={logo}
              variant="hero"
            />
          </div>

          <div className="p-5 rounded-2xl bg-white text-[#1C1B18] border border-gray-200 shadow-md space-y-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 block">
              Live Printed Bill Header Preview
            </span>
            <ShowroomBrandMark
              name={settings.businessName}
              subtitle={settings.printConfig.customHeaderNote || settings.tagline}
              logoConfig={logo}
              variant="invoice"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
