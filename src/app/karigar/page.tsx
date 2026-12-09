"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { KarigarManager } from "../../components/karigar/KarigarManager";
import { useShowroom } from "../../context/ShowroomContext";
import {
  IssueMetalInput,
  ReceiveOrnamentInput,
  PayLabourInput,
  CreateJobCardInput,
  JobCardStatus,
} from "../../modules/karigar/types";
import {
  addKarigar,
  issueMetalToKarigar,
  receiveOrnamentFromKarigar,
  payLabourToKarigar,
  createJobCard,
  updateJobCardStatus,
} from "../../modules/karigar/store";
import { neonApi } from "../../lib/neonApi";

function KarigarContent() {
  const { karigars, karigarTxns, jobCards, activeTenant, refreshData } = useShowroom();

  const handleAddKarigar = async (input: {
    name: string;
    phone: string;
    workshopCity: string;
    specialty: string;
    notes?: string;
  }) => {
    const res = await neonApi.karigarAction(activeTenant.id, "add_karigar", input);
    if (!res) {
      addKarigar(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleIssueMetal = async (input: IssueMetalInput) => {
    const res = await neonApi.karigarAction(activeTenant.id, "issue_metal", input);
    if (!res) {
      issueMetalToKarigar(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleReceiveOrnament = async (input: ReceiveOrnamentInput) => {
    const res = await neonApi.karigarAction(activeTenant.id, "receive_ornament", input);
    if (!res) {
      receiveOrnamentFromKarigar(input, activeTenant.id);
    }
    await refreshData();
  };

  const handlePayLabour = async (input: PayLabourInput) => {
    const res = await neonApi.karigarAction(activeTenant.id, "pay_labour", input);
    if (!res) {
      payLabourToKarigar(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleCreateJobCard = async (input: CreateJobCardInput) => {
    const res = await neonApi.karigarAction(activeTenant.id, "create_job_card", input);
    if (!res) {
      createJobCard(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleUpdateJobCardStatus = async (jobCardId: string, status: JobCardStatus, huid?: string) => {
    const res = await neonApi.updateJobCardStatus(jobCardId, status, huid);
    if (!res) {
      updateJobCardStatus(jobCardId, status, huid, activeTenant.id);
    }
    await refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Karigar & Bullion Manufacturing Ledger</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          24K pure bullion issuance, Ghat/wastage reconciliation, artisan job cards, and hallmarking progress.
        </p>
      </div>

      <KarigarManager
        karigars={karigars}
        transactions={karigarTxns}
        jobCards={jobCards}
        onAddKarigar={handleAddKarigar}
        onIssueMetal={handleIssueMetal}
        onReceiveOrnament={handleReceiveOrnament}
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
