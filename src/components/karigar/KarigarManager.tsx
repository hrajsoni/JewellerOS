"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Karigar,
  KarigarTransaction,
  IssueMetalInput,
  ReceiveOrnamentInput,
  ReturnScrapInput,
  WastageAdjustmentInput,
  PayLabourInput,
  JobCard,
  CreateJobCardInput,
  JobCardStatus,
  KarigarReconciliationStatement,
  generateKarigarWhatsAppText,
} from "../../modules/karigar/types";
import { StockItem } from "../../modules/inventory/types";
import { AlertCircle, AlertTriangle, RotateCcw, ClipboardCheck } from "lucide-react";
import {
  getSavedJobCards,
  createJobCard as storeCreateJobCard,
  updateJobCardStatus as storeUpdateJobCardStatus,
  returnScrapFromKarigar as storeReturnScrap,
  adjustWastageForKarigar as storeAdjustWastage,
} from "../../modules/karigar/store";
import {
  buildAllKarigarReconciliations,
  computeFineWeight,
  computeJobCardOverdueStatus,
  resolveMetalFineness,
} from "../../modules/karigar/reconciliation";
import { formatINR, formatGrams } from "../../lib/formatters";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassInput } from "../glass/GlassInput";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassDialog } from "../glass/GlassDialog";
import {
  Hammer,
  Plus,
  Search,
  Phone,
  MapPin,
  CheckCircle2,
  Calendar,
  MessageCircle,
  FileText,
  ShieldCheck,
} from "lucide-react";

export interface KarigarManagerProps {
  karigars: Karigar[];
  transactions: KarigarTransaction[];
  jobCards?: JobCard[];
  vaultStockItems?: StockItem[];
  onAddKarigar: (input: {
    name: string;
    phone: string;
    workshopCity: string;
    specialty: string;
    notes?: string;
  }) => Promise<void> | void;
  onIssueMetal: (input: IssueMetalInput) => Promise<void> | void;
  onReceiveOrnament: (input: ReceiveOrnamentInput) => Promise<void> | void;
  onReturnScrap?: (input: ReturnScrapInput) => Promise<void> | void;
  onAdjustWastage?: (input: WastageAdjustmentInput) => Promise<void> | void;
  onPayLabour: (input: PayLabourInput) => Promise<void> | void;
  onCreateJobCard?: (input: CreateJobCardInput) => void;
  onUpdateJobCardStatus?: (jobCardId: string, status: JobCardStatus, huid?: string) => void;
  shopName: string;
  tenantId?: string;
}

function calcFinePreview(
  netWeightStr: string,
  metal: "gold" | "silver",
  purity: string
): string {
  try {
    const net = parseFloat(netWeightStr);
    if (!Number.isFinite(net) || net <= 0) return "0.000";
    const ratio = resolveMetalFineness({ metal, purity });
    return computeFineWeight(net, ratio).toFixed(3);
  } catch {
    const net = parseFloat(netWeightStr) || 0;
    return (net * 0.9167).toFixed(3);
  }
}

export const KarigarManager: React.FC<KarigarManagerProps> = ({
  karigars,
  transactions,
  jobCards: initialJobCards,
  vaultStockItems = [],
  onAddKarigar,
  onIssueMetal,
  onReceiveOrnament,
  onReturnScrap,
  onAdjustWastage,
  onPayLabour,
  onCreateJobCard,
  onUpdateJobCardStatus,
  shopName,
  tenantId,
}) => {
  const [activeTab, setActiveTab] = useState<
    "directory" | "jobcards" | "transactions" | "reconciliation"
  >("directory");
  const [searchQuery, setSearchQuery] = useState("");
  const [karigarError, setKarigarError] = useState<string | null>(null);

  // Job Cards internal state (synchronized with prop or local store)
  const [jobCards, setJobCards] = useState<JobCard[]>(() => {
    return initialJobCards || getSavedJobCards(tenantId);
  });

  useEffect(() => {
    if (initialJobCards) {
      setJobCards(initialJobCards);
    } else {
      setJobCards(getSavedJobCards(tenantId));
    }
  }, [initialJobCards, tenantId]);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isIssueModalOpen, setIsIssueModalOpen] = useState(false);
  const [isReceiveModalOpen, setIsReceiveModalOpen] = useState(false);
  const [isScrapModalOpen, setIsScrapModalOpen] = useState(false);
  const [isWastageModalOpen, setIsWastageModalOpen] = useState(false);
  const [isPayLabourModalOpen, setIsPayLabourModalOpen] = useState(false);
  const [isJobCardModalOpen, setIsJobCardModalOpen] = useState(false);
  const [reconcileStatement, setReconcileStatement] =
    useState<KarigarReconciliationStatement | null>(null);
  const [selectedKarigar, setSelectedKarigar] = useState<Karigar | null>(null);

  // Add Karigar State
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("+91 ");
  const [newCity, setNewCity] = useState("Jaipur");
  const [newSpecialty, setNewSpecialty] = useState("Plain Gold Bangles & Chains");
  const [newNotes, setNewNotes] = useState("");

  // Issue Metal State
  const [issueMetalType, setIssueMetalType] = useState<"gold" | "silver">("gold");
  const [issueSourceStockId, setIssueSourceStockId] = useState("");
  const [issueGrossWeight, setIssueGrossWeight] = useState("50.0");
  const [issuePurity, setIssuePurity] = useState("24K Fine Bar (99.9%)");
  const [issueFineWeight, setIssueFineWeight] = useState("50.0");
  const [issueOrderName, setIssueOrderName] = useState("22K Bangle Set Order");
  const [issueJobCardId, setIssueJobCardId] = useState("");
  const [issueNotes, setIssueNotes] = useState("");

  // Receive Goods State
  const [rcvMetalType, setRcvMetalType] = useState<"gold" | "silver">("gold");
  const [rcvOrnamentName, setRcvOrnamentName] = useState("22K Finished Bangles");
  const [rcvGrossWeight, setRcvGrossWeight] = useState("48.5");
  const [rcvStoneWeight, setRcvStoneWeight] = useState("0");
  const [rcvOtherDeductions, setRcvOtherDeductions] = useState("0");
  const [rcvNetWeight, setRcvNetWeight] = useState("48.5");
  const [rcvPurity, setRcvPurity] = useState("22K (916)");
  const [rcvFineDeduction, setRcvFineDeduction] = useState("44.460");
  const [rcvWastageGrams, setRcvWastageGrams] = useState("0");
  const [rcvWastageApprovedById, setRcvWastageApprovedById] = useState("");
  const [rcvMakingValue, setRcvMakingValue] = useState("15");
  const [rcvLabourCharges, setRcvLabourCharges] = useState("8500");
  const [rcvJobCardId, setRcvJobCardId] = useState("");
  const [rcvBarcode, setRcvBarcode] = useState("");
  const [rcvHuid, setRcvHuid] = useState("");
  const [rcvIsFinalBatch, setRcvIsFinalBatch] = useState(false);
  const [rcvNotes, setRcvNotes] = useState("");

  // Return Scrap State
  const [scrapMetalType, setScrapMetalType] = useState<"gold" | "silver">("gold");
  const [scrapGrossWeight, setScrapGrossWeight] = useState("2.0");
  const [scrapPurity, setScrapPurity] = useState("22K (916)");
  const [scrapFineWeight, setScrapFineWeight] = useState("1.833");
  const [scrapJobCardId, setScrapJobCardId] = useState("");
  const [scrapTargetStockId, setScrapTargetStockId] = useState("");
  const [scrapNotes, setScrapNotes] = useState("");

  // Wastage Adjustment State
  const [wastageMetalType, setWastageMetalType] = useState<"gold" | "silver">("gold");
  const [wastageGramsInput, setWastageGramsInput] = useState("0.500");
  const [wastageJobCardId, setWastageJobCardId] = useState("");
  const [wastageApprovedByIdInput, setWastageApprovedByIdInput] = useState("");
  const [wastageMarkCompleted, setWastageMarkCompleted] = useState(false);
  const [wastageNotes, setWastageNotes] = useState("");

  // Pay Labour State
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"Cash" | "UPI" | "Bank">("Cash");
  const [payType, setPayType] = useState<"LABOUR_SETTLEMENT" | "CASH_ADVANCE">("LABOUR_SETTLEMENT");
  const [payNotes, setPayNotes] = useState("");

  // New Job Card State
  const [jcKarigarId, setJcKarigarId] = useState(karigars[0]?.id || "");
  const [jcCustomerName, setJcCustomerName] = useState("");
  const [jcCustomerPhone, setJcCustomerPhone] = useState("");
  const [jcCategory, setJcCategory] = useState("Bangles");
  const [jcTitle, setJcTitle] = useState("");
  const [jcDescription, setJcDescription] = useState("");
  const [jcMetal, setJcMetal] = useState<"gold" | "silver">("gold");
  const [jcTargetGross, setJcTargetGross] = useState("45.0");
  const [jcTargetNet, setJcTargetNet] = useState("44.0");
  const [jcPurity, setJcPurity] = useState("22K (916)");
  const [jcIssuedFine, setJcIssuedFine] = useState("45.0");
  const [jcDeliveryDate, setJcDeliveryDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0]
  );
  const [jcLabourRate, setJcLabourRate] = useState("450");
  const [jcLabourType, setJcLabourType] = useState<"per_gram" | "fixed">("per_gram");
  const [jcAllowedWastage, setJcAllowedWastage] = useState("1.2");
  const [jcNotes, setJcNotes] = useState("");

  // Reconciliation & Overdue computations
  const reconciliations = useMemo(
    () => buildAllKarigarReconciliations(karigars, transactions, jobCards),
    [karigars, transactions, jobCards]
  );
  const reconciliationByKarigar = useMemo(
    () => new Map(reconciliations.map((r) => [r.karigarId, r])),
    [reconciliations]
  );
  const totalOverdueOrders = useMemo(
    () => jobCards.filter((jc) => computeJobCardOverdueStatus(jc).isOverdue).length,
    [jobCards]
  );

  // Aggregates
  const totalGoldWithKarigars = karigars.reduce((sum, k) => sum + k.pureGoldBalanceGrams, 0);
  const totalSilverWithKarigars = karigars.reduce((sum, k) => sum + k.pureSilverBalanceGrams, 0);
  const totalLabourDue = karigars.reduce((sum, k) => sum + k.labourBalanceDue, 0);

  // Filtered lists
  const filteredKarigars = karigars.filter((k) => {
    const q = searchQuery.toLowerCase();
    return (
      k.name.toLowerCase().includes(q) ||
      k.phone.includes(q) ||
      k.specialty.toLowerCase().includes(q) ||
      k.workshopCity.toLowerCase().includes(q)
    );
  });

  const filteredJobCards = jobCards.filter((jc) => {
    const q = searchQuery.toLowerCase();
    return (
      jc.title.toLowerCase().includes(q) ||
      jc.jobCardNumber.toLowerCase().includes(q) ||
      jc.karigarName.toLowerCase().includes(q) ||
      (jc.customerName && jc.customerName.toLowerCase().includes(q)) ||
      jc.category.toLowerCase().includes(q)
    );
  });

  // Action handlers
  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onAddKarigar({
      name: newName,
      phone: newPhone,
      workshopCity: newCity,
      specialty: newSpecialty,
      notes: newNotes,
    });
    setIsAddModalOpen(false);
    setNewName("");
  };

  const handleIssueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKarigar) return;
    setKarigarError(null);
    try {
      await onIssueMetal({
        karigarId: selectedKarigar.id,
        metal: issueMetalType,
        grossWeight: parseFloat(issueGrossWeight) || 0,
        purity: issuePurity,
        fineWeight: parseFloat(issueFineWeight) || 0,
        ornamentOrderName: issueOrderName,
        sourceStockItemId: issueSourceStockId || undefined,
        jobCardId: issueJobCardId || undefined,
        notes: issueNotes,
        idempotencyKey: `kgr-iss-${Date.now()}`,
      });
      setIsIssueModalOpen(false);
    } catch (err) {
      setKarigarError(err instanceof Error ? err.message : "Failed to issue metal");
    }
  };

  const handleReceiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKarigar) return;
    setKarigarError(null);
    try {
      await onReceiveOrnament({
        karigarId: selectedKarigar.id,
        metal: rcvMetalType,
        ornamentName: rcvOrnamentName,
        grossWeight: parseFloat(rcvGrossWeight) || 0,
        stoneWeight: parseFloat(rcvStoneWeight) || 0,
        otherDeductions: parseFloat(rcvOtherDeductions) || 0,
        netWeight: parseFloat(rcvNetWeight) || 0,
        purity: rcvPurity,
        fineWeightDeducted: parseFloat(rcvFineDeduction) || 0,
        fineReturned: parseFloat(rcvFineDeduction) || 0,
        wastageGrams: parseFloat(rcvWastageGrams) || 0,
        wastageApprovedById: rcvWastageApprovedById.trim() || undefined,
        makingValue: parseFloat(rcvMakingValue) || 15,
        labourCharges: parseFloat(rcvLabourCharges) || 0,
        jobCardId: rcvJobCardId || undefined,
        barcode: rcvBarcode.trim() || undefined,
        huid: rcvHuid.trim() || undefined,
        isFinalBatch: rcvIsFinalBatch,
        notes: rcvNotes,
        idempotencyKey: `kgr-rcv-${Date.now()}`,
      });
      setIsReceiveModalOpen(false);
      setRcvWastageGrams("0");
      setRcvWastageApprovedById("");
      setRcvBarcode("");
      setRcvHuid("");
      setRcvIsFinalBatch(false);
    } catch (err) {
      setKarigarError(err instanceof Error ? err.message : "Failed to receive ornament");
    }
  };

  const handleScrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKarigar) return;
    setKarigarError(null);
    try {
      const payload: ReturnScrapInput = {
        karigarId: selectedKarigar.id,
        metal: scrapMetalType,
        grossWeight: parseFloat(scrapGrossWeight) || 0,
        netWeight: parseFloat(scrapGrossWeight) || 0,
        purity: scrapPurity,
        fineWeight: parseFloat(scrapFineWeight) || 0,
        jobCardId: scrapJobCardId || undefined,
        targetStockItemId: scrapTargetStockId || undefined,
        notes: scrapNotes,
        idempotencyKey: `kgr-scr-${Date.now()}`,
      };
      if (onReturnScrap) {
        await onReturnScrap(payload);
      } else {
        storeReturnScrap(payload, tenantId);
      }
      setIsScrapModalOpen(false);
      setScrapNotes("");
    } catch (err) {
      setKarigarError(err instanceof Error ? err.message : "Failed to record scrap return");
    }
  };

  const handleWastageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKarigar) return;
    setKarigarError(null);
    try {
      const payload: WastageAdjustmentInput = {
        karigarId: selectedKarigar.id,
        metal: wastageMetalType,
        wastageGrams: parseFloat(wastageGramsInput) || 0,
        jobCardId: wastageJobCardId || undefined,
        wastageApprovedById: wastageApprovedByIdInput.trim() || undefined,
        markCompleted: wastageMarkCompleted,
        notes: wastageNotes,
        idempotencyKey: `kgr-wst-${Date.now()}`,
      };
      if (onAdjustWastage) {
        await onAdjustWastage(payload);
      } else {
        storeAdjustWastage(payload, tenantId);
      }
      setIsWastageModalOpen(false);
      setWastageApprovedByIdInput("");
      setWastageNotes("");
      setWastageMarkCompleted(false);
    } catch (err) {
      setKarigarError(err instanceof Error ? err.message : "Failed to record wastage adjustment");
    }
  };

  const handlePayLabourSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKarigar || !payAmount) return;
    setKarigarError(null);
    try {
      await onPayLabour({
        karigarId: selectedKarigar.id,
        amount: parseFloat(payAmount) || 0,
        paymentMethod: payMethod,
        paymentType: payType,
        notes: payNotes,
        idempotencyKey: `kgr-pay-${Date.now()}`,
      });
      setIsPayLabourModalOpen(false);
      setPayAmount("");
    } catch (err) {
      setKarigarError(err instanceof Error ? err.message : "Failed to record labour payment");
    }
  };

  const handleCreateJobCardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const assigned = karigars.find((k) => k.id === jcKarigarId);
    const karigarName = assigned ? assigned.name : "Assigned Karigar";

    const input: CreateJobCardInput = {
      karigarId: jcKarigarId,
      karigarName,
      customerName: jcCustomerName.trim() || undefined,
      customerPhone: jcCustomerPhone.trim() || undefined,
      category: jcCategory,
      title: jcTitle.trim(),
      description: jcDescription.trim(),
      metal: jcMetal,
      targetGrossWeight: parseFloat(jcTargetGross) || 0,
      targetNetWeight: parseFloat(jcTargetNet) || 0,
      purity: jcPurity,
      issuedFineWeightGrams: parseFloat(jcIssuedFine) || 0,
      expectedDeliveryDate: jcDeliveryDate,
      labourRate: parseFloat(jcLabourRate) || 0,
      labourType: jcLabourType,
      allowedWastagePercent: parseFloat(jcAllowedWastage) || 0,
      notes: jcNotes.trim() || undefined,
    };

    if (onCreateJobCard) {
      onCreateJobCard(input);
    } else {
      const created = storeCreateJobCard(input, tenantId);
      setJobCards((prev) => [created, ...prev]);
    }

    setIsJobCardModalOpen(false);
    setJcTitle("");
    setJcDescription("");
  };

  const handleStatusChange = (jobCardId: string, status: JobCardStatus, huid?: string) => {
    if (onUpdateJobCardStatus) {
      onUpdateJobCardStatus(jobCardId, status, huid);
    } else {
      storeUpdateJobCardStatus(jobCardId, status, huid, tenantId);
      setJobCards((prev) =>
        prev.map((jc) => (jc.id === jobCardId ? { ...jc, status, huid: huid || jc.huid } : jc))
      );
    }
  };

  const dispatchWhatsAppStatement = (karigar: Karigar) => {
    const karigarTxns = transactions.filter((t) => t.karigarId === karigar.id);
    const message = generateKarigarWhatsAppText(karigar, shopName, karigarTxns);
    const cleanPhone = karigar.phone.replace(/[^0-9]/g, "");
    const encoded = encodeURIComponent(message);
    window.open(`https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`, "_blank");
  };

  return (
    <div className="w-full space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]">
              <Hammer size={18} />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Karigar &amp; Chitthi Ledger (कारीगर चिट्ठी बही)
            </h1>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            24K pure bullion balances, Sona Diya / Maal Aaya passbook, ghat/wastage &amp; artisan labour for {shopName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="gold-outline"
            size="sm"
            icon={<FileText size={15} />}
            onClick={() => setIsJobCardModalOpen(true)}
          >
            + New Job Card (नया जॉब कार्ड)
          </GlassButton>
          <GlassButton
            variant="primary"
            size="sm"
            icon={<Plus size={15} />}
            onClick={() => setIsAddModalOpen(true)}
          >
            + Add Karigar (कारीगर)
          </GlassButton>
        </div>
      </div>

      {/* Aggregate Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Pure Gold with Karigars (कारीगर के पास शुद्ध सोना)
          </span>
          <div className="text-2xl font-semibold text-[#DFC488] num-tabular">
            {formatGrams(totalGoldWithKarigars)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Across {karigars.length} active artisan workshops
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Active Job Cards (सक्रिय निर्माण आदेश)
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular flex items-center gap-2">
            <span>
              {jobCards.filter((jc) => jc.status !== "delivered" && jc.status !== "cancelled").length}{" "}
              Orders
            </span>
            {totalOverdueOrders > 0 && (
              <GlassBadge variant="coral" size="sm">
                {totalOverdueOrders} Overdue
              </GlassBadge>
            )}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            {jobCards.filter((jc) => jc.status === "in_production").length} currently in casting &amp; setting
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Labour Balance Due (बकाया मज़दूरी)
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-coral)] num-tabular">
            {formatINR(totalLabourDue)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Unsettled making charges owed
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Pure Silver Balance (कारीगर के पास चांदी)
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular">
            {formatGrams(totalSilverWithKarigars)}
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] block">
            Silversmith fine balance
          </span>
        </div>
      </div>

      {totalOverdueOrders > 0 && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-3 text-xs text-red-300">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-red-400 shrink-0" />
            <span>
              <strong>{totalOverdueOrders} manufacturing Job Card{totalOverdueOrders > 1 ? "s are" : " is"} overdue</strong> past expected delivery date. Review artisan custody &amp; follow up.
            </span>
          </div>
          <button
            onClick={() => setActiveTab("jobcards")}
            className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 font-semibold shrink-0"
          >
            View Overdue →
          </button>
        </div>
      )}

      {/* Tabs and Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06]">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-black/20 border border-white/[0.04] text-xs">
          <button
            onClick={() => setActiveTab("directory")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "directory"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Artisans &amp; Balances ({karigars.length})
          </button>
          <button
            onClick={() => setActiveTab("jobcards")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "jobcards"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Job Cards ({jobCards.length}){totalOverdueOrders > 0 ? ` · ${totalOverdueOrders} Overdue` : ""}
          </button>
          <button
            onClick={() => setActiveTab("reconciliation")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "reconciliation"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Reconciliation Statements
          </button>
          <button
            onClick={() => setActiveTab("transactions")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "transactions"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Bullion Ledger ({transactions.length})
          </button>
        </div>

        <div className="relative flex-1 max-w-xs">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none"
          />
          <input
            type="text"
            placeholder="Search karigar, job card, ornament..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-black/30 border border-white/[0.08] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]/60"
          />
        </div>
      </div>

      {/* View 1: Karigar Directory ("Chitthi Passbook" View) */}
      {activeTab === "directory" && (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text-primary)]">
              Chitthi Passbook (कारीगर चिट्ठी बही): Issue metal, receive finished batches, recover scrap &amp; approve ghat/wastage.
            </span>
            <span className="text-[var(--text-tertiary)]">
              {filteredKarigars.length} Artisans Listed
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredKarigars.map((k) => {
              const stmt = reconciliationByKarigar.get(k.id);
              return (
              <div
                key={k.id}
                className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent-brand)]/40 transition-all space-y-3.5"
              >
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <h3 className="font-semibold text-sm text-[var(--text-primary)]">
                      {k.name}
                    </h3>
                    <div className="text-[11px] text-[var(--accent-brand)] font-medium mt-0.5">
                      {k.specialty}
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)] flex items-center gap-1 mt-1">
                      <MapPin size={10} /> {k.workshopCity} · <Phone size={10} /> {k.phone}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <GlassBadge variant={k.status === "active" ? "emerald" : "neutral"} size="sm">
                      {k.status}
                    </GlassBadge>
                    {stmt && stmt.overdueJobCardsCount > 0 && (
                      <GlassBadge variant="coral" size="sm">
                        {stmt.overdueJobCardsCount} Overdue
                      </GlassBadge>
                    )}
                  </div>
                </div>

                {/* Chitthi Balances Highlight */}
                <div className="grid grid-cols-3 gap-2 p-3 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)]">
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">
                      Gold Custody
                    </span>
                    <div className="text-xs font-bold font-mono text-[var(--accent-brand)]">
                      {formatGrams(k.pureGoldBalanceGrams)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">
                      Silver Custody
                    </span>
                    <div className="text-xs font-bold font-mono text-[var(--text-primary)]">
                      {formatGrams(k.pureSilverBalanceGrams)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">
                      {k.labourBalanceDue < 0 ? "Cash Advance" : "Majdoori Due"}
                    </span>
                    <div className={`text-xs font-bold font-mono ${k.labourBalanceDue < 0 ? "text-blue-400" : "text-[var(--accent-coral)]"}`}>
                      {formatINR(Math.abs(k.labourBalanceDue))}
                    </div>
                  </div>
                </div>

                {stmt && (
                  <div className="text-[10px] text-[var(--text-tertiary)] flex items-center justify-between px-1 font-mono">
                    <span>
                      Iss: {stmt.gold.issuedFineGrams.toFixed(2)}g | Rcv: {stmt.gold.finishedOrnamentFineGrams.toFixed(2)}g | Scr: {stmt.gold.scrapReturnedFineGrams.toFixed(2)}g | Ghat: {stmt.gold.approvedWastageGrams.toFixed(2)}g
                    </span>
                  </div>
                )}

                {/* Primary 1-Tap Passbook Actions */}
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <GlassButton
                    variant="primary"
                    size="sm"
                    className="text-[11px] py-1.5 px-2 font-semibold"
                    onClick={() => {
                      setKarigarError(null);
                      setSelectedKarigar(k);
                      setIsIssueModalOpen(true);
                    }}
                    title="Issue raw gold bar or alloy to karigar"
                  >
                    Sona Diya (दिया)
                  </GlassButton>
                  <GlassButton
                    variant="secondary"
                    size="sm"
                    className="text-[11px] py-1.5 px-2 font-semibold"
                    onClick={() => {
                      setKarigarError(null);
                      setSelectedKarigar(k);
                      setIsReceiveModalOpen(true);
                    }}
                    title="Receive completed ornaments from karigar"
                  >
                    Maal Aaya (आया)
                  </GlassButton>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <GlassButton
                    variant="ghost"
                    size="sm"
                    icon={<RotateCcw size={12} />}
                    className="text-[11px] py-1 px-1.5 font-medium text-amber-400"
                    onClick={() => {
                      setKarigarError(null);
                      setSelectedKarigar(k);
                      setIsScrapModalOpen(true);
                    }}
                    title="Record returned scrap / kut from artisan"
                  >
                    Scrap Return
                  </GlassButton>
                  <GlassButton
                    variant="ghost"
                    size="sm"
                    icon={<AlertTriangle size={12} />}
                    className="text-[11px] py-1 px-1.5 font-medium text-orange-400"
                    onClick={() => {
                      setKarigarError(null);
                      setSelectedKarigar(k);
                      setIsWastageModalOpen(true);
                    }}
                    title="Approve or adjust manufacturing wastage (Ghat)"
                  >
                    Wastage / Ghat
                  </GlassButton>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <GlassButton
                    variant="ghost"
                    size="sm"
                    className="text-[11px] py-1 px-1.5 font-medium text-emerald-600 dark:text-emerald-400"
                    onClick={() => {
                      setKarigarError(null);
                      setSelectedKarigar(k);
                      setPayAmount(Math.max(0, k.labourBalanceDue).toString());
                      setIsPayLabourModalOpen(true);
                    }}
                    title="Pay making charges to karigar"
                  >
                    Pay Majdoori
                  </GlassButton>
                  <GlassButton
                    variant="ghost"
                    size="sm"
                    icon={<ClipboardCheck size={12} />}
                    className="text-[11px] py-1 px-1.5 font-medium text-[#DFC488]"
                    onClick={() => {
                      if (stmt) setReconcileStatement(stmt);
                    }}
                    title="View full metal & labour reconciliation statement"
                  >
                    Reconcile
                  </GlassButton>
                  <GlassButton
                    variant="ghost"
                    size="sm"
                    icon={<MessageCircle size={13} className="text-[#25D366]" />}
                    className="text-[11px] py-1 px-1.5 font-medium text-[#25D366] hover:bg-[#25D366]/10"
                    onClick={() => dispatchWhatsAppStatement(k)}
                    title="Send Karigar hisab statement on WhatsApp"
                  >
                    WhatsApp
                  </GlassButton>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* View 2: Manufacturing Job Cards */}
      {activeTab === "jobcards" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredJobCards.length === 0 ? (
              <div className="col-span-full py-12 text-center text-xs text-[var(--text-tertiary)] bg-[var(--surface-primary)] rounded-xl border border-white/[0.06]">
                No job cards found. Click &quot;+ New Job Card&quot; to issue custom ornament orders.
              </div>
            ) : (
              filteredJobCards.map((jc) => {
                const overdue = computeJobCardOverdueStatus(jc);
                const issuedFine = jc.issuedFineWeightGrams || 0;
                const returnedFine = jc.returnedFineWeightGrams || 0;
                const remainingFine = Math.max(0, Number((issuedFine - returnedFine).toFixed(3)));
                const statusVariant: "emerald" | "gold" | "coral" | "neutral" =
                  jc.status === "completed" || jc.status === "delivered"
                    ? "emerald"
                    : jc.status === "in_production"
                    ? "gold"
                    : jc.status === "cancelled"
                    ? "coral"
                    : "neutral";

                return (
                  <div
                    key={jc.id}
                    className={`p-5 rounded-xl bg-[var(--surface-primary)] border transition-all space-y-3 ${
                      overdue.isOverdue
                        ? "border-red-500/50 hover:border-red-400"
                        : "border-white/[0.06] hover:border-[#C5A059]/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#DFC488]">
                            {jc.jobCardNumber}
                          </span>
                          <span className="text-[10px] text-[var(--text-tertiary)] font-mono">
                            {jc.category}
                          </span>
                        </div>
                        <h4 className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">
                          {jc.title}
                        </h4>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <GlassBadge variant={statusVariant} size="sm">
                          {jc.status.replace("_", " ")}
                        </GlassBadge>
                        {overdue.isOverdue && (
                          <GlassBadge variant="coral" size="sm">
                            OVERDUE {overdue.daysOverdue}d
                          </GlassBadge>
                        )}
                        {!overdue.isOverdue && overdue.severity === "due_soon" && (
                          <GlassBadge variant="gold" size="sm">
                            Due in {overdue.daysRemaining}d
                          </GlassBadge>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                      {jc.description}
                    </p>

                    <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-black/40 border border-white/[0.04] text-[11px]">
                      <div>
                        <span className="text-[10px] text-[var(--text-tertiary)] block">
                          Assigned Artisan
                        </span>
                        <span className="font-medium text-[var(--text-primary)]">
                          {jc.karigarName}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[var(--text-tertiary)] block">
                          Target Net Wt (Purity)
                        </span>
                        <span className="font-mono font-bold text-[#DFC488]">
                          {jc.targetNetWeight.toFixed(3)}g ({jc.purity})
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[var(--text-tertiary)] block">
                          Custody (Iss / Ret / Bal)
                        </span>
                        <span className="font-mono text-[var(--text-primary)]">
                          {issuedFine.toFixed(3)} / {returnedFine.toFixed(3)} /{" "}
                          <strong className="text-[#DFC488]">{remainingFine.toFixed(3)}g</strong>
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[var(--text-tertiary)] block">
                          Due Date (Allowed Ghat {jc.allowedWastagePercent}%)
                        </span>
                        <span
                          className={`font-mono flex items-center gap-1 ${
                            overdue.isOverdue ? "text-red-400 font-semibold" : "text-[var(--text-primary)]"
                          }`}
                        >
                          <Calendar size={10} /> {new Date(jc.expectedDeliveryDate).toLocaleDateString("en-IN")}
                        </span>
                      </div>
                    </div>

                    {jc.customerName && (
                      <div className="text-[10px] text-[var(--text-tertiary)] flex items-center gap-1">
                        <span>For Client:</span>
                        <strong className="text-[var(--text-secondary)]">{jc.customerName}</strong>
                        {jc.customerPhone && <span>({jc.customerPhone})</span>}
                      </div>
                    )}

                    {jc.huid && (
                      <div className="flex items-center gap-1 text-[11px] text-[var(--accent-emerald)] font-mono">
                        <ShieldCheck size={12} /> BIS HUID: {jc.huid}
                      </div>
                    )}

                    {/* Status Advance Controls */}
                    <div className="flex items-center justify-between pt-1 border-t border-white/[0.04] text-xs">
                      <span className="text-[10px] text-[var(--text-tertiary)]">Status:</span>
                      <div className="flex items-center gap-1">
                        {jc.status === "created" && (
                          <button
                            onClick={() => handleStatusChange(jc.id, "in_production")}
                            className="px-2 py-0.5 rounded text-[10px] font-medium bg-[#C5A059]/20 text-[#DFC488] hover:bg-[#C5A059]/30"
                          >
                            Start Production →
                          </button>
                        )}
                        {jc.status === "in_production" && (
                          <button
                            onClick={() => handleStatusChange(jc.id, "hallmarking")}
                            className="px-2 py-0.5 rounded text-[10px] font-medium bg-blue-500/20 text-blue-300 hover:bg-blue-500/30"
                          >
                            Send for BIS Hallmarking →
                          </button>
                        )}
                        {jc.status === "hallmarking" && (
                          <button
                            onClick={() => {
                              const huidPrompt = prompt("Enter BIS Hallmarking HUID (6-digit alphanumeric):");
                              if (huidPrompt === null) return;
                              const trimmed = huidPrompt.trim().toUpperCase();
                              if (!trimmed) return;
                              handleStatusChange(jc.id, "completed", trimmed);
                            }}
                            className="px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--accent-emerald)]/20 text-[var(--accent-emerald)] hover:bg-[var(--accent-emerald)]/30"
                          >
                            Complete &amp; Verify HUID ✓
                          </button>
                        )}
                        {jc.status === "completed" && (
                          <button
                            onClick={() => handleStatusChange(jc.id, "delivered")}
                            className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                          >
                            Mark Delivered
                          </button>
                        )}
                        {jc.status === "delivered" && (
                          <span className="text-[10px] text-[var(--accent-emerald)] font-semibold flex items-center gap-1">
                            <CheckCircle2 size={11} /> Delivered
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* View 3: Artisan Reconciliation Statements */}
      {activeTab === "reconciliation" && (
        <GlassPanel className="p-0 overflow-hidden">
          <div className="p-4 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <h3 className="font-semibold text-[var(--text-primary)]">
                Artisan Metal &amp; Labour Reconciliation (Issued = Finished + Scrap + Approved Wastage + Remaining Custody)
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Audit custody balances across Gold/Silver work orders, scrap recovery, approved ghat, and overdue manufacturing.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[11px] bg-white/[0.01]">
                  <th className="py-3 px-4 font-semibold">Artisan</th>
                  <th className="py-3 px-4 font-semibold text-right">Gold Issued</th>
                  <th className="py-3 px-4 font-semibold text-right">Finished Goods</th>
                  <th className="py-3 px-4 font-semibold text-right">Scrap Returned</th>
                  <th className="py-3 px-4 font-semibold text-right">Approved Wastage</th>
                  <th className="py-3 px-4 font-semibold text-right">Remaining Custody</th>
                  <th className="py-3 px-4 font-semibold text-right">Labour Due</th>
                  <th className="py-3 px-4 font-semibold text-center">Overdue</th>
                  <th className="py-3 px-4 font-semibold text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {reconciliations.map((r) => (
                  <tr key={r.karigarId} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4 font-semibold text-[var(--text-primary)]">
                      {r.karigarName}
                      {r.silver.ledgerBalanceGrams > 0 && (
                        <div className="text-[10px] font-mono text-[var(--text-tertiary)]">
                          Silver Bal: {r.silver.ledgerBalanceGrams.toFixed(3)}g
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#DFC488]">
                      {r.gold.issuedFineGrams.toFixed(3)}g
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-400">
                      {r.gold.finishedOrnamentFineGrams.toFixed(3)}g
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-amber-300">
                      {r.gold.scrapReturnedFineGrams.toFixed(3)}g
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-orange-300">
                      {r.gold.approvedWastageGrams.toFixed(3)}g
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-[var(--text-primary)]">
                      {r.gold.ledgerBalanceGrams.toFixed(3)}g
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[var(--accent-coral)]">
                      {formatINR(r.labourBalanceDueINR)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {r.overdueJobCardsCount > 0 ? (
                        <GlassBadge variant="coral" size="sm">
                          {r.overdueJobCardsCount} Overdue
                        </GlassBadge>
                      ) : (
                        <GlassBadge variant="emerald" size="sm">
                          On Track
                        </GlassBadge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => setReconcileStatement(r)}
                        className="px-2.5 py-1 rounded bg-[#C5A059]/20 text-[#DFC488] hover:bg-[#C5A059]/30 text-[11px] font-medium"
                      >
                        Statement
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassPanel>
      )}

      {/* View 4: Transactions History */}
      {activeTab === "transactions" && (
        <GlassPanel className="p-0 overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[11px] bg-white/[0.01]">
                  <th className="py-3 px-4 font-semibold">Date &amp; Txn</th>
                  <th className="py-3 px-4 font-semibold">Karigar</th>
                  <th className="py-3 px-4 font-semibold">Type</th>
                  <th className="py-3 px-4 font-semibold">Item / Job Card</th>
                  <th className="py-3 px-4 font-semibold text-right">Fine Metal Impact</th>
                  <th className="py-3 px-4 font-semibold text-right">Labour / Payment</th>
                  <th className="py-3 px-4 font-semibold">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-[var(--text-tertiary)]">
                      No karigar transactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  transactions.map((t) => (
                    <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 px-4 font-mono">
                        <div>{new Date(t.date).toLocaleDateString("en-IN")}</div>
                        <div className="text-[10px] text-[var(--text-tertiary)]">{t.voucherNumber || t.id}</div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[var(--text-primary)]">
                        {t.karigarName}
                      </td>
                      <td className="py-3 px-4">
                        <GlassBadge
                          variant={
                            t.type === "issue_metal"
                              ? "gold"
                              : t.type === "receive_ornament"
                              ? "emerald"
                              : t.type === "wastage_adjustment"
                              ? "coral"
                              : "neutral"
                          }
                          size="sm"
                        >
                          {t.type === "issue_metal"
                            ? "Metal Issued (निकासी)"
                            : t.type === "receive_ornament"
                            ? "Goods Received (जमा)"
                            : t.type === "return_scrap"
                            ? "Scrap Returned (वापसी)"
                            : t.type === "wastage_adjustment"
                            ? "Wastage Approved (घाटा)"
                            : "Labour Paid (भुगतान)"}
                        </GlassBadge>
                      </td>
                      <td className="py-3 px-4 text-[var(--text-primary)]">
                        <div>{t.ornamentName || "Fine Bullion"}</div>
                        {(t.huid || t.wastageGrams) && (
                          <div className="text-[10px] text-[var(--text-tertiary)] font-mono">
                            {t.huid ? `HUID: ${t.huid}` : ""}
                            {t.huid && t.wastageGrams ? " · " : ""}
                            {t.wastageGrams ? `Ghat: ${t.wastageGrams.toFixed(3)}g` : ""}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold">
                        {t.fineWeightDelta > 0 ? (
                          <span className="text-[#DFC488]">+{formatGrams(t.fineWeightDelta)}</span>
                        ) : t.fineWeightDelta < 0 ? (
                          <span className="text-[var(--accent-emerald)]">
                            {formatGrams(t.fineWeightDelta)}
                          </span>
                        ) : (
                          <span className="text-[var(--text-tertiary)]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {t.labourAmount ? (
                          <span className="text-[var(--accent-coral)] font-semibold">
                            +{formatINR(t.labourAmount)}
                          </span>
                        ) : t.paymentAmount ? (
                          <span className="text-[var(--accent-emerald)] font-semibold">
                            -{formatINR(t.paymentAmount)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-[var(--text-tertiary)] max-w-xs truncate">
                        {t.notes || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="block md:hidden divide-y divide-white/[0.05]">
            {transactions.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-tertiary)]">
                No karigar transactions recorded yet.
              </div>
            ) : (
              transactions.map((t) => (
                <div key={t.id} className="p-4 space-y-2.5 hover:bg-white/[0.01]">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-xs text-[var(--text-primary)]">
                        {t.karigarName}
                      </div>
                      <div className="text-[10px] text-[var(--text-tertiary)] font-mono">
                        {new Date(t.date).toLocaleDateString("en-IN")} · {t.voucherNumber || t.id}
                      </div>
                    </div>
                    <GlassBadge
                      variant={
                        t.type === "issue_metal"
                          ? "gold"
                          : t.type === "receive_ornament"
                          ? "emerald"
                          : t.type === "wastage_adjustment"
                          ? "coral"
                          : "neutral"
                      }
                      size="sm"
                    >
                      {t.type === "issue_metal"
                        ? "Metal Issued"
                        : t.type === "receive_ornament"
                        ? "Ornament Rcvd"
                        : t.type === "return_scrap"
                        ? "Scrap Rtn"
                        : t.type === "wastage_adjustment"
                        ? "Wastage"
                        : "Labour Paid"}
                    </GlassBadge>
                  </div>

                  <div className="p-2.5 rounded-lg bg-black/30 border border-white/[0.04] flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">{t.ornamentName || "Fine Metal"}</span>
                    <div className="font-mono text-right">
                      {t.fineWeightDelta !== 0 && (
                        <span
                          className={
                            t.fineWeightDelta > 0
                              ? "text-[#DFC488] font-bold"
                              : "text-[var(--accent-emerald)] font-bold"
                          }
                        >
                          {t.fineWeightDelta > 0
                            ? `+${formatGrams(t.fineWeightDelta)}`
                            : formatGrams(t.fineWeightDelta)}
                        </span>
                      )}
                      {t.labourAmount ? (
                        <span className="text-[var(--accent-coral)] font-bold ml-2">
                          +{formatINR(t.labourAmount)}
                        </span>
                      ) : t.paymentAmount ? (
                        <span className="text-[var(--accent-emerald)] font-bold ml-2">
                          -{formatINR(t.paymentAmount)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {t.notes && (
                    <div className="text-[10px] text-[var(--text-tertiary)] italic">
                      {t.notes}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </GlassPanel>
      )}

      {/* Modal 1: Add Karigar */}
      {isAddModalOpen && (
        <GlassDialog
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          title="Add New Karigar (नया कारीगर खाता)"
          description="Register artisan profile, specialization, and workshop contact."
          maxWidth="md"
        >
          <form onSubmit={handleAddSubmit} className="space-y-4 text-xs">
            <GlassInput
              label="Karigar Full Name *"
              placeholder="e.g. Gopal Babu (Bengali Master)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Mobile Phone *"
                placeholder="+91 98290 12345"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                required
              />
              <GlassInput
                label="Workshop City / Mohalla"
                placeholder="Jaipur (Johari Bazar)"
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
              />
            </div>
            <GlassInput
              label="Manufacturing Specialty"
              placeholder="e.g. Plain Gold Bangles, Kundan Meena, Casting Chains"
              value={newSpecialty}
              onChange={(e) => setNewSpecialty(e.target.value)}
            />
            <GlassInput
              label="Internal Notes"
              placeholder="Allowed wastage %, billing terms..."
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsAddModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Save Karigar
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 2: Create Job Card */}
      {isJobCardModalOpen && (
        <GlassDialog
          isOpen={isJobCardModalOpen}
          onClose={() => setIsJobCardModalOpen(false)}
          title="Create Manufacturing Job Card (नया निर्माण आदेश)"
          description="Issue custom ornament design order to an artisan with target weights & allowed wastage."
          maxWidth="lg"
        >
          <form onSubmit={handleCreateJobCardSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassSelect
                label="Assign to Karigar *"
                value={jcKarigarId}
                onChange={(val) => setJcKarigarId(val)}
                options={karigars.map((k) => ({
                  value: k.id,
                  label: k.name,
                  badge: k.specialty,
                }))}
              />

              <GlassSelect
                label="Ornament Category *"
                value={jcCategory}
                onChange={(val) => setJcCategory(val)}
                options={[
                  { value: "Bangles", label: "Bangles (कंगन / चूड़ियां)" },
                  { value: "Necklace", label: "Necklace / Choker (हार)" },
                  { value: "Ring", label: "Rings / Angoothi (अंगूठी)" },
                  { value: "Chains", label: "Chains / Mangalsutra (चेन)" },
                  { value: "Earrings", label: "Earrings / Jhumki (झुमकी)" },
                  { value: "Kundan Meena", label: "Kundan Meena Jadau (जड़ाऊ)" },
                  { value: "Silver Utensils", label: "Silver Utensils / Idols (बर्तन/मूर्ति)" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Job Card Title *"
                placeholder="e.g. 22K Traditional Die Bangles (4 pcs)"
                value={jcTitle}
                onChange={(e) => setJcTitle(e.target.value)}
                required
              />
              <GlassInput
                label="Customer Reference (Optional)"
                placeholder="e.g. Mrs. Sunita Sharma (+91 98290...)"
                value={jcCustomerName}
                onChange={(e) => setJcCustomerName(e.target.value)}
              />
            </div>

            <GlassInput
              label="Design Specifications & Details *"
              placeholder="e.g. Floral motif, 2-6 size, heavy safety clasp, syndicate uncut polki..."
              value={jcDescription}
              onChange={(e) => setJcDescription(e.target.value)}
              required
            />

            <div className="grid grid-cols-3 gap-3">
              <GlassInput
                label="Target Gross Wt (g) *"
                type="number"
                step="0.001"
                value={jcTargetGross}
                onChange={(e) => setJcTargetGross(e.target.value)}
                required
              />
              <GlassInput
                label="Target Net Wt (g) *"
                type="number"
                step="0.001"
                value={jcTargetNet}
                onChange={(e) => setJcTargetNet(e.target.value)}
                required
              />
              <GlassSelect
                label="Target Purity *"
                value={jcPurity}
                onChange={(val) => setJcPurity(val)}
                options={[
                  { value: "22K (916)", label: "22K (916 BIS Hallmark)", dotColor: "#D99B26" },
                  { value: "18K (750)", label: "18K (750 Diamond Setting)", dotColor: "#E07A38" },
                  { value: "24K (999)", label: "24K (999 Fine Bullion)", dotColor: "#B67B14" },
                  { value: "14K (585)", label: "14K (585 Daily Wear)", dotColor: "#94A3B8" },
                  { value: "925 Sterling", label: "925 Sterling Silver", dotColor: "#CBD5E1" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <GlassInput
                label="Initial Fine Gold Issued (g)"
                type="number"
                step="0.001"
                value={jcIssuedFine}
                onChange={(e) => setJcIssuedFine(e.target.value)}
              />
              <GlassInput
                label="Agreed Labour (₹) *"
                type="number"
                value={jcLabourRate}
                onChange={(e) => setJcLabourRate(e.target.value)}
                required
              />
              <GlassSelect
                label="Labour Type"
                value={jcLabourType}
                onChange={(val) => setJcLabourType(val as any)}
                options={[
                  { value: "per_gram", label: "₹ Per Gram (प्रति ग्राम)", badge: "/g" },
                  { value: "fixed", label: "Fixed Lump Sum (एकमुश्त)", badge: "₹" },
                ]}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Allowed Wastage Ghat (%)"
                type="number"
                step="0.1"
                value={jcAllowedWastage}
                onChange={(e) => setJcAllowedWastage(e.target.value)}
              />
              <GlassInput
                label="Expected Delivery Date *"
                type="date"
                value={jcDeliveryDate}
                onChange={(e) => setJcDeliveryDate(e.target.value)}
                required
              />
            </div>

            <GlassInput
              label="Special Instructions / Sample Ref"
              placeholder="Reference sketch photo in ledger, urgent wedding order..."
              value={jcNotes}
              onChange={(e) => setJcNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsJobCardModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Create & Issue Job Card
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 3: Issue Metal to Karigar */}
      {isIssueModalOpen && selectedKarigar && (
        <GlassDialog
          isOpen={isIssueModalOpen}
          onClose={() => setIsIssueModalOpen(false)}
          title={`Issue Metal to ${selectedKarigar.name} (सोना/चांदी निकासी)`}
          description="Weigh and issue bullion bar or alloy for manufacturing orders."
          maxWidth="md"
        >
          <form onSubmit={handleIssueSubmit} className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06] flex justify-between items-center">
              <span className="text-[var(--text-secondary)]">Current Karigar Balance:</span>
              <span className="font-mono font-bold text-[#DFC488]">
                {formatGrams(selectedKarigar.pureGoldBalanceGrams)} Gold
              </span>
            </div>

            {karigarError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 flex items-center gap-2">
                <AlertCircle size={14} />
                <span>{karigarError}</span>
              </div>
            )}

            {vaultStockItems.length > 0 && (
              <GlassSelect
                label="Deduct From Vault / Bullion Lot (Optional Gold Conservation)"
                value={issueSourceStockId}
                onChange={(val) => {
                  setIssueSourceStockId(val);
                  const found = vaultStockItems.find((s) => s.id === val);
                  if (found) {
                    setIssueMetalType(found.metal);
                    setIssuePurity(found.purity);
                    setIssueGrossWeight(String(found.grossWeight));
                    setIssueFineWeight(String(found.fineWeight || found.netWeight));
                  }
                }}
                options={[
                  { value: "", label: "-- Direct Issue (No Vault Lot Selected) --" },
                  ...vaultStockItems.map((s) => ({
                    value: s.id,
                    label: `${s.name} · ${s.purity} (${(s.fineWeight || s.netWeight).toFixed(3)}g avail)`,
                  })),
                ]}
              />
            )}

            <div className="grid grid-cols-2 gap-3">
              <GlassSelect
                label="Metal"
                value={issueMetalType}
                onChange={(val) => setIssueMetalType(val as any)}
                options={[
                  { value: "gold", label: "Gold (सोना)", dotColor: "#D99B26" },
                  { value: "silver", label: "Silver (चांदी)", dotColor: "#94A3B8" },
                ]}
              />

              <GlassInput
                label="Purity / Form"
                placeholder="24K Fine Bar (99.9%)"
                value={issuePurity}
                onChange={(e) => setIssuePurity(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Gross Metal Weight (g) *"
                type="number"
                step="0.001"
                value={issueGrossWeight}
                onChange={(e) => {
                  setIssueGrossWeight(e.target.value);
                  setIssueFineWeight(calcFinePreview(e.target.value, issueMetalType, issuePurity));
                }}
                required
              />
              <GlassInput
                label="Pure Fine Weight Issued (g) *"
                type="number"
                step="0.001"
                value={issueFineWeight}
                onChange={(e) => setIssueFineWeight(e.target.value)}
                required
              />
            </div>

            <GlassSelect
              label="Link to Job Card (Optional)"
              value={issueJobCardId}
              onChange={(val) => {
                setIssueJobCardId(val);
                const matched = jobCards.find((jc) => jc.id === val);
                if (matched) {
                  setIssueOrderName(`Job Card #${matched.jobCardNumber} (${matched.title})`);
                }
              }}
              options={[
                { value: "", label: "-- No specific Job Card --" },
                ...jobCards
                  .filter((jc) => jc.karigarId === selectedKarigar.id)
                  .map((jc) => ({
                    value: jc.id,
                    label: `${jc.jobCardNumber}: ${jc.title}`,
                  })),
              ]}
            />

            <GlassInput
              label="Order Description / Job Slip"
              placeholder="e.g. Order #412 - 4 Pair 22K Bangles"
              value={issueOrderName}
              onChange={(e) => setIssueOrderName(e.target.value)}
              required
            />

            <GlassInput
              label="Delivery Deadline / Remarks"
              placeholder="Expected back by 2nd October..."
              value={issueNotes}
              onChange={(e) => setIssueNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsIssueModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Confirm Metal Issue
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 4: Receive Goods from Karigar */}
      {isReceiveModalOpen && selectedKarigar && (
        <GlassDialog
          isOpen={isReceiveModalOpen}
          onClose={() => setIsReceiveModalOpen(false)}
          title={`Receive Finished Ornaments from ${selectedKarigar.name} (माल जमा)`}
          description="Weigh finished goods, record partial or final batches, adjust Ghat (घाटा), and inward to stock."
          maxWidth="lg"
        >
          <form onSubmit={handleReceiveSubmit} className="space-y-4 text-xs">
            {karigarError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 flex items-center gap-2">
                <AlertCircle size={14} />
                <span>{karigarError}</span>
              </div>
            )}

            <GlassSelect
              label="Link to Job Card (Optional)"
              value={rcvJobCardId}
              onChange={(val) => {
                setRcvJobCardId(val);
                const matched = jobCards.find((jc) => jc.id === val);
                if (matched) {
                  setRcvMetalType(matched.metal);
                  setRcvPurity(matched.purity);
                  setRcvOrnamentName(matched.title);
                  setRcvGrossWeight(matched.targetGrossWeight.toString());
                  setRcvNetWeight(matched.targetNetWeight.toString());
                  setRcvFineDeduction(
                    calcFinePreview(matched.targetNetWeight.toString(), matched.metal, matched.purity)
                  );
                  const labour =
                    matched.labourType === "per_gram"
                      ? Math.round(matched.targetNetWeight * matched.labourRate)
                      : matched.labourRate;
                  setRcvLabourCharges(labour.toString());
                }
              }}
              options={[
                { value: "", label: "-- No specific Job Card --" },
                ...jobCards
                  .filter(
                    (jc) =>
                      jc.karigarId === selectedKarigar.id &&
                      jc.status !== "delivered" &&
                      jc.status !== "cancelled"
                  )
                  .map((jc) => {
                    const rem = Math.max(
                      0,
                      Number((jc.issuedFineWeightGrams - (jc.returnedFineWeightGrams || 0)).toFixed(3))
                    );
                    return {
                      value: jc.id,
                      label: `${jc.jobCardNumber}: ${jc.title} (${rem.toFixed(3)}g rem)`,
                      badge: jc.status,
                    };
                  }),
              ]}
            />

            {rcvJobCardId && (() => {
              const jc = jobCards.find((j) => j.id === rcvJobCardId);
              if (!jc) return null;
              const ret = jc.returnedFineWeightGrams || 0;
              const rem = Math.max(0, Number((jc.issuedFineWeightGrams - ret).toFixed(3)));
              return (
                <div className="p-2.5 rounded-lg bg-black/40 border border-white/[0.06] flex flex-wrap gap-4 text-[11px] font-mono">
                  <span>Issued: <strong>{jc.issuedFineWeightGrams.toFixed(3)}g</strong></span>
                  <span>Returned: <strong>{ret.toFixed(3)}g</strong></span>
                  <span className="text-[#DFC488]">Remaining: <strong>{rem.toFixed(3)}g</strong></span>
                  <span>Allowed Ghat: <strong>{jc.allowedWastagePercent}%</strong></span>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <GlassInput
                label="Ornament Name / Order Ref *"
                placeholder="e.g. 22K Solid Bangles (Pair)"
                value={rcvOrnamentName}
                onChange={(e) => setRcvOrnamentName(e.target.value)}
                required
              />
              <GlassSelect
                label="Metal"
                value={rcvMetalType}
                onChange={(val) => {
                  const m = val as "gold" | "silver";
                  setRcvMetalType(m);
                  const nextPurity = m === "silver" ? "925 Sterling" : "22K (916)";
                  setRcvPurity(nextPurity);
                  setRcvFineDeduction(calcFinePreview(rcvNetWeight, m, nextPurity));
                }}
                options={[
                  { value: "gold", label: "Gold (सोना)", dotColor: "#D99B26" },
                  { value: "silver", label: "Silver (चांदी)", dotColor: "#94A3B8" },
                ]}
              />
              <GlassSelect
                label="Finished Purity *"
                value={rcvPurity}
                onChange={(val) => {
                  setRcvPurity(val);
                  setRcvFineDeduction(calcFinePreview(rcvNetWeight, rcvMetalType, val));
                }}
                options={[
                  { value: "22K (916)", label: "22K (916 — 91.67%)" },
                  { value: "18K (750)", label: "18K (750 — 75.00%)" },
                  { value: "24K (999)", label: "24K (999 — 100%)" },
                  { value: "14K (585)", label: "14K (585 — 58.33%)" },
                  { value: "999 Fine Silver", label: "999 Fine Silver" },
                  { value: "925 Sterling", label: "925 Sterling Silver" },
                ]}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <GlassInput
                label="Gross Wt (g) *"
                type="number"
                step="0.001"
                value={rcvGrossWeight}
                onChange={(e) => {
                  setRcvGrossWeight(e.target.value);
                  const g = parseFloat(e.target.value) || 0;
                  const s = parseFloat(rcvStoneWeight) || 0;
                  const o = parseFloat(rcvOtherDeductions) || 0;
                  const n = Math.max(0, Number((g - s - o).toFixed(3)));
                  setRcvNetWeight(String(n));
                  setRcvFineDeduction(calcFinePreview(String(n), rcvMetalType, rcvPurity));
                }}
                required
              />
              <GlassInput
                label="Stone Wt (g)"
                type="number"
                step="0.001"
                value={rcvStoneWeight}
                onChange={(e) => {
                  setRcvStoneWeight(e.target.value);
                  const g = parseFloat(rcvGrossWeight) || 0;
                  const s = parseFloat(e.target.value) || 0;
                  const o = parseFloat(rcvOtherDeductions) || 0;
                  const n = Math.max(0, Number((g - s - o).toFixed(3)));
                  setRcvNetWeight(String(n));
                  setRcvFineDeduction(calcFinePreview(String(n), rcvMetalType, rcvPurity));
                }}
              />
              <GlassInput
                label="Wax/Other Ded (g)"
                type="number"
                step="0.001"
                value={rcvOtherDeductions}
                onChange={(e) => {
                  setRcvOtherDeductions(e.target.value);
                  const g = parseFloat(rcvGrossWeight) || 0;
                  const s = parseFloat(rcvStoneWeight) || 0;
                  const o = parseFloat(e.target.value) || 0;
                  const n = Math.max(0, Number((g - s - o).toFixed(3)));
                  setRcvNetWeight(String(n));
                  setRcvFineDeduction(calcFinePreview(String(n), rcvMetalType, rcvPurity));
                }}
              />
              <GlassInput
                label="Net Metal Wt (g) *"
                type="number"
                step="0.001"
                value={rcvNetWeight}
                onChange={(e) => {
                  setRcvNetWeight(e.target.value);
                  setRcvFineDeduction(calcFinePreview(e.target.value, rcvMetalType, rcvPurity));
                }}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <GlassInput
                label="Fine Metal Credited (g) *"
                type="number"
                step="0.001"
                value={rcvFineDeduction}
                onChange={(e) => setRcvFineDeduction(e.target.value)}
                required
              />
              <GlassInput
                label="Labour Charges (₹) *"
                type="number"
                prefixSymbol="₹"
                value={rcvLabourCharges}
                onChange={(e) => setRcvLabourCharges(e.target.value)}
                required
              />
              <GlassInput
                label="Tag Making % / Value"
                type="number"
                step="0.1"
                value={rcvMakingValue}
                onChange={(e) => setRcvMakingValue(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <GlassInput
                label="Wastage / Ghat (g)"
                type="number"
                step="0.001"
                value={rcvWastageGrams}
                onChange={(e) => setRcvWastageGrams(e.target.value)}
              />
              <GlassInput
                label="Supervisor Approval ID (if excess ghat)"
                placeholder="Manager / Owner ID"
                value={rcvWastageApprovedById}
                onChange={(e) => setRcvWastageApprovedById(e.target.value)}
              />
              <GlassInput
                label="Barcode (Optional)"
                placeholder="Auto-generated if blank"
                value={rcvBarcode}
                onChange={(e) => setRcvBarcode(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="BIS Hallmarking HUID"
                placeholder="e.g. HA916Z"
                value={rcvHuid}
                onChange={(e) => setRcvHuid(e.target.value)}
              />
              <GlassInput
                label="Remarks / Batch Notes"
                placeholder="Batch 1 of 2, passed hallmark..."
                value={rcvNotes}
                onChange={(e) => setRcvNotes(e.target.value)}
              />
            </div>

            {rcvJobCardId && (
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rcvIsFinalBatch}
                  onChange={(e) => setRcvIsFinalBatch(e.target.checked)}
                />
                <span>Final batch for this Job Card (mark completed if custody settled)</span>
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsReceiveModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Receive &amp; Update Balances
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 5: Pay Labour to Karigar */}
      {isPayLabourModalOpen && selectedKarigar && (
        <GlassDialog
          isOpen={isPayLabourModalOpen}
          onClose={() => setIsPayLabourModalOpen(false)}
          title={`Pay Labour to ${selectedKarigar.name} (मज़दूरी भुगतान)`}
          description="Settle manufacturing making charges owed to artisan."
          maxWidth="sm"
        >
          <form onSubmit={handlePayLabourSubmit} className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06] flex justify-between items-center">
              <span className="text-[var(--text-secondary)]">Labour Balance Due:</span>
              <span className="font-mono font-bold text-[var(--accent-coral)]">
                {formatINR(selectedKarigar.labourBalanceDue)}
              </span>
            </div>

            {karigarError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 flex items-center gap-2">
                <AlertCircle size={14} />
                <span>{karigarError}</span>
              </div>
            )}

            <GlassSelect
              label="Payment Classification"
              value={payType}
              onChange={(val) => setPayType(val as "LABOUR_SETTLEMENT" | "CASH_ADVANCE")}
              options={[
                { value: "LABOUR_SETTLEMENT", label: "Settle Labour Due (Guard <= Due Balance)" },
                { value: "CASH_ADVANCE", label: "Artisan Cash Advance (Prepaid Kharcha)" },
              ]}
            />

            <GlassInput
              label="Payment Amount (₹) *"
              type="number"
              prefixSymbol="₹"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              required
            />

            <GlassSelect
              label="Payment Method"
              value={payMethod}
              onChange={(val) => setPayMethod(val as any)}
              options={[
                { value: "Cash", label: "Cash (रोकड़)", dotColor: "#1B7F46" },
                { value: "UPI", label: "UPI / PhonePe / GPay", dotColor: "#4F8FF7" },
                { value: "Bank", label: "Bank NEFT / RTGS", dotColor: "#9B6CF6" },
              ]}
            />

            <GlassInput
              label="Payment Ref / Notes"
              placeholder="Voucher #, transaction ref..."
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsPayLabourModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Record Payment
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 6: Return Scrap (Kut / Filings) */}
      {isScrapModalOpen && selectedKarigar && (
        <GlassDialog
          isOpen={isScrapModalOpen}
          onClose={() => setIsScrapModalOpen(false)}
          title={`Record Scrap Return from ${selectedKarigar.name} (कट / चूरा वापसी)`}
          description="Recover unused filings, kut, or bullion scrap back from artisan custody."
          maxWidth="md"
        >
          <form onSubmit={handleScrapSubmit} className="space-y-4 text-xs">
            {karigarError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 flex items-center gap-2">
                <AlertCircle size={14} />
                <span>{karigarError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <GlassSelect
                label="Metal"
                value={scrapMetalType}
                onChange={(val) => {
                  const m = val as "gold" | "silver";
                  setScrapMetalType(m);
                  const nextPurity = m === "silver" ? "925 Sterling" : "22K (916)";
                  setScrapPurity(nextPurity);
                  setScrapFineWeight(calcFinePreview(scrapGrossWeight, m, nextPurity));
                }}
                options={[
                  { value: "gold", label: "Gold Scrap" },
                  { value: "silver", label: "Silver Scrap" },
                ]}
              />
              <GlassSelect
                label="Scrap Purity"
                value={scrapPurity}
                onChange={(val) => {
                  setScrapPurity(val);
                  setScrapFineWeight(calcFinePreview(scrapGrossWeight, scrapMetalType, val));
                }}
                options={[
                  { value: "24K (999)", label: "24K Pure Scrap (100%)" },
                  { value: "22K (916)", label: "22K Scrap (91.67%)" },
                  { value: "18K (750)", label: "18K Scrap (75.00%)" },
                  { value: "999 Fine Silver", label: "999 Silver Scrap" },
                  { value: "925 Sterling", label: "925 Silver Scrap" },
                ]}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Physical Scrap Weight (g) *"
                type="number"
                step="0.001"
                value={scrapGrossWeight}
                onChange={(e) => {
                  setScrapGrossWeight(e.target.value);
                  setScrapFineWeight(calcFinePreview(e.target.value, scrapMetalType, scrapPurity));
                }}
                required
              />
              <GlassInput
                label="Fine Metal Equivalent (g) *"
                type="number"
                step="0.001"
                value={scrapFineWeight}
                onChange={(e) => setScrapFineWeight(e.target.value)}
                required
              />
            </div>

            <GlassSelect
              label="Link to Job Card (Optional)"
              value={scrapJobCardId}
              onChange={(val) => setScrapJobCardId(val)}
              options={[
                { value: "", label: "-- General Artisan Custody --" },
                ...jobCards
                  .filter((jc) => jc.karigarId === selectedKarigar.id && jc.status !== "cancelled")
                  .map((jc) => ({
                    value: jc.id,
                    label: `${jc.jobCardNumber}: ${jc.title}`,
                  })),
              ]}
            />

            {vaultStockItems.length > 0 && (
              <GlassSelect
                label="Return Scrap to Vault Lot (Optional)"
                value={scrapTargetStockId}
                onChange={(val) => setScrapTargetStockId(val)}
                options={[
                  { value: "", label: "-- Ledger Custody Credit Only --" },
                  ...vaultStockItems.map((s) => ({
                    value: s.id,
                    label: `${s.name} · ${s.purity}`,
                  })),
                ]}
              />
            )}

            <GlassInput
              label="Remarks"
              placeholder="Filings / bench scrap weighed & verified..."
              value={scrapNotes}
              onChange={(e) => setScrapNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsScrapModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Confirm Scrap Return
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 7: Wastage / Ghat Adjustment */}
      {isWastageModalOpen && selectedKarigar && (
        <GlassDialog
          isOpen={isWastageModalOpen}
          onClose={() => setIsWastageModalOpen(false)}
          title={`Approve Wastage / Ghat for ${selectedKarigar.name}`}
          description="Settle manufacturing loss within Job Card limit or with Manager/Owner approval."
          maxWidth="md"
        >
          <form onSubmit={handleWastageSubmit} className="space-y-4 text-xs">
            {karigarError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 flex items-center gap-2">
                <AlertCircle size={14} />
                <span>{karigarError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <GlassSelect
                label="Metal"
                value={wastageMetalType}
                onChange={(val) => setWastageMetalType(val as "gold" | "silver")}
                options={[
                  { value: "gold", label: "Gold" },
                  { value: "silver", label: "Silver" },
                ]}
              />
              <GlassInput
                label="Wastage Fine Grams (g) *"
                type="number"
                step="0.001"
                value={wastageGramsInput}
                onChange={(e) => setWastageGramsInput(e.target.value)}
                required
              />
            </div>

            <GlassSelect
              label="Link to Job Card *"
              value={wastageJobCardId}
              onChange={(val) => setWastageJobCardId(val)}
              options={[
                { value: "", label: "-- General (Requires Supervisor Approval) --" },
                ...jobCards
                  .filter((jc) => jc.karigarId === selectedKarigar.id && jc.status !== "cancelled")
                  .map((jc) => ({
                    value: jc.id,
                    label: `${jc.jobCardNumber}: ${jc.title} (Allowed ${jc.allowedWastagePercent}%)`,
                  })),
              ]}
            />

            <GlassInput
              label="Supervisor / Approver ID (Required if > allowed %)"
              placeholder="e.g. Owner or Manager User ID"
              value={wastageApprovedByIdInput}
              onChange={(e) => setWastageApprovedByIdInput(e.target.value)}
            />

            <GlassInput
              label="Justification / Ghat Notes"
              placeholder="Polish & filing loss verified..."
              value={wastageNotes}
              onChange={(e) => setWastageNotes(e.target.value)}
            />

            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={wastageMarkCompleted}
                onChange={(e) => setWastageMarkCompleted(e.target.checked)}
              />
              <span>Mark Job Card completed if remaining custody reaches 0g</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsWastageModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Post Wastage Adjustment
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 8: Artisan Reconciliation Statement */}
      {reconcileStatement && (
        <GlassDialog
          isOpen={Boolean(reconcileStatement)}
          onClose={() => setReconcileStatement(null)}
          title={`Custody & Labour Reconciliation — ${reconcileStatement.karigarName}`}
          description="Issued = Finished Ornaments + Scrap Returned + Approved Wastage + Remaining Custody"
          maxWidth="lg"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[reconcileStatement.gold, reconcileStatement.silver].map((m) => (
                <div
                  key={m.metal}
                  className="p-3.5 rounded-lg bg-black/40 border border-white/[0.06] space-y-1.5 font-mono"
                >
                  <div className="font-semibold text-[var(--text-primary)] uppercase">
                    {m.metal} Custody Breakdown
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-tertiary)]">Issued Fine:</span>
                    <span className="text-[#DFC488]">{m.issuedFineGrams.toFixed(3)}g</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-tertiary)]">- Finished Ornaments:</span>
                    <span className="text-emerald-400">{m.finishedOrnamentFineGrams.toFixed(3)}g</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-tertiary)]">- Scrap Returned:</span>
                    <span className="text-amber-300">{m.scrapReturnedFineGrams.toFixed(3)}g</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-tertiary)]">- Approved Wastage:</span>
                    <span className="text-orange-300">{m.approvedWastageGrams.toFixed(3)}g</span>
                  </div>
                  <div className="border-t border-white/10 pt-1 flex justify-between font-bold">
                    <span>Remaining Ledger Custody:</span>
                    <span>{m.ledgerBalanceGrams.toFixed(3)}g</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3.5 rounded-lg bg-black/40 border border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
              <div>
                <span className="text-[10px] text-[var(--text-tertiary)] block">Labour Accrued</span>
                <strong>{formatINR(reconcileStatement.totalLabourAccruedINR)}</strong>
              </div>
              <div>
                <span className="text-[10px] text-[var(--text-tertiary)] block">Labour Settled</span>
                <strong className="text-emerald-400">{formatINR(reconcileStatement.totalLabourSettledINR)}</strong>
              </div>
              <div>
                <span className="text-[10px] text-[var(--text-tertiary)] block">Cash Advances</span>
                <strong className="text-blue-400">{formatINR(reconcileStatement.totalCashAdvanceINR)}</strong>
              </div>
              <div>
                <span className="text-[10px] text-[var(--text-tertiary)] block">Net Balance Due</span>
                <strong className="text-[var(--accent-coral)]">{formatINR(reconcileStatement.labourBalanceDueINR)}</strong>
              </div>
            </div>

            {reconcileStatement.jobCards.length > 0 && (
              <div className="space-y-2">
                <div className="font-semibold text-[var(--text-primary)]">
                  Work-Order Custody &amp; Overdue Breakdown ({reconcileStatement.jobCards.length})
                </div>
                <div className="max-h-52 overflow-y-auto space-y-1.5">
                  {reconcileStatement.jobCards.map((jc) => (
                    <div
                      key={jc.jobCardId}
                      className="p-2.5 rounded bg-black/30 border border-white/[0.05] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
                    >
                      <div>
                        <span className="text-[#DFC488] font-bold">{jc.jobCardNumber}</span>{" "}
                        <span className="text-[var(--text-primary)]">{jc.title}</span>
                        {jc.overdue.isOverdue && (
                          <span className="ml-2 text-red-400 font-bold">
                            [OVERDUE {jc.overdue.daysOverdue}d]
                          </span>
                        )}
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        Iss {jc.issuedFineGrams.toFixed(3)}g | Ret {jc.returnedFineGrams.toFixed(3)}g | Rem{" "}
                        <strong className="text-[var(--text-primary)]">{jc.remainingCustodyGrams.toFixed(3)}g</strong>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setReconcileStatement(null)}>
                Close
              </GlassButton>
            </div>
          </div>
        </GlassDialog>
      )}
    </div>
  );
};
