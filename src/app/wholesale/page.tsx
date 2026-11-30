"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { WholesaleManager } from "../../components/wholesale/WholesaleManager";
import { useShowroom } from "../../context/ShowroomContext";
import { CreateConsignmentMemoInput, B2BPartnerProfile } from "../../modules/wholesale/types";
import { createConsignmentMemo, returnMemoItems, convertMemoToInvoice, saveB2BPartners } from "../../modules/wholesale/store";

function WholesaleContent() {
  const { memos, b2bPartners, activeTenant, refreshData } = useShowroom();

  const handleIssueMemo = (input: CreateConsignmentMemoInput) => {
    createConsignmentMemo(input, activeTenant.id);
    void refreshData();
  };

  const handleReturnMemoItems = (memoId: string, itemIds: string[]) => {
    returnMemoItems(memoId, itemIds, activeTenant.id);
    void refreshData();
  };

  const handleConvertMemoToInvoice = (memoId: string, itemIds: string[], invoiceNum: string) => {
    convertMemoToInvoice(memoId, itemIds, invoiceNum, activeTenant.id);
    void refreshData();
  };

  const handleAddPartner = (partner: Omit<B2BPartnerProfile, "id" | "totalMemoCount" | "activeMemoValue" | "totalPurchasedValue">) => {
    const newPartner: B2BPartnerProfile = {
      ...partner,
      id: `partner-${Date.now()}`,
      totalMemoCount: 0,
      activeMemoValue: 0,
      totalPurchasedValue: 0,
    };
    saveB2BPartners([newPartner, ...b2bPartners], activeTenant.id);
    void refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Wholesale & Consignment Memos (कच्चा/पक्का चालान)</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          B2B jewellery approval memos, consignment tracking, sales conversions, and WhatsApp memo dispatches.
        </p>
      </div>

      <WholesaleManager
        memos={memos}
        partners={b2bPartners}
        onIssueMemo={handleIssueMemo}
        onReturnMemoItems={handleReturnMemoItems}
        onConvertMemoToInvoice={handleConvertMemoToInvoice}
        onAddPartner={handleAddPartner}
        shopName={activeTenant.businessName}
      />
    </div>
  );
}

export default function WholesalePage() {
  return (
    <AppShell>
      <WholesaleContent />
    </AppShell>
  );
}
