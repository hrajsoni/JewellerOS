"use client";

import React, { useState } from "react";
import {
  ConsignmentMemo,
  ConsignmentMemoItem,
  CreateConsignmentMemoInput,
  CreateMemoItemInput,
  B2BPartnerProfile,
  SettleLenDenInput,
  LocalWholesalePurchaseInput,
  generateMemoWhatsAppText,
} from "../../modules/wholesale/types";
import {
  createConsignmentMemo as storeCreateMemo,
  returnMemoItems as storeReturnItems,
  convertMemoToInvoice as storeConvertInvoice,
  settleLenDenMemo as storeSettleLenDen,
  recordLocalWholesalePurchase as storeRecordLocalPurchase,
  saveB2BPartners,
  getSavedB2BPartners,
} from "../../modules/wholesale/store";
import { formatINR, formatGrams } from "../../lib/formatters";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassInput } from "../glass/GlassInput";
import { GlassDialog } from "../glass/GlassDialog";
import {
  FileSpreadsheet,
  Plus,
  Search,
  Scale,
  Receipt,
  MessageCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Undo2,
  ArrowRight,
  Phone,
  MapPin,
  Clock,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";

export interface WholesaleManagerProps {
  memos: ConsignmentMemo[];
  partners: B2BPartnerProfile[];
  onIssueMemo?: (input: CreateConsignmentMemoInput) => void | Promise<void>;
  onReturnMemoItems?: (memoId: string, itemIds: string[]) => void | Promise<void>;
  onConvertMemoToInvoice?: (memoId: string, itemIds: string[], invoiceNum: string) => void | Promise<void>;
  onSettleLenDen?: (memoId: string, input: SettleLenDenInput) => void | Promise<void>;
  onLocalPurchase?: (input: LocalWholesalePurchaseInput) => void | Promise<void>;
  onAddPartner?: (partner: Omit<B2BPartnerProfile, "id" | "totalMemoCount" | "activeMemoValue" | "totalPurchasedValue">) => void | Promise<void>;
  shopName: string;
  currentGoldRate?: number;
  tenantId?: string;
}

export const WholesaleManager: React.FC<WholesaleManagerProps> = ({
  memos: initialMemos,
  partners: initialPartners,
  onIssueMemo,
  onReturnMemoItems,
  onConvertMemoToInvoice,
  onSettleLenDen,
  onLocalPurchase,
  onAddPartner,
  shopName,
  currentGoldRate = 150000,
  tenantId,
}) => {
  const [activeTab, setActiveTab] = useState<"memos" | "partners">("memos");
  const [searchQuery, setSearchQuery] = useState("");
  const [dispatchPartnerFilter, setDispatchPartnerFilter] = useState<string>("all");

  const [memos, setMemos] = useState<ConsignmentMemo[]>(initialMemos);
  const [partners, setPartners] = useState<B2BPartnerProfile[]>(initialPartners);

  React.useEffect(() => {
    setMemos(initialMemos);
  }, [initialMemos]);
  React.useEffect(() => {
    setPartners(initialPartners);
  }, [initialPartners]);

  // Modals
  const [isIssueModalOpen, setIsIssueModalOpen] = useState(false);
  const [isAddPartnerModalOpen, setIsAddPartnerModalOpen] = useState(false);
  const [isLocalPurchaseOpen, setIsLocalPurchaseOpen] = useState(false);
  const [localPurchaseSavedMsg, setLocalPurchaseSavedMsg] = useState<string | null>(null);

  // Settle Len-Den Modal State
  const [lenDenMemo, setLenDenMemo] = useState<ConsignmentMemo | null>(null);
  const [ldReturnedWeight, setLdReturnedWeight] = useState("0");
  const [ldReturnedPieces, setLdReturnedPieces] = useState("");
  const [ldNotes, setLdNotes] = useState("");
  const defaultFineRate = Math.round(currentGoldRate / 10);
  const [ldSoldLines, setLdSoldLines] = useState<
    Array<{
      id: string;
      itemName: string;
      pieces: string;
      weight: string;
      tunchPercent: string;
      wastagePercent: string;
      ratePerGram: string;
    }>
  >([
    {
      id: "line-1",
      itemName: "Gold Ornament",
      pieces: "1",
      weight: "0",
      tunchPercent: "91.6",
      wastagePercent: "6.0",
      ratePerGram: String(defaultFineRate),
    },
  ]);

  // Local Purchase ("Liya Hua Maal") Form State
  const [locJewellerName, setLocJewellerName] = useState("");
  const [locJewellerPhone, setLocJewellerPhone] = useState("+91 ");
  const [locItemName, setLocItemName] = useState("22K Gold Ring");
  const [locCategory, setLocCategory] = useState("Rings");
  const [locMetal, setLocMetal] = useState<"gold" | "silver">("gold");
  const [locPurity, setLocPurity] = useState("22K");
  const [locWeight, setLocWeight] = useState("10.0");
  const [locPieces, setLocPieces] = useState("1");
  const [locTunch, setLocTunch] = useState("91.6");
  const [locWastage, setLocWastage] = useState("5.0");
  const [locRatePerGram, setLocRatePerGram] = useState(String(defaultFineRate));
  const [locTotalCost, setLocTotalCost] = useState("");
  const [locAlreadySold, setLocAlreadySold] = useState(true);
  const [locNotes, setLocNotes] = useState("");

  // New Memo Form State
  const [partnerName, setPartnerName] = useState(partners[0]?.businessName || "");
  const [partnerPhone, setPartnerPhone] = useState(partners[0]?.phone || "+91 ");
  const [partnerCity, setPartnerCity] = useState(partners[0]?.city || "Alwar");
  const [partnerGstin, setPartnerGstin] = useState(partners[0]?.gstin || "");
  const [validDays, setValidDays] = useState("7");
  const [memoNotes, setMemoNotes] = useState("");

  // Memo Line Item Entry
  const [itemName, setItemName] = useState("22K Solid Rajputana Bangles (Pair)");
  const [itemCategory, setItemCategory] = useState("Bangles & Kadas");
  const [itemMetal, setItemMetal] = useState<"gold" | "silver">("gold");
  const [itemPurity, setItemPurity] = useState("22K (916)");
  const [itemGross, setItemGross] = useState("32.5");
  const [itemNet, setItemNet] = useState("32.5");
  const [itemRate, setItemRate] = useState("11250"); // ₹/g
  const [stagedItems, setStagedItems] = useState<CreateMemoItemInput[]>([]);

  // Add Partner Form State
  const [newBizName, setNewBizName] = useState("");
  const [newContact, setNewContact] = useState("");
  const [newPhone, setNewPhone] = useState("+91 ");
  const [newCity, setNewCity] = useState("Jaipur");
  const [newAddress, setNewAddress] = useState("");
  const [newGstin, setNewGstin] = useState("");

  // Aggregates
  const activeMemos = memos.filter((m) => m.status === "active_issued" || m.status === "partially_settled");
  const totalArticlesOnMemo = activeMemos.reduce(
    (sum, m) => sum + m.items.filter((i) => i.status === "on_memo").length,
    0
  );
  const totalDispatchedGrams = activeMemos.reduce(
    (sum, m) =>
      sum +
      m.items
        .filter((i) => i.status === "on_memo")
        .reduce((itemSum, i) => itemSum + i.netWeight, 0),
    0
  );
  const totalValueOnMemo = activeMemos.reduce(
    (sum, m) =>
      sum +
      m.items
        .filter((i) => i.status === "on_memo")
        .reduce((itemSum, i) => itemSum + i.totalValue, 0),
    0
  );

  // Active Wholesale Dispatch per Jeweller summary
  const activeDispatchByJeweller = React.useMemo(() => {
    const map = new Map<
      string,
      {
        partnerName: string;
        phone: string;
        city: string;
        pendingGrams: number;
        memoCount: number;
        nearestDue: string;
      }
    >();
    activeMemos.forEach((m) => {
      const pendingGrams = m.items
        .filter((i) => i.status === "on_memo")
        .reduce((s, i) => s + i.netWeight, 0);
      if (pendingGrams <= 0) return;
      const key = m.jewellerPartnerName.trim();
      const existing = map.get(key);
      if (existing) {
        existing.pendingGrams += pendingGrams;
        existing.memoCount += 1;
        if (m.validUntilDate < existing.nearestDue) existing.nearestDue = m.validUntilDate;
      } else {
        map.set(key, {
          partnerName: key,
          phone: m.jewellerPhone,
          city: m.jewellerCity,
          pendingGrams,
          memoCount: 1,
          nearestDue: m.validUntilDate,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.pendingGrams - a.pendingGrams);
  }, [activeMemos]);

  const openLenDenModal = (memo: ConsignmentMemo) => {
    const pendingWt = memo.items
      .filter((i) => i.status === "on_memo")
      .reduce((s, i) => s + i.netWeight, 0);
    setLenDenMemo(memo);
    setLdReturnedWeight(pendingWt > 0 ? pendingWt.toFixed(3) : "0");
    setLdReturnedPieces("");
    setLdNotes("");
    const rate = Math.round(currentGoldRate / 10);
    setLdSoldLines([
      {
        id: `ld-${Date.now()}`,
        itemName: "Gold Ring",
        pieces: "1",
        weight: "0",
        tunchPercent: "91.6",
        wastagePercent: "6.0",
        ratePerGram: String(rate),
      },
    ]);
  };

  const handleAddLdSoldLine = () => {
    const rate = Math.round(currentGoldRate / 10);
    setLdSoldLines((prev) => [
      ...prev,
      {
        id: `ld-${Date.now()}-${prev.length}`,
        itemName: "Gold Chain",
        pieces: "1",
        weight: "0",
        tunchPercent: "91.6",
        wastagePercent: "8.0",
        ratePerGram: String(rate),
      },
    ]);
  };

  const handleLenDenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lenDenMemo) return;
    const payload: SettleLenDenInput = {
      returnedWeight: parseFloat(ldReturnedWeight) || 0,
      returnedPieces: ldReturnedPieces ? parseInt(ldReturnedPieces, 10) : undefined,
      soldLines: ldSoldLines
        .filter((l) => (parseFloat(l.weight) || 0) > 0)
        .map((l) => ({
          itemName: l.itemName.trim() || "Ornament",
          pieces: parseInt(l.pieces, 10) || 1,
          weight: parseFloat(l.weight) || 0,
          tunchPercent: parseFloat(l.tunchPercent) || 91.6,
          wastagePercent: parseFloat(l.wastagePercent) || 0,
          ratePerGram: parseFloat(l.ratePerGram) || Math.round(currentGoldRate / 10),
        })),
      notes: ldNotes.trim() || undefined,
    };

    if (onSettleLenDen) {
      await onSettleLenDen(lenDenMemo.id, payload);
    } else {
      const updated = storeSettleLenDen(lenDenMemo.id, payload, tenantId);
      if (updated) {
        setMemos((prev) => prev.map((m) => (m.id === lenDenMemo.id ? updated : m)));
      }
    }
    setLenDenMemo(null);
  };

  const handleLocalPurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const wt = parseFloat(locWeight) || 0;
    if (!locJewellerName.trim() || !locItemName.trim() || wt <= 0) return;

    const tunch = parseFloat(locTunch) || 91.6;
    const wastage = parseFloat(locWastage) || 0;
    const rate = parseFloat(locRatePerGram) || Math.round(currentGoldRate / 10);
    const fine = (wt * (tunch + wastage)) / 100;
    const computedCost = Math.round(fine * rate);
    const parsedTotal = parseFloat(locTotalCost);

    const input: LocalWholesalePurchaseInput = {
      localJewellerName: locJewellerName.trim(),
      localJewellerPhone: locJewellerPhone.trim() || undefined,
      itemName: locItemName.trim(),
      category: locCategory,
      metal: locMetal,
      purity: locPurity,
      grossWeight: wt,
      netWeight: wt,
      pieceCount: parseInt(locPieces, 10) || 1,
      tunchPercent: tunch,
      wastagePercent: wastage,
      ratePerGram: rate,
      totalCost: !Number.isNaN(parsedTotal) && parsedTotal > 0 ? parsedTotal : computedCost,
      alreadySoldToCustomer: locAlreadySold,
      notes: locNotes.trim() || undefined,
    };

    if (onLocalPurchase) {
      await onLocalPurchase(input);
    } else {
      storeRecordLocalPurchase(input, tenantId);
    }

    setLocalPurchaseSavedMsg(
      locAlreadySold
        ? `Recorded ${wt.toFixed(3)}g from ${locJewellerName.trim()} & reconciled as Sold in Inventory tally.`
        : `Added ${wt.toFixed(3)}g from ${locJewellerName.trim()} to Showcase Inventory & Supplier Ledger.`
    );
    setIsLocalPurchaseOpen(false);
    setLocJewellerName("");
    setLocNotes("");
  };

  // Staged Item Add
  const handleAddStagedItem = () => {
    const grossNum = parseFloat(itemGross) || 0;
    const netNum = parseFloat(itemNet) || 0;
    const rateNum = parseFloat(itemRate) || 0;
    if (!itemName.trim() || netNum <= 0) return;

    const fineWeight = Math.round(netNum * (22 / 24) * 1000) / 1000;
    const totalValue = Math.round(netNum * rateNum);

    setStagedItems((prev) => [
      ...prev,
      {
        name: itemName.trim(),
        category: itemCategory,
        metal: itemMetal,
        purity: itemPurity,
        grossWeight: grossNum,
        netWeight: netNum,
        fineWeight,
        wholesaleRate: rateNum,
        totalValue,
      },
    ]);

    setItemName("");
    setItemGross("");
    setItemNet("");
  };

  const handleIssueSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (stagedItems.length === 0 || !partnerName.trim()) return;

    const input: CreateConsignmentMemoInput = {
      jewellerPartnerName: partnerName.trim(),
      jewellerPhone: partnerPhone.trim(),
      jewellerCity: partnerCity.trim(),
      jewellerGstin: partnerGstin.trim() || undefined,
      validDays: parseInt(validDays) || 7,
      items: stagedItems,
      notes: memoNotes.trim() || undefined,
    };

    if (onIssueMemo) {
      onIssueMemo(input);
    } else {
      const created = storeCreateMemo(input, tenantId);
      setMemos((prev) => [created, ...prev]);
    }

    setIsIssueModalOpen(false);
    setStagedItems([]);
    setMemoNotes("");
  };

  const handleReturnAll = (memo: ConsignmentMemo) => {
    const activeItemIds = memo.items.filter((i) => i.status === "on_memo").map((i) => i.id);
    if (activeItemIds.length === 0) return;

    if (onReturnMemoItems) {
      onReturnMemoItems(memo.id, activeItemIds);
    } else {
      const updated = storeReturnItems(memo.id, activeItemIds, tenantId);
      if (updated) {
        setMemos((prev) => prev.map((m) => (m.id === memo.id ? updated : m)));
      }
    }
  };

  const handleConvertToInvoice = (memo: ConsignmentMemo) => {
    const activeItemIds = memo.items.filter((i) => i.status === "on_memo").map((i) => i.id);
    if (activeItemIds.length === 0) return;

    const invoiceNum = `WH-INV-${Date.now().toString().slice(-4)}`;
    if (onConvertMemoToInvoice) {
      onConvertMemoToInvoice(memo.id, activeItemIds, invoiceNum);
    } else {
      const updated = storeConvertInvoice(memo.id, activeItemIds, invoiceNum, tenantId);
      if (updated) {
        setMemos((prev) => prev.map((m) => (m.id === memo.id ? updated : m)));
      }
    }
  };

  const handleAddPartnerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBizName.trim()) return;

    const partnerData = {
      businessName: newBizName.trim(),
      contactPerson: newContact.trim(),
      phone: newPhone.trim(),
      city: newCity.trim(),
      address: newAddress.trim(),
      gstin: newGstin.trim() || undefined,
    };

    if (onAddPartner) {
      onAddPartner(partnerData);
    } else {
      const newPartner: B2BPartnerProfile = {
        ...partnerData,
        id: `b2b-${Date.now()}`,
        totalMemoCount: 0,
        activeMemoValue: 0,
        totalPurchasedValue: 0,
      };
      const updated = [newPartner, ...partners];
      setPartners(updated);
      saveB2BPartners(updated, tenantId);
    }

    setIsAddPartnerModalOpen(false);
    setNewBizName("");
    setNewContact("");
  };

  const dispatchWhatsAppMemo = (memo: ConsignmentMemo) => {
    const text = generateMemoWhatsAppText(memo, shopName);
    const cleanPhone = memo.jewellerPhone.replace(/[^0-9]/g, "");
    const encoded = encodeURIComponent(text);
    window.open(`https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`, "_blank");
  };

  return (
    <div className="w-full space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]">
              <FileSpreadsheet size={18} />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Wholesale Len-Den &amp; Dispatch (थोक लेन-देन व जांगड़)
            </h1>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Live dispatched gold tracker, partial return + differential wastage billing, &amp; local jeweller inwarding for {shopName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            variant="secondary"
            size="sm"
            icon={<ShoppingBag size={14} />}
            onClick={() => setIsLocalPurchaseOpen(true)}
          >
            + Local Purchase (लिया माल)
          </GlassButton>
          <GlassButton
            variant="secondary"
            size="sm"
            icon={<Building2 size={14} />}
            onClick={() => setIsAddPartnerModalOpen(true)}
          >
            + Add Partner
          </GlassButton>
          <GlassButton
            variant="primary"
            size="sm"
            icon={<Plus size={14} />}
            onClick={() => setIsIssueModalOpen(true)}
          >
            + Issue Dispatch (जांगड़)
          </GlassButton>
        </div>
      </div>

      {localPurchaseSavedMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 size={15} />
            {localPurchaseSavedMsg}
          </span>
          <button
            onClick={() => setLocalPurchaseSavedMsg(null)}
            className="text-[11px] underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Aggregate Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Active Dispatched Weight (बाहर गया माल)
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-brand)] num-tabular">
            {totalDispatchedGrams.toFixed(3)} g
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Out with <strong>{activeDispatchByJeweller.length} active jewellers</strong>
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Active Dispatch Memos (सक्रिय जांगड़)
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular">
            {activeMemos.length} Memos
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            {totalArticlesOnMemo} pending lines awaiting settlement
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Value on Dispatch (अनुमानित मूल्य)
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-coral)] num-tabular">
            {formatINR(totalValueOnMemo)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Estimated B2B wholesale valuation
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            B2B Partner Network (थोक व्यापारी)
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular">
            {partners.length} Jewellers
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Registered B2B buyers & neighbouring shops
          </span>
        </div>
      </div>

      {/* Live Active Dispatch By Jeweller Strip */}
      {activeDispatchByJeweller.length > 0 && (
        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Scale size={14} className="text-[var(--accent-brand)]" />
              Active Wholesale Dispatch Ongoing ({totalDispatchedGrams.toFixed(3)}g with {activeDispatchByJeweller.length} Jewellers)
            </span>
            {dispatchPartnerFilter !== "all" && (
              <button
                onClick={() => setDispatchPartnerFilter("all")}
                className="text-[11px] font-medium text-[var(--accent-brand)] hover:underline"
              >
                Show All Jewellers
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {activeDispatchByJeweller.map((entry) => {
              const active = dispatchPartnerFilter === entry.partnerName;
              return (
                <button
                  key={entry.partnerName}
                  onClick={() =>
                    setDispatchPartnerFilter(active ? "all" : entry.partnerName)
                  }
                  className={`px-3 py-1.5 rounded-lg border text-xs transition-all flex items-center gap-2 ${
                    active
                      ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent font-semibold shadow-sm"
                      : "bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-[var(--accent-gold-border)]"
                  }`}
                >
                  <span>{entry.partnerName}</span>
                  <span className={`font-mono font-bold ${active ? "text-[var(--accent-cta-text)]" : "text-[var(--accent-gold-text)]"}`}>
                    {entry.pendingGrams.toFixed(3)}g
                  </span>
                  <span className={`text-[11px] ${active ? "opacity-80" : "text-[var(--text-secondary)]"}`}>
                    · Due {new Date(entry.nearestDue).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)]">
        <div className="inline-flex p-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs">
          <button
            onClick={() => setActiveTab("memos")}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
              activeTab === "memos"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Dispatch & Len-Den ({memos.length})
          </button>
          <button
            onClick={() => setActiveTab("partners")}
            className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
              activeTab === "partners"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            B2B Jeweller Partners ({partners.length})
          </button>
        </div>

        <div className="relative flex-1 max-w-xs">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none"
          />
          <input
            type="text"
            placeholder="Search memo #, partner, ornament..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-brand)]"
          />
        </div>
      </div>

      {/* Tab 1: Consignment Memos List */}
      {activeTab === "memos" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4">
            {memos.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--text-tertiary)] bg-[var(--surface-primary)] rounded-xl border border-[var(--border-subtle)]">
                No wholesale dispatches found. Click &quot;+ Issue Dispatch&quot; to give goods on approval.
              </div>
            ) : (
              memos
                .filter((m) => {
                  if (
                    dispatchPartnerFilter !== "all" &&
                    m.jewellerPartnerName.trim() !== dispatchPartnerFilter
                  ) {
                    return false;
                  }
                  const q = searchQuery.toLowerCase();
                  return (
                    m.memoNumber.toLowerCase().includes(q) ||
                    m.jewellerPartnerName.toLowerCase().includes(q) ||
                    m.jewellerCity.toLowerCase().includes(q)
                  );
                })
                .map((m) => {
                  const statusVariant: "gold" | "emerald" | "coral" | "neutral" =
                    m.status === "fully_converted_invoice"
                      ? "emerald"
                      : m.status === "active_issued"
                      ? "gold"
                      : m.status === "partially_settled"
                      ? "coral"
                      : "neutral";

                  const activeItems = m.items.filter((i) => i.status === "on_memo");
                  const pendingWt = activeItems.reduce((s, i) => s + i.netWeight, 0);
                  const returnedWt = m.items
                    .filter((i) => i.status === "returned_to_stock")
                    .reduce((s, i) => s + i.netWeight, 0);
                  const soldWt = m.items
                    .filter((i) => i.status === "sold_billed")
                    .reduce((s, i) => s + i.netWeight, 0);

                  return (
                    <div
                      key={m.id}
                      className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent-brand)]/40 transition-all space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-sm text-[var(--accent-brand)]">
                              {m.memoNumber}
                            </span>
                            <GlassBadge variant={statusVariant} size="sm">
                              {m.status.replace(/_/g, " ").toUpperCase()}
                            </GlassBadge>
                            {pendingWt > 0 && (
                              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                {pendingWt.toFixed(3)}g Pending Out
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--text-primary)] font-medium mt-1">
                            Issued to: <strong>{m.jewellerPartnerName}</strong> ({m.jewellerCity}) · {m.jewellerPhone}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <GlassButton
                            variant="ghost"
                            size="sm"
                            icon={<MessageCircle size={14} className="text-emerald-600 dark:text-emerald-400" />}
                            className="text-[11px] text-emerald-700 dark:text-emerald-400"
                            onClick={() => dispatchWhatsAppMemo(m)}
                          >
                            WhatsApp Memo
                          </GlassButton>

                          {activeItems.length > 0 && (
                            <>
                              <GlassButton
                                variant="primary"
                                size="sm"
                                icon={<Scale size={13} />}
                                className="text-[11px]"
                                onClick={() => openLenDenModal(m)}
                                title="Record returned weight & bill sold items with differential wastage/tunch"
                              >
                                Settle Len-Den (वापसी/बिल)
                              </GlassButton>
                              <GlassButton
                                variant="secondary"
                                size="sm"
                                icon={<Undo2 size={13} />}
                                className="text-[11px]"
                                onClick={() => handleReturnAll(m)}
                                title="Re-inward all remaining articles back to stock safe"
                              >
                                Return All
                              </GlassButton>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Len-Den Weight Reconciliation Bar */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[11px] font-mono">
                        <div>
                          <span className="text-[10px] text-[var(--text-tertiary)] block">Dispatched Total</span>
                          <span className="font-bold text-[var(--text-primary)]">{m.totalNetWeight.toFixed(3)} g</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[var(--text-tertiary)] block">Returned Back</span>
                          <span className="font-bold text-sky-600 dark:text-sky-400">{returnedWt.toFixed(3)} g</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[var(--text-tertiary)] block">Sold & Billed</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">{soldWt.toFixed(3)} g</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[var(--text-tertiary)] block">Pending Out</span>
                          <span className="font-bold text-[var(--accent-brand)]">{pendingWt.toFixed(3)} g</span>
                        </div>
                      </div>

                      {/* Items Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {m.items.map((item) => (
                          <div
                            key={item.id}
                            className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                              item.status === "on_memo"
                                ? "bg-[var(--surface-secondary)] border-[var(--border-subtle)]"
                                : item.status === "sold_billed"
                                ? "bg-emerald-500/10 border-emerald-500/30"
                                : "bg-[var(--surface-secondary)]/50 border-[var(--border-subtle)] opacity-75"
                            }`}
                          >
                            <div className="flex justify-between items-start gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {item.name}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-primary)] border border-[var(--border-subtle)] shrink-0">
                                {item.purity}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-1 text-[11px] font-mono">
                              <div>
                                <span className="text-[9px] text-[var(--text-tertiary)] block">
                                  Net / Fine Wt
                                </span>
                                <span>{item.netWeight.toFixed(3)}g / {item.fineWeight.toFixed(3)}g</span>
                              </div>
                              <div className="text-right">
                                <span className="text-[9px] text-[var(--text-tertiary)] block">
                                  Value
                                </span>
                                <span className="text-[var(--accent-brand)] font-bold">
                                  {formatINR(item.totalValue)}
                                </span>
                              </div>
                            </div>

                            <div className="pt-1 border-t border-[var(--border-subtle)] flex justify-between items-center text-[10px]">
                              <span className="text-[var(--text-tertiary)]">Status:</span>
                              <span className="font-semibold uppercase tracking-wider">
                                {item.status.replace(/_/g, " ")}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {m.lenDenSettlements && m.lenDenSettlements.length > 0 && (
                        <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20 text-[11px] space-y-1">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300 block">
                            Len-Den Settlements Recorded ({m.lenDenSettlements.length})
                          </span>
                          {m.lenDenSettlements.map((s) => (
                            <div key={s.id} className="flex flex-wrap justify-between gap-2 text-[var(--text-secondary)]">
                              <span>
                                Returned <strong>{s.returnedWeight.toFixed(3)}g</strong> · Sold{" "}
                                <strong>{s.soldTotalWeight.toFixed(3)}g</strong> ({s.soldTotalPieces} pcs · {s.totalFinePayable.toFixed(3)}g fine)
                              </span>
                              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                                {s.invoiceNumber || "Settled"} · {formatINR(s.totalBillAmount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Footer Summary */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.04] text-[11px] text-[var(--text-tertiary)]">
                        <div className="flex items-center gap-4">
                          <span>
                            Total Gross: <strong className="text-[var(--text-secondary)]">{m.totalGrossWeight.toFixed(3)} g</strong>
                          </span>
                          <span>
                            Total Net: <strong className="text-[var(--text-secondary)]">{m.totalNetWeight.toFixed(3)} g</strong>
                          </span>
                          <span>
                            Estimated Total: <strong className="text-[#DFC488]">{formatINR(m.totalEstimatedValue)}</strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Calendar size={11} />
                          <span>
                            Valid: {new Date(m.issueDate).toLocaleDateString("en-IN")} to {new Date(m.validUntilDate).toLocaleDateString("en-IN")}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}

      {/* Tab 2: B2B Jeweller Partners */}
      {activeTab === "partners" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {partners.map((p) => {
            const partnerActiveMemos = activeMemos.filter(
              (m) => m.jewellerPartnerName.trim().toLowerCase() === p.businessName.trim().toLowerCase()
            );
            const liveMemoValue = partnerActiveMemos.reduce(
              (sum, m) =>
                sum +
                m.items
                  .filter((i) => i.status === "on_memo")
                  .reduce((is, i) => is + i.totalValue, 0),
              0
            );
            const liveMemoGrams = partnerActiveMemos.reduce(
              (sum, m) =>
                sum +
                m.items
                  .filter((i) => i.status === "on_memo")
                  .reduce((is, i) => is + i.netWeight, 0),
              0
            );
            const displayMemoValue = liveMemoValue > 0 ? liveMemoValue : p.activeMemoValue;

            return (
              <div
                key={p.id}
                className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent-brand)]/40 transition-all space-y-3 text-xs"
              >
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-semibold text-sm text-[var(--text-primary)]">
                      {p.businessName}
                    </h3>
                    <div className="text-[11px] text-[var(--accent-brand)] font-medium mt-0.5">
                      Contact: {p.contactPerson}
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)] flex items-center gap-1 mt-1">
                      <MapPin size={10} /> {p.city} · <Phone size={10} /> {p.phone}
                    </div>
                  </div>
                  {p.gstin && (
                    <GlassBadge variant="emerald" size="sm">
                      GSTIN Verified
                    </GlassBadge>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)]">
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">
                      Active on Memo {liveMemoGrams > 0 ? `(${liveMemoGrams.toFixed(2)}g)` : ""}
                    </span>
                    <div className="text-sm font-bold font-mono text-[var(--accent-brand)]">
                      {formatINR(displayMemoValue)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">
                      Lifetime Purchases
                    </span>
                    <div className="text-sm font-bold font-mono text-[var(--text-primary)]">
                      {formatINR(p.totalPurchasedValue)}
                    </div>
                  </div>
                </div>

                {p.notes && (
                  <div className="text-[10px] text-[var(--text-tertiary)] italic">
                    {p.notes}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal 1: Issue Consignment Memo */}
      {isIssueModalOpen && (
        <GlassDialog
          isOpen={isIssueModalOpen}
          onClose={() => setIsIssueModalOpen(false)}
          title="Issue Consignment Memo / Jangad (कच्चा पर्चा)"
          description="Hand over fine jewellery ornaments on approval or inspection to a B2B partner jeweller."
          maxWidth="lg"
        >
          <form onSubmit={handleIssueSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                  Jeweller Partner Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Radha Govind Jewellers"
                  value={partnerName}
                  onChange={(e) => setPartnerName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-black/40 border border-white/[0.08] text-[var(--text-primary)]"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <GlassInput
                  label="Partner Phone *"
                  placeholder="+91 94140..."
                  value={partnerPhone}
                  onChange={(e) => setPartnerPhone(e.target.value)}
                  required
                />
                <GlassInput
                  label="City"
                  placeholder="Alwar / Kota"
                  value={partnerCity}
                  onChange={(e) => setPartnerCity(e.target.value)}
                />
              </div>
            </div>

            {/* Line Item Entry Box */}
            <div className="p-3.5 rounded-xl bg-black/40 border border-white/[0.06] space-y-3">
              <span className="text-xs font-semibold text-[#DFC488] uppercase tracking-wider block">
                Add Article to Consignment Memo
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <GlassInput
                    label="Ornament Description"
                    placeholder="e.g. 22K Solid Rajputana Bangles (Pair)"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">
                    Purity
                  </label>
                  <select
                    value={itemPurity}
                    onChange={(e) => setItemPurity(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-black/40 border border-white/[0.08] text-[var(--text-primary)]"
                  >
                    <option value="22K (916)">22K (916)</option>
                    <option value="18K (750)">18K (750)</option>
                    <option value="24K (999)">24K (999)</option>
                    <option value="925 Silver">925 Silver</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <GlassInput
                  label="Gross Weight (g)"
                  type="number"
                  step="0.001"
                  value={itemGross}
                  onChange={(e) => {
                    setItemGross(e.target.value);
                    setItemNet(e.target.value);
                  }}
                />
                <GlassInput
                  label="Net Weight (g)"
                  type="number"
                  step="0.001"
                  value={itemNet}
                  onChange={(e) => setItemNet(e.target.value)}
                />
                <GlassInput
                  label="Wholesale Rate (₹/g)"
                  type="number"
                  value={itemRate}
                  onChange={(e) => setItemRate(e.target.value)}
                />
              </div>

              <div className="flex justify-end">
                <GlassButton
                  variant="gold-outline"
                  size="sm"
                  type="button"
                  onClick={handleAddStagedItem}
                  disabled={!itemName.trim()}
                >
                  + Add to Memo List
                </GlassButton>
              </div>
            </div>

            {/* Staged Items List */}
            {stagedItems.length > 0 && (
              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.05] space-y-2">
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] block">
                  Staged Articles ({stagedItems.length})
                </span>
                <div className="divide-y divide-white/[0.04] text-[11px]">
                  {stagedItems.map((item, i) => (
                    <div key={i} className="py-1.5 flex justify-between items-center">
                      <div>
                        <strong>{item.name}</strong> ({item.purity}) · {item.netWeight.toFixed(3)}g
                      </div>
                      <div className="font-mono text-[#DFC488]">{formatINR(item.totalValue)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Validity Term (Days)"
                type="number"
                value={validDays}
                onChange={(e) => setValidDays(e.target.value)}
              />
              <GlassInput
                label="Partner GSTIN (Optional)"
                placeholder="08AABCR1234F1Z3"
                value={partnerGstin}
                onChange={(e) => setPartnerGstin(e.target.value)}
              />
            </div>

            <GlassInput
              label="Remarks / Approval Terms"
              placeholder="e.g. For client inspection in Alwar showroom..."
              value={memoNotes}
              onChange={(e) => setMemoNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsIssueModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={stagedItems.length === 0}>
                Issue & Dispatch Consignment Memo
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 2: Add B2B Partner */}
      {isAddPartnerModalOpen && (
        <GlassDialog
          isOpen={isAddPartnerModalOpen}
          onClose={() => setIsAddPartnerModalOpen(false)}
          title="Add B2B Jeweller Partner (थोक व्यापारी खाता)"
          description="Register retail jeweller or agent for consignment approvals and wholesale orders."
          maxWidth="md"
        >
          <form onSubmit={handleAddPartnerSubmit} className="space-y-4 text-xs">
            <GlassInput
              label="Jewellery Business / Firm Name *"
              placeholder="e.g. Radha Govind Jewellers"
              value={newBizName}
              onChange={(e) => setNewBizName(e.target.value)}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Contact Person Name"
                placeholder="e.g. Ghanshyam Soni"
                value={newContact}
                onChange={(e) => setNewContact(e.target.value)}
              />
              <GlassInput
                label="Mobile Phone *"
                placeholder="+91 94140..."
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="City / Sarafa Bazar"
                placeholder="Alwar / Kota / Jaipur"
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
              />
              <GlassInput
                label="GSTIN Number"
                placeholder="08AABCR1234F1Z3"
                value={newGstin}
                onChange={(e) => setNewGstin(e.target.value)}
              />
            </div>
            <GlassInput
              label="Showroom Address"
              placeholder="Shop #14, Sarafa Bazar..."
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsAddPartnerModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Save B2B Partner
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 3: Settle Len-Den (Partial Return + Differential Wastage/Tunch Billing) */}
      {lenDenMemo && (
        <GlassDialog
          isOpen={!!lenDenMemo}
          onClose={() => setLenDenMemo(null)}
          title={`Settle Len-Den · ${lenDenMemo.memoNumber}`}
          description={`Partner: ${lenDenMemo.jewellerPartnerName} — Return unsold grams back to stock and bill sold items with differential tunch & wastage %.`}
          maxWidth="xl"
        >
          {(() => {
            const pendingWeight = lenDenMemo.items
              .filter((i) => i.status === "on_memo")
              .reduce((s, i) => s + i.netWeight, 0);
            const retWt = parseFloat(ldReturnedWeight) || 0;
            const soldWt = ldSoldLines.reduce((s, l) => s + (parseFloat(l.weight) || 0), 0);
            const remainingWt = Math.max(0, pendingWeight - retWt - soldWt);
            const totalBill = ldSoldLines.reduce((s, l) => {
              const w = parseFloat(l.weight) || 0;
              const t = parseFloat(l.tunchPercent) || 0;
              const wst = parseFloat(l.wastagePercent) || 0;
              const r = parseFloat(l.ratePerGram) || 0;
              return s + Math.round(((w * (t + wst)) / 100) * r);
            }, 0);

            return (
              <form onSubmit={handleLenDenSubmit} className="space-y-4 text-xs">
                <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">Pending With B</span>
                    <span className="font-bold text-[var(--text-primary)]">{pendingWeight.toFixed(3)} g</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">Returning Back</span>
                    <span className="font-bold text-sky-600 dark:text-sky-400">{retWt.toFixed(3)} g</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">Sold & Billing</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">{soldWt.toFixed(3)} g</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">Still Pending Out</span>
                    <span className="font-bold text-[var(--accent-brand)]">{remainingWt.toFixed(3)} g</span>
                  </div>
                </div>

                {/* Returned Gold Section */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[var(--surface-secondary)]/60 border border-[var(--border-subtle)]">
                  <GlassInput
                    label="Returned Unsold Weight Back to A (g)"
                    type="number"
                    step="0.001"
                    suffixSymbol="g"
                    value={ldReturnedWeight}
                    onChange={(e) => setLdReturnedWeight(e.target.value)}
                  />
                  <GlassInput
                    label="Returned Pieces (Optional)"
                    type="number"
                    placeholder="e.g. 24"
                    value={ldReturnedPieces}
                    onChange={(e) => setLdReturnedPieces(e.target.value)}
                  />
                </div>

                {/* Sold Pieces with Differential Tunch & Wastage */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Sold Items Breakdown (Different Tunch / Wastage % per item)
                    </span>
                    <GlassButton
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={<Plus size={12} />}
                      onClick={handleAddLdSoldLine}
                    >
                      + Add Sold Item
                    </GlassButton>
                  </div>

                  <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                    {ldSoldLines.map((line, idx) => {
                      const w = parseFloat(line.weight) || 0;
                      const t = parseFloat(line.tunchPercent) || 0;
                      const wst = parseFloat(line.wastagePercent) || 0;
                      const r = parseFloat(line.ratePerGram) || 0;
                      const fine = (w * (t + wst)) / 100;
                      const amt = Math.round(fine * r);

                      return (
                        <div
                          key={line.id}
                          className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[11px] text-[var(--accent-brand)]">
                              Sold Item #{idx + 1} · Fine: {fine.toFixed(3)}g · Bill: {formatINR(amt)}
                            </span>
                            {ldSoldLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLdSoldLines((prev) => prev.filter((item) => item.id !== line.id))
                                }
                                className="text-[var(--accent-coral)] hover:opacity-80 flex items-center gap-1 text-[11px]"
                              >
                                <Trash2 size={12} /> Remove
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                            <div className="col-span-2">
                              <GlassInput
                                label="Item Name"
                                placeholder="Ring / Chain / Tops"
                                value={line.itemName}
                                onChange={(e) =>
                                  setLdSoldLines((prev) =>
                                    prev.map((it) =>
                                      it.id === line.id ? { ...it, itemName: e.target.value } : it
                                    )
                                  )
                                }
                              />
                            </div>
                            <GlassInput
                              label="Pcs"
                              type="number"
                              min="1"
                              value={line.pieces}
                              onChange={(e) =>
                                setLdSoldLines((prev) =>
                                  prev.map((it) =>
                                    it.id === line.id ? { ...it, pieces: e.target.value } : it
                                  )
                                )
                              }
                            />
                            <GlassInput
                              label="Wt (g)"
                              type="number"
                              step="0.001"
                              value={line.weight}
                              onChange={(e) => {
                                const newVal = e.target.value;
                                setLdSoldLines((prev) => {
                                  const next = prev.map((it) =>
                                    it.id === line.id ? { ...it, weight: newVal } : it
                                  );
                                  const nextSoldSum = next.reduce(
                                    (s, x) => s + (parseFloat(x.weight) || 0),
                                    0
                                  );
                                  setLdReturnedWeight(Math.max(0, pendingWeight - nextSoldSum).toFixed(3));
                                  return next;
                                });
                              }}
                            />
                            <GlassInput
                              label="Tunch %"
                              type="number"
                              step="0.1"
                              value={line.tunchPercent}
                              onChange={(e) =>
                                setLdSoldLines((prev) =>
                                  prev.map((it) =>
                                    it.id === line.id ? { ...it, tunchPercent: e.target.value } : it
                                  )
                                )
                              }
                            />
                            <GlassInput
                              label="Wastage %"
                              type="number"
                              step="0.1"
                              value={line.wastagePercent}
                              onChange={(e) =>
                                setLdSoldLines((prev) =>
                                  prev.map((it) =>
                                    it.id === line.id ? { ...it, wastagePercent: e.target.value } : it
                                  )
                                )
                              }
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                            <div className="flex flex-wrap gap-1">
                              {["Ring", "Chain", "Earring", "Bangle", "Nosepin"].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    setLdSoldLines((prev) =>
                                      prev.map((it) =>
                                        it.id === line.id ? { ...it, itemName: `Gold ${preset}` } : it
                                      )
                                    )
                                  }
                                  className="px-2 py-0.5 rounded bg-[var(--surface-primary)] border border-[var(--border-subtle)] text-[10px] hover:border-[var(--accent-brand)]"
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                            <GlassInput
                              label="Fine Rate (₹/g)"
                              type="number"
                              value={line.ratePerGram}
                              onChange={(e) =>
                                setLdSoldLines((prev) =>
                                  prev.map((it) =>
                                    it.id === line.id ? { ...it, ratePerGram: e.target.value } : it
                                  )
                                )
                              }
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <GlassInput
                  label="Settlement Remarks (Optional)"
                  placeholder="e.g. 490g received back cleanly; 10g billed at differential wastage"
                  value={ldNotes}
                  onChange={(e) => setLdNotes(e.target.value)}
                />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                  <div className="text-xs font-mono">
                    Total Sold Bill: <strong className="text-[var(--accent-brand)]">{formatINR(totalBill)}</strong>
                  </div>
                  <div className="flex justify-end gap-2">
                    <GlassButton variant="ghost" type="button" onClick={() => setLenDenMemo(null)}>
                      Cancel
                    </GlassButton>
                    <GlassButton variant="primary" type="submit">
                      Confirm Return & Generate Len-Den Bill
                    </GlassButton>
                  </div>
                </div>
              </form>
            );
          })()}
        </GlassDialog>
      )}

      {/* Modal 4: Record Local Wholesale Purchase ("Liya Hua Maal" Stock Tally Sync) */}
      {isLocalPurchaseOpen && (
        <GlassDialog
          isOpen={isLocalPurchaseOpen}
          onClose={() => setIsLocalPurchaseOpen(false)}
          title="Local Jeweller Purchase (बाहर से लिया माल)"
          description="Sold or picked an ornament from another local jeweller? Add it here so your inventory & supplier tally stay 100% accurate."
          maxWidth="lg"
        >
          <form onSubmit={handleLocalPurchaseSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Local Jeweller / Wholesaler Name *"
                placeholder="e.g. Shree Balaji Jewellers (Next Shop)"
                required
                value={locJewellerName}
                onChange={(e) => setLocJewellerName(e.target.value)}
              />
              <GlassInput
                label="Jeweller Phone (Optional)"
                placeholder="+91 98..."
                value={locJewellerPhone}
                onChange={(e) => setLocJewellerPhone(e.target.value)}
              />
            </div>

            <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] block">
                Did You Already Sell This to a Customer?
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLocAlreadySold(true)}
                  className={`p-3 rounded-lg border text-left transition-all ${
                    locAlreadySold
                      ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent font-semibold shadow-sm"
                      : "bg-[var(--surface-primary)] border-[var(--border-subtle)] text-[var(--text-primary)]"
                  }`}
                >
                  <div className="text-xs font-semibold">Already Sold to Customer</div>
                  <div className={`text-[11px] mt-0.5 ${locAlreadySold ? "opacity-85" : "text-[var(--text-secondary)]"}`}>
                    Inwards &amp; marks Sold immediately so physical stock tally never mismatches
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setLocAlreadySold(false)}
                  className={`p-3 rounded-lg border text-left transition-all ${
                    !locAlreadySold
                      ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent font-semibold shadow-sm"
                      : "bg-[var(--surface-primary)] border-[var(--border-subtle)] text-[var(--text-primary)]"
                  }`}
                >
                  <div className="text-xs font-semibold">Keep in My Showcase Stock</div>
                  <div className={`text-[11px] mt-0.5 ${!locAlreadySold ? "opacity-85" : "text-[var(--text-secondary)]"}`}>
                    Adds to Showcase inventory + creates supplier payable entry
                  </div>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <GlassInput
                label="Item Name *"
                required
                value={locItemName}
                onChange={(e) => setLocItemName(e.target.value)}
              />
              <div>
                <label className="text-[11px] font-medium text-[var(--text-secondary)] block mb-1.5">
                  Category
                </label>
                <select
                  value={locCategory}
                  onChange={(e) => setLocCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  <option value="Rings">Rings</option>
                  <option value="Chains">Chains</option>
                  <option value="Bangles & Kadas">Bangles & Kadas</option>
                  <option value="Necklaces & Sets">Necklaces & Sets</option>
                  <option value="Earrings & Jhumkas">Earrings & Jhumkas</option>
                  <option value="Mangalsutras">Mangalsutras</option>
                  <option value="Silver Articles & Payal">Silver Articles & Payal</option>
                  <option value="Other">Nosepins & Other</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-medium text-[var(--text-secondary)] block mb-1.5">
                  Purity
                </label>
                <select
                  value={locPurity}
                  onChange={(e) => {
                    const p = e.target.value;
                    setLocPurity(p);
                    if (p === "925" || p === "999") setLocMetal("silver");
                    else setLocMetal("gold");
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  <option value="22K">22K Gold</option>
                  <option value="18K">18K Gold</option>
                  <option value="24K">24K Gold</option>
                  <option value="925">925 Silver</option>
                  <option value="999">999 Silver</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <GlassInput
                label="Weight (g) *"
                type="number"
                step="0.001"
                required
                suffixSymbol="g"
                value={locWeight}
                onChange={(e) => setLocWeight(e.target.value)}
              />
              <GlassInput
                label="Pieces"
                type="number"
                min="1"
                value={locPieces}
                onChange={(e) => setLocPieces(e.target.value)}
              />
              <GlassInput
                label="Tunch (%)"
                type="number"
                step="0.1"
                value={locTunch}
                onChange={(e) => setLocTunch(e.target.value)}
              />
              <GlassInput
                label="Wastage (%)"
                type="number"
                step="0.1"
                value={locWastage}
                onChange={(e) => setLocWastage(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Fine Metal Rate (₹/g)"
                type="number"
                value={locRatePerGram}
                onChange={(e) => setLocRatePerGram(e.target.value)}
              />
              <GlassInput
                label="Payable Amount ₹ (Blank = Auto-calculate)"
                type="number"
                prefixSymbol="₹"
                placeholder="Auto from Wt × (Tunch+Wastage)"
                value={locTotalCost}
                onChange={(e) => setLocTotalCost(e.target.value)}
              />
            </div>

            <GlassInput
              label="Notes / Reference"
              placeholder="e.g. Customer asked specifically for design, billed on Inv #..."
              value={locNotes}
              onChange={(e) => setLocNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <GlassButton variant="ghost" type="button" onClick={() => setIsLocalPurchaseOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Record Local Purchase & Sync Stock Tally
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}
    </div>
  );
};
