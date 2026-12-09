"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { SettingsManager } from "../../components/settings/SettingsManager";
import { useShowroom } from "../../context/ShowroomContext";
import { ShowroomMasterSettings } from "../../modules/settings/types";
import { saveShowroomSettings } from "../../modules/settings/store";
import { neonApi } from "../../lib/neonApi";

function SettingsContent() {
  const { showroomSettings, activeTenant, refreshData, setGoldRate, setSilverRate } = useShowroom();

  const handleSettingsUpdated = async (updated: ShowroomMasterSettings) => {
    const res = await neonApi.updateSettings(updated);
    if (!res) {
      saveShowroomSettings(updated, activeTenant.id);
    }
    if (updated.defaultGoldRate24k > 0) setGoldRate(updated.defaultGoldRate24k);
    if (updated.defaultSilverRateKg > 0) setSilverRate(updated.defaultSilverRateKg);
    await refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Showroom Settings & Subscription Billing</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Store master identity, thermal printer templates, cloud backups, multi-branch setup, and Razorpay SaaS plan management.
        </p>
      </div>

      <SettingsManager
        initialSettings={showroomSettings}
        tenantId={activeTenant.id}
        onSettingsUpdated={handleSettingsUpdated}
        onRestoreCompleted={() => void refreshData()}
      />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <AppShell>
      <SettingsContent />
    </AppShell>
  );
}
