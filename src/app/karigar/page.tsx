"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../components/layout/AppShell";
import { KarigarManager } from "../../components/karigar/KarigarManager";
import { useShowroom } from "../../context/ShowroomContext";
import {
  Karigar,
  KarigarTransaction,
  JobCard,
  IssueMetalInput,
  ReceiveOrnamentInput,
  ReturnScrapInput,
  WastageAdjustmentInput,
  PayLabourInput,
  CreateJobCardInput,
  JobCardStatus,
} from "../../modules/karigar/types";
import {
  createJobCard,
  updateJobCardStatus,
} from "../../modules/karigar/store";
import { neonApi } from "../../lib/neonApi";

async function postKarigarStrict(businessId: string, action: string, payload: unknown) {
  const res = await fetch("/api/karigar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ businessId, action, payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Karigar request failed (${res.status})`);
  }
  return data;
}

function KarigarContent() {
  const { karigars, karigarTxns, jobCards, stockItems, activeTenant, refreshData } = useShowroom();
  const [liveData, setLiveData] = useState<{
    karigars?: Karigar[];
    transactions?: KarigarTransaction[];
    jobCards?: JobCard[];
  }>({});

  const fetchLiveLedger = useCallback(async () => {
    try {
      const res = await fetch(`/api/karigar?tenantId=${encodeURIComponent(activeTenant.id)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success) {
        setLiveData({
          karigars: data.karigars,
          transactions: data.transactions,
          jobCards: data.jobCards,
        });
      }
    } catch {
      // Offline / local fallback uses ShowroomContext values
    }
  }, [activeTenant.id]);

  useEffect(() => {
    fetchLiveLedger();
  }, [fetchLiveLedger, karigars.length, karigarTxns.length, jobCards.length]);

  const syncAll = async () => {
    await refreshData();
    await fetchLiveLedger();
  };

  const handleAddKarigar = async (input: {
    name: string;
    phone: string;
    workshopCity: string;
    specialty: string;
    notes?: string;
  }) => {
    const res = await neonApi.karigarActionStrict(activeTenant.id, "add_karigar", input);
    if (!res.ok) throw new Error(res.error);
    await syncAll();
  };

  const handleIssueMetal = async (input: IssueMetalInput) => {
    const res = await neonApi.karigarActionStrict(activeTenant.id, "issue_metal", input);
    if (!res.ok) throw new Error(res.error);
    await syncAll();
  };

  const handleReceiveOrnament = async (input: ReceiveOrnamentInput) => {
    const res = await neonApi.karigarActionStrict(activeTenant.id, "receive_ornament", input);
    if (!res.ok) throw new Error(res.error);
    await syncAll();
  };

  const handleReturnScrap = async (input: ReturnScrapInput) => {
    await postKarigarStrict(activeTenant.id, "return_scrap", input);
    await syncAll();
  };

  const handleAdjustWastage = async (input: WastageAdjustmentInput) => {
    await postKarigarStrict(activeTenant.id, "wastage_adjustment", input);
    await syncAll();
  };

  const handlePayLabour = async (input: PayLabourInput) => {
    const res = await neonApi.karigarActionStrict(activeTenant.id, "pay_labour", input);
    if (!res.ok) throw new Error(res.error);
    await syncAll();
  };

  const handleCreateJobCard = async (input: CreateJobCardInput) => {
    const res = await neonApi.karigarAction(activeTenant.id, "create_job_card", input);
    if (!res) {
      createJobCard(input, activeTenant.id);
    }
    await syncAll();
  };

  const handleUpdateJobCardStatus = async (jobCardId: string, status: JobCardStatus, huid?: string) => {
    const res = await neonApi.updateJobCardStatus(jobCardId, status, huid);
    if (!res) {
      updateJobCardStatus(jobCardId, status, huid, activeTenant.id);
    }
    await syncAll();
  };

  const vaultStock = stockItems.filter(
    (s) => s.status === "in_showcase" || s.status === "in_vault"
  );

  return (
    <div className="space-y-6">
      <KarigarManager
        karigars={liveData.karigars ?? karigars}
        transactions={liveData.transactions ?? karigarTxns}
        jobCards={liveData.jobCards ?? jobCards}
        vaultStockItems={vaultStock}
        onAddKarigar={handleAddKarigar}
        onIssueMetal={handleIssueMetal}
        onReceiveOrnament={handleReceiveOrnament}
        onReturnScrap={handleReturnScrap}
        onAdjustWastage={handleAdjustWastage}
        onPayLabour={handlePayLabour}
        onCreateJobCard={handleCreateJobCard}
        onUpdateJobCardStatus={handleUpdateJobCardStatus}
        shopName={activeTenant.businessName}
        tenantId={activeTenant.id}
      />
    </div>
  );
}

export default function KarigarPage() {
  return (
    <AppShell>
      <KarigarContent />
    </AppShell>
  );
}
