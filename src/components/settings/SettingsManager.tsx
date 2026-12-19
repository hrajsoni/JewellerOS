"use client";

import React, { useState } from "react";
import {
  ShowroomMasterSettings,
  BranchConfig,
  BackupDataSnapshot,
  CloudBackupConfig,
  CloudBackupProvider,
  CloudBackupSchedule,
} from "../../modules/settings/types";
import {
  saveShowroomSettings,
  generateTenantBackupJSON,
  restoreTenantFromJSON,
  triggerCloudBackupSync,
} from "../../modules/settings/store";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassBadge } from "../glass/GlassBadge";
import { ThemeSelector } from "../glass/ThemeSelector";
import { useShowroom } from "../../context/ShowroomContext";
import {
  Settings,
  Store,
  Printer,
  Barcode,
  Building2,
  Database,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  FileText,
  MapPin,
  Phone,
  Mail,
  Plus,
  Trash2,
  Cloud,
  RefreshCw,
  Server,
  Globe,
  Sparkles,
  Palette,
  MessageCircle,
} from "lucide-react";
import { SubscriptionBillingManager } from "./SubscriptionBillingManager";
import { BrandStudioTab } from "./BrandStudioTab";
import { BillStudioTab } from "./BillStudioTab";
import { TagStudioTab } from "./TagStudioTab";
import { ExperienceStudioTab } from "./ExperienceStudioTab";

export type SettingsTab =
  | "profile"
  | "brand"
  | "invoice"
  | "barcode"
  | "experience"
  | "branches"
  | "backup"
  | "subscription";

export interface SettingsManagerProps {
  initialSettings: ShowroomMasterSettings;
  tenantId: string;
  onSettingsUpdated?: (settings: ShowroomMasterSettings) => void;
  onRestoreCompleted?: () => void;
}

export const SettingsManager: React.FC<SettingsManagerProps> = ({
  initialSettings,
  tenantId,
  onSettingsUpdated,
  onRestoreCompleted,
}) => {
  const { theme, setThemeMode } = useShowroom();
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [settings, setSettings] = useState<ShowroomMasterSettings>(initialSettings);
  const [saveSuccess, setSaveSuccess] = useState(false);

  React.useEffect(() => {
    setSettings(initialSettings);
  }, [initialSettings]);

  // Backup & Restore State
  const [restoreJSON, setRestoreJSON] = useState("");
  const [restoreResult, setRestoreResult] = useState<{
    success: boolean;
    message: string;
    recordCounts?: Record<string, number>;
  } | null>(null);

  // Cloud Disaster Recovery State
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [syncResult, setSyncResult] = useState<{
    success: boolean;
    message: string;
    timestamp: string;
  } | null>(null);

  const defaultCloudBackup: CloudBackupConfig = {
    enabled: false,
    provider: "aws_s3",
    schedule: "daily",
    endpointUrl: "https://s3.ap-south-1.amazonaws.com/sarafa-backups/jaipur-main",
    apiKey: "",
    targetBucket: "sarafa-backups-jaipur",
    lastSyncStatus: "IDLE",
  };

  const handleSave = () => {
    const saved = saveShowroomSettings(settings, tenantId);
    setSettings(saved);
    setSaveSuccess(true);
    if (onSettingsUpdated) onSettingsUpdated(saved);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleDownloadBackup = () => {
    const snapshot = generateTenantBackupJSON(tenantId, settings.businessName);
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(snapshot, null, 2));
    const downloadAnchor = document.createElement("a");
    const timestamp = new Date().toISOString().split("T")[0];
    const cleanName = settings.businessName.replace(/[^a-zA-Z0-9]/g, "_");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `JewelleryOS_${cleanName}_Backup_${timestamp}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleRestoreSubmit = () => {
    try {
      const parsed: BackupDataSnapshot = JSON.parse(restoreJSON);
      const res = restoreTenantFromJSON(parsed, tenantId);
      setRestoreResult(res);
      if (res.success && onRestoreCompleted) {
        onRestoreCompleted();
      }
    } catch (e: any) {
      setRestoreResult({
        success: false,
        message: "Invalid JSON format: " + e.message,
      });
    }
  };

  const handleTriggerCloudSync = async () => {
    setSyncingCloud(true);
    setSyncResult(null);
    try {
      const activeCloudConfig = settings.cloudBackup || defaultCloudBackup;
      const res = await triggerCloudBackupSync(tenantId, activeCloudConfig);
      setSyncResult(res);
      if (res.success) {
        setSettings((prev) => ({
          ...prev,
          cloudBackup: {
            ...activeCloudConfig,
            lastSyncAt: res.timestamp,
            lastSyncStatus: "SUCCESS",
            lastSyncMessage: res.message,
          },
        }));
      }
    } catch (err: any) {
      setSyncResult({
        success: false,
        message: err?.message || "Cloud backup sync failed",
        timestamp: new Date().toISOString(),
      });
    } finally {
      setSyncingCloud(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Settings Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Showroom Settings &amp; Business Configuration
          </h1>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Tenant ID: <span className="font-mono font-semibold text-[var(--accent-gold-text)]">{tenantId}</span> · Isolated database partition for {settings.businessName}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {saveSuccess && (
            <span className="text-xs text-[var(--accent-emerald)] font-medium flex items-center gap-1">
              <CheckCircle2 size={14} /> Profile Saved Successfully
            </span>
          )}
          <GlassButton variant="primary" size="sm" onClick={handleSave}>
            Save Showroom Profile
          </GlassButton>
        </div>
      </div>

      {/* Settings Navigation Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-white/[0.06] overflow-x-auto pb-1 text-xs">
        {[
          { key: "profile", label: "Showroom & Legal BIS", icon: Store },
          { key: "brand", label: "Brand & Logo Studio", icon: Palette },
          { key: "invoice", label: "Bill & Print Studio", icon: Printer },
          { key: "barcode", label: "Tag Designer Studio", icon: Barcode },
          { key: "experience", label: "WhatsApp, Rates & Shortcuts", icon: MessageCircle },
          { key: "branches", label: "Multi-Branch & Vaults", icon: Building2 },
          { key: "backup", label: "Data Vault & Backup", icon: Database },
          { key: "subscription", label: "JewelBill Plan & Billing", icon: Sparkles },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as SettingsTab)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-lg font-medium transition-all whitespace-nowrap ${
              activeTab === tab.key
                ? "bg-white/[0.06] text-[#DFC488] border-b-2 border-[#C5A059]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.02]"
            }`}
          >
            <tab.icon size={14} />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* ============================================================== */}
      {/* TAB 1: SHOWROOM IDENTITY & LEGAL METADATA                      */}
      {/* ============================================================== */}
      {activeTab === "profile" && (
        <div className="space-y-6">
          <div className="p-5 rounded-2xl glass-panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Liquid Glass Theme Finish
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Choose between Ivory Gold, Obsidian Gold, Forest Emerald &amp; Warm Cream, or Midnight Sapphire &amp; Platinum.
                </p>
              </div>
            </div>
            <ThemeSelector theme={theme} onSelectTheme={setThemeMode} variant="grid" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block flex items-center gap-1.5">
              <Store size={14} className="text-[#C5A059]" />
              Showroom Identity & Bill Header
            </span>
            <GlassInput
              label="Trade / Showroom Name"
              value={settings.businessName}
              onChange={(e) => setSettings({ ...settings, businessName: e.target.value })}
            />
            <GlassInput
              label="Legal Firm Name (for Tax & Banking)"
              value={settings.legalFirmName}
              onChange={(e) => setSettings({ ...settings, legalFirmName: e.target.value })}
            />
            <GlassInput
              label="Brand Tagline"
              value={settings.tagline}
              onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
            />
            <GlassInput
              label="Contact Phone"
              value={settings.phone}
              onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
            />
            <GlassInput
              label="WhatsApp Support Number (for 1-Click Receipts)"
              value={settings.whatsappSupport}
              onChange={(e) => setSettings({ ...settings, whatsappSupport: e.target.value })}
            />
            <GlassInput
              label="Official Email"
              value={settings.email}
              onChange={(e) => setSettings({ ...settings, email: e.target.value })}
            />
            <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-3 gap-3">
              <GlassInput
                label="Default Making %"
                type="number"
                step="0.5"
                suffixSymbol="%"
                value={String(settings.defaultMakingPercentage ?? 16)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultMakingPercentage: parseFloat(e.target.value) || 0,
                  })
                }
              />
              <GlassInput
                label="Default 24K Rate ₹/10g"
                type="number"
                prefixSymbol="₹"
                value={String(settings.defaultGoldRate24k ?? 150000)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultGoldRate24k: parseFloat(e.target.value) || 0,
                  })
                }
              />
              <GlassInput
                label="Default Silver ₹/kg"
                type="number"
                prefixSymbol="₹"
                value={String(settings.defaultSilverRateKg ?? 95000)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultSilverRateKg: parseFloat(e.target.value) || 0,
                  })
                }
              />
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-[var(--accent-emerald)]" />
              Statutory & Tax Compliance
            </span>
            <GlassInput
              label="Shop GSTIN / Tax ID"
              value={settings.gstin}
              onChange={(e) => setSettings({ ...settings, gstin: e.target.value })}
            />
            <GlassInput
              label="State & Code"
              value={settings.stateCode}
              onChange={(e) => setSettings({ ...settings, stateCode: e.target.value })}
            />
            <GlassInput
              label="Registered Showroom Address"
              value={settings.address}
              onChange={(e) => setSettings({ ...settings, address: e.target.value })}
            />
            <GlassInput
              label="BIS Hallmark License Number (HUID)"
              value={settings.bisLicenseNumber}
              onChange={(e) => setSettings({ ...settings, bisLicenseNumber: e.target.value })}
            />
            <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.04] text-xs space-y-1.5">
              <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 size={13} /> Mandatory BIS Hallmarking Standards
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Under BIS Gold Hallmarking Order, every gold ornament sold must bear the 6-character laser HUID alphanumeric identifier.
              </p>
            </div>
          </div>
        </div>
        </div>
      )}

      {activeTab === "brand" && (
        <BrandStudioTab settings={settings} onChange={setSettings} />
      )}

      {/* ============================================================== */}
      {/* TAB 2: BILL & PRINT STUDIO                                     */}
      {/* ============================================================== */}
      {activeTab === "invoice" && (
        <BillStudioTab settings={settings} onChange={setSettings} />
      )}

      {/* ============================================================== */}
      {/* TAB 3: TAG DESIGNER STUDIO                                     */}
      {/* ============================================================== */}
      {activeTab === "barcode" && (
        <TagStudioTab settings={settings} onChange={setSettings} />
      )}

      {activeTab === "experience" && (
        <ExperienceStudioTab settings={settings} onChange={setSettings} />
      )}

      {/* ============================================================== */}
      {/* TAB 4: MULTI-BRANCH & VAULTS                                   */}
      {/* ============================================================== */}
      {activeTab === "branches" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Showroom Branches & Isolated Counter Terminals
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Multi-branch inventory allocation and local safe vault separation
              </p>
            </div>
            <GlassBadge variant="gold" size="sm">
              {settings.branches.length} Active Locations
            </GlassBadge>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {settings.branches.map((b, idx) => (
              <div
                key={b.branchCode}
                className="p-5 rounded-2xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-[#DFC488] bg-[#C5A059]/10 px-2 py-0.5 rounded">
                    {b.branchCode}
                  </span>
                  <GlassBadge variant={b.activeStatus ? "emerald" : "neutral"} size="sm">
                    {b.activeStatus ? "Operating" : "Inactive"}
                  </GlassBadge>
                </div>
                <h4 className="text-base font-bold text-[var(--text-primary)]">
                  {b.branchName}
                </h4>
                <div className="text-xs text-[var(--text-secondary)] space-y-1">
                  <div className="flex items-center gap-1.5">
                    <MapPin size={13} className="text-[var(--text-tertiary)]" /> {b.address}, {b.city}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Store size={13} className="text-[var(--text-tertiary)]" /> {b.counterTerminalCount} POS Counter Terminals
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck size={13} className="text-[var(--text-tertiary)]" /> Vault: {b.safeVaultName}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 5: DATA VAULT & OFFLINE BACKUP (JSON EXPORT / RESTORE)     */}
      {/* ============================================================== */}
      {activeTab === "backup" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* 1-Click JSON Snapshot Export */}
          <div className="p-6 rounded-2xl bg-[var(--surface-primary)] border border-white/[0.06] flex flex-col justify-between space-y-4">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block flex items-center gap-1.5">
                <Download size={14} className="text-[#C5A059]" />
                1-Click JSON Database Snapshot Export
              </span>
              <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">
                Download an immutable, complete snapshot of all showroom records: invoices, serialized inventory, customer ledgers, karigar accounts, suppliers, girvi pawn tickets, and double-entry cashbooks.
              </p>
              <div className="mt-4 p-3 rounded-xl bg-black/30 border border-white/[0.04] text-[11px] text-[var(--text-secondary)] space-y-1">
                <div>• Format: UTF-8 Standard JSON Schema (v2.0.0)</div>
                <div>• Encryption: Local browser isolation</div>
                <div>• Compatible for offline disaster recovery</div>
              </div>
            </div>
            <div>
              <GlassButton
                variant="primary"
                size="md"
                className="w-full justify-center"
                onClick={handleDownloadBackup}
                icon={<Download size={16} />}
              >
                Download Full Showroom Backup (.json)
              </GlassButton>
            </div>
          </div>

          {/* Database Restore from JSON */}
          <div className="p-6 rounded-2xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block flex items-center gap-1.5">
              <Upload size={14} className="text-[var(--accent-emerald)]" />
              Restore Database from JSON Snapshot
            </span>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Paste or upload a valid JewelleryOS backup snapshot to restore your showroom database:
            </p>
            <textarea
              rows={5}
              placeholder="Paste JSON snapshot text here..."
              value={restoreJSON}
              onChange={(e) => setRestoreJSON(e.target.value)}
              className="w-full p-3 rounded-xl bg-black/40 border border-white/[0.08] text-xs font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]"
            />
            {restoreResult && (
              <div
                className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                  restoreResult.success
                    ? "bg-emerald-500/10 border border-emerald-500/20 text-emerald-300"
                    : "bg-red-500/10 border border-red-500/20 text-red-300"
                }`}
              >
                {restoreResult.success ? <CheckCircle2 size={16} className="shrink-0 mt-0.5" /> : <AlertTriangle size={16} className="shrink-0 mt-0.5" />}
                <div>
                  <div className="font-semibold">{restoreResult.message}</div>
                  {restoreResult.recordCounts && (
                    <div className="text-[10px] mt-1 text-[var(--text-secondary)]">
                      Invoices: {restoreResult.recordCounts.invoices} · Stock: {restoreResult.recordCounts.stockItems} · Customers: {restoreResult.recordCounts.customers}
                    </div>
                  )}
                </div>
              </div>
            )}
            <GlassButton
              variant="secondary"
              size="sm"
              className="w-full justify-center"
              onClick={handleRestoreSubmit}
              icon={<Upload size={14} />}
            >
              Verify & Restore Database
            </GlassButton>
          </div>

          {/* Automated Cloud Disaster Recovery & Sync Section */}
          <div className="md:col-span-2 p-6 rounded-2xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-white/[0.06]">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1.5">
                  <Cloud size={15} className="text-[#C5A059]" />
                  Automated Cloud Disaster Recovery & Incremental Sync (DEF-023)
                </span>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Continuously replicates encrypted database snapshots to off-site cloud storage (AWS S3, Google Drive/GCS, or private Sarafa Webhook) for zero-loss recovery.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Auto-Sync Status:</span>
                <button
                  type="button"
                  onClick={() => {
                    const current = settings.cloudBackup || defaultCloudBackup;
                    setSettings({
                      ...settings,
                      cloudBackup: { ...current, enabled: !current.enabled },
                    });
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold tracking-wide transition-all ${
                    settings.cloudBackup?.enabled
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                      : "bg-white/[0.05] text-[var(--text-tertiary)] border border-white/[0.1]"
                  }`}
                >
                  {settings.cloudBackup?.enabled ? "● ENABLED" : "○ DISABLED"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <GlassSelect
                label="Cloud Storage Provider"
                value={settings.cloudBackup?.provider || "aws_s3"}
                onChange={(val) => {
                  const current = settings.cloudBackup || defaultCloudBackup;
                  setSettings({
                    ...settings,
                    cloudBackup: { ...current, provider: val as CloudBackupProvider },
                  });
                }}
                options={[
                  { value: "aws_s3", label: "Amazon S3 Dedicated Bucket (ap-south-1)" },
                  { value: "google_drive", label: "Google Cloud Storage / Drive Vault" },
                  { value: "custom_webhook", label: "Sarafa Private Webhook Endpoint" },
                ]}
              />

              <GlassSelect
                label="Automated Backup Schedule"
                value={settings.cloudBackup?.schedule || "daily"}
                onChange={(val) => {
                  const current = settings.cloudBackup || defaultCloudBackup;
                  setSettings({
                    ...settings,
                    cloudBackup: { ...current, schedule: val as CloudBackupSchedule },
                  });
                }}
                options={[
                  { value: "daily", label: "Daily at Store Closing (23:59 IST)" },
                  { value: "hourly", label: "Hourly Continuous Snapshot" },
                  { value: "weekly", label: "Weekly Full Sarafa Archive" },
                ]}
              />

              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                  Target Bucket / Folder Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. sarafa-backups-jaipur"
                  value={settings.cloudBackup?.targetBucket || ""}
                  onChange={(e) => {
                    const current = settings.cloudBackup || defaultCloudBackup;
                    setSettings({
                      ...settings,
                      cloudBackup: { ...current, targetBucket: e.target.value },
                    });
                  }}
                  className="w-full p-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-xs font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                  Cloud Destination / Webhook URL
                </label>
                <input
                  type="text"
                  placeholder="https://s3.ap-south-1.amazonaws.com/sarafa-backups or https://api.sarafa-cloud.com/v1/sync"
                  value={settings.cloudBackup?.endpointUrl || ""}
                  onChange={(e) => {
                    const current = settings.cloudBackup || defaultCloudBackup;
                    setSettings({
                      ...settings,
                      cloudBackup: { ...current, endpointUrl: e.target.value },
                    });
                  }}
                  className="w-full p-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-xs font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                  Vault Secret / API Key Token
                </label>
                <input
                  type="password"
                  placeholder="••••••••••••••••"
                  value={settings.cloudBackup?.apiKey || ""}
                  onChange={(e) => {
                    const current = settings.cloudBackup || defaultCloudBackup;
                    setSettings({
                      ...settings,
                      cloudBackup: { ...current, apiKey: e.target.value },
                    });
                  }}
                  className="w-full p-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-xs font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]"
                />
              </div>
            </div>

            {/* Cloud Sync Execution & Status Row */}
            <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-t border-white/[0.06]">
              <div className="flex items-center gap-3">
                <GlassBadge
                  variant={
                    settings.cloudBackup?.lastSyncStatus === "SUCCESS"
                      ? "emerald"
                      : settings.cloudBackup?.lastSyncStatus === "FAILED"
                      ? "neutral"
                      : "gold"
                  }
                  size="sm"
                >
                  {settings.cloudBackup?.lastSyncStatus || "IDLE"}
                </GlassBadge>
                <span className="text-[11px] text-[var(--text-tertiary)] font-mono">
                  {settings.cloudBackup?.lastSyncAt
                    ? `Last Sync: ${new Date(settings.cloudBackup.lastSyncAt).toLocaleString("en-IN")}`
                    : "Never synced to cloud"}
                </span>
                {settings.cloudBackup?.lastSyncMessage && (
                  <span className="text-[11px] text-[var(--text-secondary)] hidden lg:inline">
                    · {settings.cloudBackup.lastSyncMessage}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <GlassButton
                  variant="gold-outline"
                  size="sm"
                  onClick={handleTriggerCloudSync}
                  disabled={syncingCloud}
                  icon={<RefreshCw size={14} className={syncingCloud ? "animate-spin" : ""} />}
                >
                  {syncingCloud ? "Syncing to Cloud Vault..." : "Test & Sync Cloud Backup Now"}
                </GlassButton>
              </div>
            </div>

            {syncResult && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                  syncResult.success
                    ? "bg-emerald-500/10 border border-emerald-500/20 text-emerald-300"
                    : "bg-red-500/10 border border-red-500/20 text-red-300"
                }`}
              >
                {syncResult.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                <span>{syncResult.message}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subscription & Billing Tab */}
      {activeTab === "subscription" && (
        <SubscriptionBillingManager tenantId={tenantId} />
      )}
    </div>
  );
};
