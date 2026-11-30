"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { SettingsManager } from "../../components/settings/SettingsManager";
import { useShowroom } from "../../context/ShowroomContext";
import { ShowroomMasterSettings } from "../../modules/settings/types";
import { saveShowroomSettings } from "../../modules/settings/store";

function SettingsContent() {
  const { showroomSettings, activeTenant, refreshData } = useShowroom();

  const handleSettingsUpdated = (updated: ShowroomMasterSettings) => {
    saveShowroomSettings(updated, activeTenant.id);
    void refreshData();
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
