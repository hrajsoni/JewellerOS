"use client";

import React from "react";
import { MessageCircle, Coins, Palette, Pin } from "lucide-react";
import { ShowroomMasterSettings } from "../../modules/settings/types";
import { getDefaultExperienceConfig } from "../../modules/settings/customization";
import { APP_THEMES, AppThemeId } from "../../lib/themes";
import { GlassInput } from "../glass/GlassInput";

export interface ExperienceStudioTabProps {
  settings: ShowroomMasterSettings;
  onChange: (next: ShowroomMasterSettings) => void;
}

const SHORTCUT_CHOICES = [
  { id: "pos", label: "POS Counter" },
  { id: "inventory", label: "Inventory" },
  { id: "customers", label: "Customers" },
  { id: "girvi", label: "Girvi Book" },
  { id: "karigar", label: "Karigar" },
  { id: "invoices", label: "Invoices" },
  { id: "accounts", label: "Accounts" },
  { id: "repairs", label: "Repairs" },
];

export const ExperienceStudioTab: React.FC<ExperienceStudioTabProps> = ({
  settings,
  onChange,
}) => {
  const exp = settings.experienceConfig ?? getDefaultExperienceConfig();

  const updateExp = (patch: Partial<typeof exp>) => {
    onChange({
      ...settings,
      experienceConfig: { ...exp, ...patch },
    });
  };

  const toggleShortcut = (id: string) => {
    const cur = exp.pinnedQuickActions ?? [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    updateExp({ pinnedQuickActions: next });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Rates & Purity Labels */}
      <div className="p-5 rounded-2xl glass-panel space-y-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1.5">
          <Coins size={14} className="text-[var(--accent-gold)]" />
          Metal Rate Display &amp; Custom Purity Names
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {[
            { id: "per_10g" as const, label: "Show Gold per 10g (₹1,50,000)" },
            { id: "per_1g" as const, label: "Show Gold per 1g (₹15,000/g)" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateExp({ rateDisplayUnit: opt.id })}
              className={`p-2.5 rounded-xl border text-xs font-medium text-left ${
                exp.rateDisplayUnit === opt.id
                  ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--text-primary)] font-semibold"
                  : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          {(["24K", "22K", "18K", "14K"] as const).map((k) => (
            <GlassInput
              key={k}
              label={`${k} Display Label`}
              value={exp.customPurityLabels?.[k] ?? k}
              onChange={(e) =>
                updateExp({
                  customPurityLabels: { ...exp.customPurityLabels, [k]: e.target.value },
                })
              }
            />
          ))}
        </div>

        {/* Default Showroom Theme & Shortcuts */}
        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
          <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Palette size={13} className="text-[var(--accent-gold)]" />
            Default Showroom Theme
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {APP_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => updateExp({ defaultThemeId: t.id as AppThemeId })}
                className={`p-2 rounded-lg border text-xs flex items-center gap-1.5 ${
                  exp.defaultThemeId === t.id
                    ? "bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] font-semibold text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full border border-black/25 shrink-0"
                  style={{ backgroundColor: t.swatches[0] }}
                />
                <span className="truncate">{t.shortLabel}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
          <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Pin size={13} className="text-[var(--accent-brand)]" />
            Pinned Home Quick Actions
          </span>
          <div className="flex flex-wrap gap-1.5">
            {SHORTCUT_CHOICES.map((s) => {
              const active = (exp.pinnedQuickActions ?? []).includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleShortcut(s.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border ${
                    active
                      ? "bg-[var(--accent-brand-soft)] border-[var(--accent-brand-border)] text-[var(--accent-brand)] font-semibold"
                      : "border-[var(--border-subtle)] text-[var(--text-tertiary)]"
                  }`}
                >
                  {active ? "✓ " : "+ "}
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* WhatsApp & Customer Reminder Templates */}
      <div className="p-5 rounded-2xl glass-panel space-y-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1.5">
          <MessageCircle size={14} className="text-emerald-500" />
          WhatsApp Bill Sharing &amp; Reminder Templates
        </h3>

        <div className="flex flex-wrap gap-2">
          {[
            { key: "includeItemizedWeights", label: "Include Gross/Purity on WhatsApp Bill" },
            { key: "includeMakingBreakdown", label: "Include Making Charges on WhatsApp Bill" },
          ].map((opt) => {
            const on = Boolean((exp.whatsAppConfig as any)[opt.key]);
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() =>
                  updateExp({
                    whatsAppConfig: { ...exp.whatsAppConfig, [opt.key]: !on },
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs border ${
                  on
                    ? "bg-[var(--accent-brand-soft)] border-[var(--accent-brand-border)] text-[var(--accent-brand)] font-semibold"
                    : "border-[var(--border-subtle)] text-[var(--text-tertiary)]"
                }`}
              >
                {on ? "✓ " : "+ "}
                {opt.label}
              </button>
            );
          })}
        </div>

        <GlassInput
          label="Festive Greeting Banner (e.g. Shubh Dhanteras! 100% HUID Certified)"
          value={exp.whatsAppConfig.festiveBannerText}
          onChange={(e) =>
            updateExp({
              whatsAppConfig: { ...exp.whatsAppConfig, festiveBannerText: e.target.value },
            })
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <GlassInput
            label="Google Maps Store Link"
            value={exp.whatsAppConfig.storeMapsLink}
            onChange={(e) =>
              updateExp({
                whatsAppConfig: { ...exp.whatsAppConfig, storeMapsLink: e.target.value },
              })
            }
          />
          <GlassInput
            label="Google Review Link"
            value={exp.whatsAppConfig.googleReviewLink}
            onChange={(e) =>
              updateExp({
                whatsAppConfig: { ...exp.whatsAppConfig, googleReviewLink: e.target.value },
              })
            }
          />
        </div>

        <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
          <span className="text-[11px] font-semibold text-[var(--text-tertiary)] uppercase block">
            Editable Customer WhatsApp Templates ({`{customerName}, {shopName}, {amount}`})
          </span>
          {(
            [
              { key: "udharDue", label: "Udhar Payment Reminder" },
              { key: "girviInterest", label: "Girvi Interest Alert" },
              { key: "repairReady", label: "Repair / Custom Order Ready" },
            ] as const
          ).map((tpl) => (
            <div key={tpl.key}>
              <label className="text-[11px] font-medium text-[var(--text-secondary)] block mb-1">
                {tpl.label}
              </label>
              <textarea
                rows={2}
                value={exp.reminderTemplates[tpl.key]}
                onChange={(e) =>
                  updateExp({
                    reminderTemplates: { ...exp.reminderTemplates, [tpl.key]: e.target.value },
                  })
                }
                className="w-full px-3 py-2 rounded-xl glass-input text-xs resize-none"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
