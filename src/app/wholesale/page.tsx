"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { WholesaleManager } from "../../components/wholesale/WholesaleManager";
import { useShowroom } from "../../context/ShowroomContext";
import {
  CreateConsignmentMemoInput,
  B2BPartnerProfile,
  SettleLenDenInput,
  LocalWholesalePurchaseInput,
} from "../../modules/wholesale/types";
import {
  createConsignmentMemo,
  returnMemoItems,
  convertMemoToInvoice,
  settleLenDenMemo,
  recordLocalWholesalePurchase,
  saveB2BPartners,
} from "../../modules/wholesale/store";
import { neonApi } from "../../lib/neonApi";

function WholesaleContent() {
  const { memos, b2bPartners, activeTenant, refreshData, goldRate } = useShowroom();

  const handleIssueMemo = async (input: CreateConsignmentMemoInput) => {
    const res = await neonApi.wholesaleAction(activeTenant.id, "issue_memo", input);
    if (!res) {
      createConsignmentMemo(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleReturnMemoItems = async (memoId: string, itemIds: string[]) => {
    const res = await neonApi.updateMemoStatus("return", memoId, itemIds);
    if (!res) {
      returnMemoItems(memoId, itemIds, activeTenant.id);
    }
    await refreshData();
  };

  const handleConvertMemoToInvoice = async (memoId: string, itemIds: string[], invoiceNum: string) => {
    const res = await neonApi.updateMemoStatus("convert", memoId, itemIds, invoiceNum);
    if (!res) {
      convertMemoToInvoice(memoId, itemIds, invoiceNum, activeTenant.id);
    }
    await refreshData();
  };

  const handleSettleLenDen = async (memoId: string, input: SettleLenDenInput) => {
    const res = await neonApi.settleWholesaleLenDen(memoId, input);
    if (!res) {
      settleLenDenMemo(memoId, input, activeTenant.id);
    }
    await refreshData();
  };

  const handleLocalPurchase = async (input: LocalWholesalePurchaseInput) => {
    const res = await neonApi.wholesaleAction(activeTenant.id, "local_purchase", input);
    if (!res) {
      recordLocalWholesalePurchase(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleAddPartner = async (
    partner: Omit<B2BPartnerProfile, "id" | "totalMemoCount" | "activeMemoValue" | "totalPurchasedValue">
  ) => {
    const res = await neonApi.wholesaleAction(activeTenant.id, "add_partner", partner);
    if (!res) {
      const newPartner: B2BPartnerProfile = {
        ...partner,
        id: `partner-${Date.now()}`,
        totalMemoCount: 0,
        activeMemoValue: 0,
        totalPurchasedValue: 0,
      };
      saveB2BPartners([newPartner, ...b2bPartners], activeTenant.id);
    }
    await refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Wholesale Len-Den & Approval Memos (थोक लेन-देन व जांगड़)</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Track live dispatched gold out with jewellers, settle partial returns with piece-wise wastage/tunch billing, and inward local purchases cleanly.
        </p>
      </div>

      <WholesaleManager
        memos={memos}
        partners={b2bPartners}
        onIssueMemo={handleIssueMemo}
        onReturnMemoItems={handleReturnMemoItems}
        onConvertMemoToInvoice={handleConvertMemoToInvoice}
        onSettleLenDen={handleSettleLenDen}
        onLocalPurchase={handleLocalPurchase}
        onAddPartner={handleAddPartner}
        shopName={activeTenant.businessName}
        currentGoldRate={goldRate}
        tenantId={activeTenant.id}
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
