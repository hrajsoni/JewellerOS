"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { SubscriptionBillingManager } from "../../components/settings/SubscriptionBillingManager";
import { useShowroom } from "../../context/ShowroomContext";

function BillingContent() {
  const { activeTenant } = useShowroom();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          Subscription &amp; Plan Billing
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          Manage your JewelBill showroom plan, 30-day evaluation status, promo codes, and GST billing.
        </p>
      </div>
      <SubscriptionBillingManager tenantId={activeTenant.id} />
    </div>
  );
}

export default function BillingPage() {
  return (
    <AppShell>
      <BillingContent />
    </AppShell>
  );
}
