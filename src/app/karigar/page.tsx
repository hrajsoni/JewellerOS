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

function KarigarContent() {
  const { karigars, karigarTxns, jobCards, activeTenant, refreshData } = useShowroom();

  const handleAddKarigar = (input: {
    name: string;
    phone: string;
    workshopCity: string;
    specialty: string;
    notes?: string;
  }) => {
    addKarigar(input, activeTenant.id);
    void refreshData();
  };

  const handleIssueMetal = (input: IssueMetalInput) => {
    issueMetalToKarigar(input, activeTenant.id);
    void refreshData();
  };

  const handleReceiveOrnament = (input: ReceiveOrnamentInput) => {
    receiveOrnamentFromKarigar(input, activeTenant.id);
    void refreshData();
  };

  const handlePayLabour = (input: PayLabourInput) => {
    payLabourToKarigar(input, activeTenant.id);
    void refreshData();
  };

  const handleCreateJobCard = (input: CreateJobCardInput) => {
    createJobCard(input, activeTenant.id);
    void refreshData();
  };

  const handleUpdateJobCardStatus = (jobCardId: string, status: JobCardStatus, huid?: string) => {
    updateJobCardStatus(jobCardId, status, huid, activeTenant.id);
    void refreshData();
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
