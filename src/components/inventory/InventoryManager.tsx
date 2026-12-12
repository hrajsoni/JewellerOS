"use client";

import React, { useState, useRef, useEffect } from "react";
import { StockItem, JewelleryCategory, StockStatus, StockMovementRecord } from "../../modules/inventory/types";
import { formatINR, formatGrams } from "../../lib/formatters";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassBadge } from "../glass/GlassBadge";
import { JewelleryBarcodeTag } from "./JewelleryBarcodeTag";
import { BulkStockImportModal } from "./BulkStockImportModal";
import { StockMovementModal } from "./StockMovementModal";
import { StockAuditModal } from "./StockAuditModal";
import {
  generateBarcodeForIndex,
  generateSkuForCategory,
  getStockMovements,
  updateStockItemStatus,
} from "../../modules/inventory/store";
import {
  Package,
  Plus,
  Search,
  Calculator,
  Coins,
  ShieldCheck,
  CheckCircle2,
  Tag,
  MapPin,
  Sparkles,
  EyeOff,
  Lock,
  Barcode,
  FileSpreadsheet,
  ArrowRightLeft,
  Printer,
  History,
  X,
  Pencil,
} from "lucide-react";
import { useAuth } from "../../modules/auth/AuthContext";

export type EditableStockFields = Partial<
  Pick<
    StockItem,
    | "name"
    | "purity"
    | "grossWeight"
    | "stoneWeight"
    | "otherDeductions"
    | "defaultMakingType"
    | "defaultMakingValue"
    | "acquisitionCost"
    | "trayLocation"
    | "huid"
    | "pieceCount"
    | "diamondCarats"
  >
>;

export interface InventoryManagerProps {
  stockItems: StockItem[];
  onAddStockItem: (item: StockItem) => void;
  onEditStockItem?: (stockItemId: string, updates: EditableStockFields) => void;
  onBulkImportStockItems?: (items: StockItem[]) => void;
  onUpdateStockItemStatus?: (
    stockItemId: string,
    newStatus: StockStatus,
    reason: string,
    newLocation?: string
  ) => void;
  onLoadIntoCalculator: (item: StockItem) => void;
  currentGoldRate: number;
  shopName?: string;
}

export const InventoryManager: React.FC<InventoryManagerProps> = ({
  stockItems,
  onAddStockItem,
  onEditStockItem,
  onBulkImportStockItems,
  onUpdateStockItemStatus,
  onLoadIntoCalculator,
  currentGoldRate,
  shopName = "Sandhya Jewellers",
}) => {
  const { user, hasPermission } = useAuth();
  const canViewCosts = hasPermission("VIEW_PURCHASE_COSTS");

  const [searchQuery, setSearchQuery] = useState("");
  const [metalFilter, setMetalFilter] = useState<"all" | "gold" | "silver">("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Barcode Gun Quick Scan State
  const [barcodeInput, setBarcodeInput] = useState("");
  const [scannedItem, setScannedItem] = useState<StockItem | null>(null);
  const scanInputRef = useRef<HTMLInputElement>(null);

  // Modals State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isTagModalOpen, setIsTagModalOpen] = useState(false);
  const [activeTagItem, setActiveTagItem] = useState<StockItem | null>(null);
  const [isMovementModalOpen, setIsMovementModalOpen] = useState(false);
  const [activeMovementItem, setActiveMovementItem] = useState<StockItem | null>(null);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);

  // Edit Ornament Modal State
  const [editTarget, setEditTarget] = useState<StockItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editPurity, setEditPurity] = useState("");
  const [editGross, setEditGross] = useState("");
  const [editStone, setEditStone] = useState("");
  const [editOtherDed, setEditOtherDed] = useState("");
  const [editMakingType, setEditMakingType] = useState<"percentage" | "per_gram" | "fixed">("percentage");
  const [editMakingVal, setEditMakingVal] = useState("");
  const [editCost, setEditCost] = useState("");
  const [editTray, setEditTray] = useState("");
  const [editHuid, setEditHuid] = useState("");
  const [editPieceCount, setEditPieceCount] = useState("");
  const [editDiamondCarats, setEditDiamondCarats] = useState("");

  const handleOpenEdit = (item: StockItem) => {
    setEditTarget(item);
    setEditName(item.name);
    setEditPurity(String(item.purity));
    setEditGross(String(item.grossWeight));
    setEditStone(String(item.stoneWeight || 0));
    setEditOtherDed(String(item.otherDeductions || 0));
    setEditMakingType(item.defaultMakingType || "percentage");
    setEditMakingVal(String(item.defaultMakingValue || 0));
    setEditCost(String(item.acquisitionCost || 0));
    setEditTray(item.trayLocation || "");
    setEditHuid(item.huid || "");
    setEditPieceCount(item.pieceCount !== undefined ? String(item.pieceCount) : "");
    setEditDiamondCarats(item.diamondCarats !== undefined ? String(item.diamondCarats) : "");
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !onEditStockItem) return;
    const parsedPieces = parseInt(editPieceCount, 10);
    const parsedDia = parseFloat(editDiamondCarats);
    onEditStockItem(editTarget.id, {
      name: editName.trim() || editTarget.name,
      purity: (editPurity.trim() || editTarget.purity) as StockItem["purity"],
      grossWeight: parseFloat(editGross) || editTarget.grossWeight,
      stoneWeight: parseFloat(editStone) || 0,
      otherDeductions: parseFloat(editOtherDed) || 0,
      defaultMakingType: editMakingType,
      defaultMakingValue: parseFloat(editMakingVal) || 0,
      acquisitionCost: canViewCosts ? parseFloat(editCost) || 0 : editTarget.acquisitionCost,
      trayLocation: editTray.trim() || editTarget.trayLocation,
      huid: editHuid.trim() || undefined,
      pieceCount: !Number.isNaN(parsedPieces) && parsedPieces > 0 ? parsedPieces : editTarget.pieceCount,
      diamondCarats: !Number.isNaN(parsedDia) && parsedDia > 0 ? parsedDia : editTarget.diamondCarats,
    });
    setEditTarget(null);
  };

  useEffect(() => {
    setMovements(getStockMovements());
  }, [stockItems]);

  // New item form state
  const [selectedPreset, setSelectedPreset] = useState<string>("Ring");
  const [stockMode, setStockMode] = useState<"single" | "bulk_weight">("single");
  const [isUncountedBulk, setIsUncountedBulk] = useState<boolean>(false);
  const [pieceCount, setPieceCount] = useState<string>("5");
  const [hasDiamond, setHasDiamond] = useState<boolean>(false);
  const [diamondCarats, setDiamondCarats] = useState<string>("");
  const [diamondPieces, setDiamondPieces] = useState<string>("");
  const [diamondClarity, setDiamondClarity] = useState<string>("VVS-EF");

  const [sku, setSku] = useState("");
  const [name, setName] = useState("22K Gold Ring");
  const [category, setCategory] = useState<JewelleryCategory>("Rings");
  const [metal, setMetal] = useState<"gold" | "silver">("gold");
  const [purity, setPurity] = useState("22K");
  const [grossWeight, setGrossWeight] = useState("10.0");
  const [stoneWeight, setStoneWeight] = useState("0");
  const [otherDeductions, setOtherDeductions] = useState("0");
  const [acquisitionCost, setAcquisitionCost] = useState("");
  const [makingVal, setMakingVal] = useState("16");
  const [trayLocation, setTrayLocation] = useState("Tray #1 · Rings");

  const QUICK_ITEM_PRESETS: Array<{
    key: string;
    label: string;
    defaultName: string;
    category: JewelleryCategory;
    metal: "gold" | "silver";
    purity: string;
    tray: string;
    suggestBulk?: boolean;
    suggestUncounted?: boolean;
  }> = [
    { key: "Chain", label: "Chain", defaultName: "22K Gold Chain", category: "Chains", metal: "gold", purity: "22K", tray: "Tray #2 · Chains" },
    { key: "Ring", label: "Ring", defaultName: "22K Gold Ring", category: "Rings", metal: "gold", purity: "22K", tray: "Tray #1 · Rings" },
    { key: "Earring", label: "Earring", defaultName: "22K Gold Earrings", category: "Earrings & Jhumkas", metal: "gold", purity: "22K", tray: "Tray #4 · Earrings" },
    { key: "Nosepin", label: "Nosepin", defaultName: "22K Gold Nosepins", category: "Other", metal: "gold", purity: "22K", tray: "Tray #5 · Nosepins Lot", suggestBulk: true, suggestUncounted: true },
    { key: "Bangle", label: "Bangle", defaultName: "22K Gold Bangles", category: "Bangles & Kadas", metal: "gold", purity: "22K", tray: "Tray #3 · Bangles" },
    { key: "Necklace", label: "Necklace", defaultName: "22K Gold Necklace", category: "Necklaces & Sets", metal: "gold", purity: "22K", tray: "Safe Vault · Bridal" },
    { key: "Mangalsutra", label: "Mangalsutra", defaultName: "22K Gold Mangalsutra", category: "Mangalsutras", metal: "gold", purity: "22K", tray: "Tray #2 · Mangalsutras" },
    { key: "Payal", label: "Payal", defaultName: "925 Silver Payal", category: "Silver Articles & Payal", metal: "silver", purity: "925", tray: "Silver Counter" },
  ];

  const applyPreset = (presetKey: string) => {
    setSelectedPreset(presetKey);
    const p = QUICK_ITEM_PRESETS.find((item) => item.key === presetKey);
    if (!p) return;
    setCategory(p.category);
    setMetal(p.metal);
    setPurity(p.purity);
    setTrayLocation(p.tray);
    setName(p.defaultName);
    if (p.suggestBulk) {
      setStockMode("bulk_weight");
      setIsUncountedBulk(Boolean(p.suggestUncounted));
      if (p.suggestUncounted) setPieceCount("");
    } else if (stockMode === "bulk_weight" && isUncountedBulk) {
      setIsUncountedBulk(false);
    }
  };

  // Barcode Scanner Handler
  const handleBarcodeScan = (e: React.FormEvent) => {
    e.preventDefault();
    const query = barcodeInput.trim().toLowerCase();
    if (!query) return;

    const found = stockItems.find(
      (item) =>
        item.barcode?.toLowerCase() === query ||
        item.sku.toLowerCase() === query ||
        item.sku.toLowerCase().replace(/[^a-z0-9]/g, "") === query.replace(/[^a-z0-9]/g, "")
    );

    if (found) {
      setScannedItem(found);
      setBarcodeInput("");
    } else {
      setScannedItem(null);
    }
  };

  // Filtered items
  const filtered = stockItems.filter((item) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      item.sku.toLowerCase().includes(q) ||
      (item.barcode && item.barcode.toLowerCase().includes(q)) ||
      item.name.toLowerCase().includes(q) ||
      item.trayLocation.toLowerCase().includes(q);
    const matchesMetal = metalFilter === "all" || item.metal === metalFilter;
    const matchesStatus = statusFilter === "all" || item.status === statusFilter;
    return matchesSearch && matchesMetal && matchesStatus;
  });

  // Calculate aggregate weights & piece counts
  const activeStockItems = stockItems.filter((i) => i.status !== "sold");

  const totalGoldGrams = activeStockItems
    .filter((i) => i.metal === "gold")
    .reduce((acc, i) => acc + i.netWeight, 0);

  const totalSilverGrams = activeStockItems
    .filter((i) => i.metal === "silver")
    .reduce((acc, i) => acc + i.netWeight, 0);

  const totalValuation = activeStockItems.reduce((acc, i) => acc + i.acquisitionCost, 0);

  const totalActivePieces = activeStockItems.reduce((acc, i) => {
    if (i.stockMode === "bulk_weight" && i.isUncountedBulk && !i.pieceCount) {
      return acc;
    }
    return acc + (i.pieceCount && i.pieceCount > 0 ? i.pieceCount : 1);
  }, 0);

  const uncountedBulkLots = activeStockItems.filter(
    (i) => i.stockMode === "bulk_weight" && i.isUncountedBulk && !i.pieceCount
  ).length;

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const gross = parseFloat(grossWeight) || 0;
    const stone = hasDiamond ? parseFloat(stoneWeight) || 0 : parseFloat(stoneWeight) || 0;
    const deductions = parseFloat(otherDeductions) || 0;
    const net = Math.max(0, gross - stone - deductions);

    const purityFactor = purity.includes("24K")
      ? 1
      : purity.includes("23K")
      ? 0.958
      : purity.includes("22K")
      ? 0.9167
      : purity.includes("18K")
      ? 0.75
      : purity.includes("14K")
      ? 0.585
      : 0.925;
    const fine = Number((net * purityFactor).toFixed(3));

    const parsedCost = parseFloat(acquisitionCost);
    const ratePerGram = metal === "gold" ? currentGoldRate / 10 : 95;
    const cost =
      !Number.isNaN(parsedCost) && parsedCost > 0
        ? parsedCost
        : Math.round(fine * ratePerGram);

    const making = parseFloat(makingVal) || 16;
    const parsedPieces = parseInt(pieceCount, 10);
    const resolvedPieceCount =
      stockMode === "single"
        ? 1
        : !Number.isNaN(parsedPieces) && parsedPieces > 0
        ? parsedPieces
        : undefined;

    const usedSkus = new Set(stockItems.map((i) => i.sku));
    let skuIdx = stockItems.length + 1;
    while (usedSkus.has(generateSkuForCategory(category, purity, skuIdx))) skuIdx++;
    const assignedSku = sku.trim() || generateSkuForCategory(category, purity, skuIdx);

    const usedBarcodes = new Set(stockItems.map((i) => i.barcode));
    let bcIdx = stockItems.length + 10;
    while (usedBarcodes.has(generateBarcodeForIndex(bcIdx))) bcIdx++;
    const assignedBarcode =
      stockItems.length > 0
        ? generateBarcodeForIndex(bcIdx)
        : `890${Date.now().toString().slice(-7)}`;

    const cleanName =
      name.trim() ||
      (stockMode === "bulk_weight"
        ? resolvedPieceCount
          ? `${purity} ${category} (${resolvedPieceCount} Pcs Lot)`
          : `${purity} ${category} (Bulk Wt Lot)`
        : `${purity} ${category}`);

    const newItem: StockItem = {
      id: `stock-${Date.now()}`,
      sku: assignedSku,
      barcode: assignedBarcode,
      name: cleanName,
      category,
      metal,
      purity: purity as any,
      purityDisplay: `${purity}`,
      grossWeight: Number(gross.toFixed(3)),
      stoneWeight: Number(stone.toFixed(3)),
      otherDeductions: Number(deductions.toFixed(3)),
      netWeight: Number(net.toFixed(3)),
      fineWeight: fine,
      ...(hasDiamond
        ? {
            diamondCarats: parseFloat(diamondCarats) || undefined,
            diamondPieces: parseInt(diamondPieces, 10) || undefined,
            diamondClarity: diamondClarity.trim() || "VVS-EF",
          }
        : {}),
      stockMode,
      pieceCount: resolvedPieceCount,
      isUncountedBulk: stockMode === "bulk_weight" ? isUncountedBulk && !resolvedPieceCount : false,
      hsnCode: "7113",
      acquisitionCost: cost,
      defaultMakingType: "percentage",
      defaultMakingValue: making,
      trayLocation,
      status: "in_showcase",
      dateAdded: new Date().toISOString().split("T")[0],
    };

    onAddStockItem(newItem);
    setIsAddModalOpen(false);

    // Reset form
    setSelectedPreset("Ring");
    setStockMode("single");
    setIsUncountedBulk(false);
    setPieceCount("5");
    setHasDiamond(false);
    setDiamondCarats("");
    setDiamondPieces("");
    setName("22K Gold Ring");
    setSku("");
    setGrossWeight("10.0");
    setStoneWeight("0");
    setOtherDeductions("0");
    setAcquisitionCost("");
  };

  const handleOpenTag = (item: StockItem) => {
    setActiveTagItem(item);
    setIsTagModalOpen(true);
  };

  const handleOpenMovement = (item: StockItem) => {
    setActiveMovementItem(item);
    setIsMovementModalOpen(true);
  };

  const handleUpdateStatus = (
    stockItemId: string,
    newStatus: StockStatus,
    reason: string,
    newLocation?: string
  ) => {
    if (onUpdateStockItemStatus) {
      onUpdateStockItemStatus(stockItemId, newStatus, reason, newLocation);
    } else {
      const res = updateStockItemStatus(stockItemId, newStatus, reason, user, newLocation);
      if (res) {
        setMovements(getStockMovements());
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Jewellery Stock &amp; Vault Inventory
          </h1>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Physical ornaments, bulk weight lots, thermal barcodes, and real-time vault valuation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            variant="secondary"
            size="sm"
            onClick={() => setIsAuditModalOpen(true)}
            icon={<ShieldCheck size={14} className="text-[#DFC488]" />}
          >
            Physical Stock Audit
          </GlassButton>

          <GlassButton
            variant="secondary"
            size="sm"
            onClick={() => setIsBulkModalOpen(true)}
            icon={<FileSpreadsheet size={14} />}
          >
            Bulk Import (Excel/CSV)
          </GlassButton>

          <GlassButton
            variant="primary"
            size="sm"
            onClick={() => setIsAddModalOpen(true)}
            icon={<Plus size={14} />}
          >
            Add New Ornament
          </GlassButton>
        </div>
      </div>

      {/* Barcode Gun Quick Scan Bar */}
      <div className="p-3.5 rounded-2xl bg-black/40 border border-[#C5A059]/25 backdrop-blur-xl space-y-3">
        <form onSubmit={handleBarcodeScan} className="flex items-center gap-2">
          <div className="relative flex-1">
            <Barcode size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#DFC488]" />
            <input
              ref={scanInputRef}
              type="text"
              placeholder="Point Barcode Scanner Gun here or type SKU (e.g. CHN-18K-084, 8901840001) & press Enter..."
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.1] text-xs font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:border-[#C5A059] focus:outline-none focus:ring-1 focus:ring-[#C5A059] transition-all"
            />
          </div>
          <GlassButton type="submit" variant="secondary" size="md">
            Scan / Search
          </GlassButton>
        </form>

        {/* Live Scanned Ornament Card */}
        {scannedItem && (
          <div className="p-3 rounded-xl bg-[#C5A059]/10 border border-[#C5A059]/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#C5A059]/20 flex items-center justify-center text-[#DFC488] font-bold text-xs shrink-0">
                <Tag size={18} />
              </div>
              <div>
                <div className="font-semibold text-xs text-[var(--text-primary)] flex items-center gap-2">
                  <span>{scannedItem.name}</span>
                  <span className="font-mono text-[10px] text-[#DFC488] bg-black/40 px-1.5 py-0.5 rounded border border-white/[0.06]">
                    {scannedItem.sku}
                  </span>
                  <GlassBadge variant={scannedItem.status === "in_showcase" ? "emerald" : "gold"} size="sm">
                    {scannedItem.status.replace("_", " ")}
                  </GlassBadge>
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)] font-mono mt-0.5">
                  GW: {scannedItem.grossWeight}g · NW: {scannedItem.netWeight}g · Purity: {scannedItem.purityDisplay} · Location: {scannedItem.trayLocation}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={() => onLoadIntoCalculator(scannedItem)}
                className="px-2.5 py-1.5 rounded-lg bg-[#C5A059] text-black text-xs font-semibold hover:bg-[#DFC488] transition-all flex items-center gap-1.5"
              >
                <Calculator size={13} />
                <span>Load to Counter Bill</span>
              </button>
              <button
                onClick={() => handleOpenTag(scannedItem)}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-[var(--text-primary)] transition-all flex items-center gap-1.5"
              >
                <Printer size={13} />
                <span>Tag</span>
              </button>
              <button
                onClick={() => setScannedItem(null)}
                className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Aggregate Vault & Showcase Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Total Gold in Shop
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-brand)] num-tabular">
            {formatGrams(totalGoldGrams)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Across Showcase Trays & Safe Vaults
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Total Silver in Shop
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular">
            {(totalSilverGrams / 1000).toFixed(3)} kg
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Payals, utensils, and coins
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Wholesale Asset Valuation
          </span>
          {canViewCosts ? (
            <div className="text-2xl font-semibold text-[var(--accent-emerald)] num-tabular">
              {formatINR(totalValuation)}
            </div>
          ) : (
            <div className="text-sm font-medium text-amber-500 flex items-center gap-1.5 py-1">
              <EyeOff size={14} />
              <span>Masked (Sales Mode)</span>
            </div>
          )}
          <span className="text-[11px] text-[var(--text-secondary)] block">
            {totalActivePieces} Counted Pieces
            {uncountedBulkLots > 0 ? ` + ${uncountedBulkLots} Weight Lot${uncountedBulkLots > 1 ? "s" : ""}` : ""}
          </span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Metal Filter */}
          <div className="p-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] flex items-center gap-1">
            <button
              onClick={() => setMetalFilter("all")}
              className={`px-3 py-1 rounded text-xs transition-colors ${
                metalFilter === "all"
                  ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              All Metals
            </button>
            <button
              onClick={() => setMetalFilter("gold")}
              className={`px-3 py-1 rounded text-xs transition-colors ${
                metalFilter === "gold"
                  ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Gold
            </button>
            <button
              onClick={() => setMetalFilter("silver")}
              className={`px-3 py-1 rounded text-xs transition-colors ${
                metalFilter === "silver"
                  ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Silver
            </button>
          </div>

          {/* Status Filter */}
          <div className="p-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] flex items-center gap-1">
            <button
              onClick={() => setStatusFilter("all")}
              className={`px-2.5 py-1 rounded text-xs transition-colors ${
                statusFilter === "all"
                  ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              All ({stockItems.length})
            </button>
            <button
              onClick={() => setStatusFilter("in_showcase")}
              className={`px-2.5 py-1 rounded text-xs transition-colors ${
                statusFilter === "in_showcase"
                  ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Showcase
            </button>
            <button
              onClick={() => setStatusFilter("in_vault")}
              className={`px-2.5 py-1 rounded text-xs transition-colors ${
                statusFilter === "in_vault"
                  ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Vault Safe
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="w-full sm:w-64">
          <GlassInput
            placeholder="Search SKU, barcode, tray..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            prefixSymbol={<Search size={14} className="text-[var(--text-tertiary)]" />}
          />
        </div>
      </div>

      {/* Stock Table */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-tertiary)] uppercase tracking-wider text-[11px] bg-[var(--surface-secondary)]">
                <th className="py-3 px-4 font-semibold">SKU & Barcode</th>
                <th className="py-3 px-4 font-semibold">Ornament & Category</th>
                <th className="py-3 px-4 font-semibold text-center">Purity</th>
                <th className="py-3 px-4 font-semibold text-right">Gross Wt</th>
                <th className="py-3 px-4 font-semibold text-right">Net Wt</th>
                <th className="py-3 px-4 font-semibold">Tray / Vault</th>
                <th className="py-3 px-4 font-semibold text-right">
                  {canViewCosts ? "Wholesale Cost" : "Cost"}
                </th>
                <th className="py-3 px-4 font-semibold text-right">Counter Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[var(--text-tertiary)]">
                    No matching jewellery pieces in stock.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-white/[0.02] transition-colors group"
                  >
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-[var(--text-primary)]">
                        {item.sku}
                      </div>
                      <div className="font-mono text-[10px] text-[#DFC488] flex items-center gap-1">
                        <Barcode size={10} />
                        <span>{item.barcode || item.sku}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[var(--text-primary)] flex flex-wrap items-center gap-1.5">
                        <span>{item.name}</span>
                        {item.stockMode === "bulk_weight" && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--accent-brand)]/10 text-[var(--accent-brand)] border border-[var(--accent-brand)]/25">
                            {item.pieceCount && item.pieceCount > 0
                              ? `${item.pieceCount} Pcs Lot`
                              : "Bulk Wt Lot"}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-tertiary)] flex flex-wrap items-center gap-1.5">
                        <span>{item.category}</span>
                        {item.diamondCarats ? (
                          <span className="text-[10px] text-sky-600 dark:text-cyan-400 font-mono font-medium">
                            · {item.diamondCarats}ct {item.diamondClarity || "Dia"}
                            {item.diamondPieces ? ` (${item.diamondPieces} stones)` : ""}
                          </span>
                        ) : null}
                        {item.localSourceJeweller ? (
                          <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                            · From {item.localSourceJeweller}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className="font-mono px-2 py-0.5 rounded text-[11px] bg-white/[0.04] text-[#DFC488] border border-white/[0.06]">
                        {item.purityDisplay || item.purity}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[var(--text-secondary)]">
                      {item.grossWeight.toFixed(3)}g
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[var(--text-primary)]">
                      {formatGrams(item.netWeight)}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-secondary)]">
                      <div className="flex items-center gap-1.5">
                        <MapPin size={11} className="text-[#DFC488]" />
                        <span>{item.trayLocation}</span>
                      </div>
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        Status: {item.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[var(--text-secondary)]">
                      {canViewCosts ? (
                        formatINR(item.acquisitionCost)
                      ) : (
                        <span className="text-[10px] text-[var(--text-tertiary)] font-mono flex items-center justify-end gap-1">
                          <EyeOff size={10} className="text-amber-400/70" /> ••••••
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => onLoadIntoCalculator(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#C5A059]/10 text-[#DFC488] border border-[#C5A059]/30 hover:bg-[#C5A059] hover:text-[#08090C] transition-all font-medium text-[11px]"
                          title="Calculate Counter Price for Customer"
                        >
                          <Calculator size={12} />
                          <span>Bill</span>
                        </button>

                        <button
                          onClick={() => handleOpenTag(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.04] text-[var(--text-secondary)] border border-white/[0.08] hover:bg-white/[0.1] hover:text-white transition-all text-[11px]"
                          title="Print Thermal Barcode Tag"
                        >
                          <Tag size={12} />
                          <span>Tag</span>
                        </button>

                        <button
                          onClick={() => handleOpenMovement(item)}
                          className="inline-flex items-center gap-1 p-1 rounded bg-white/[0.04] text-[var(--text-secondary)] border border-white/[0.08] hover:bg-white/[0.1] hover:text-white transition-all text-[11px]"
                          title="Transfer / Change Location"
                        >
                          <ArrowRightLeft size={12} />
                        </button>

                        {onEditStockItem && (
                          <button
                            onClick={() => handleOpenEdit(item)}
                            className="inline-flex items-center gap-1 p-1 rounded bg-white/[0.04] text-[var(--text-secondary)] border border-white/[0.08] hover:bg-[#C5A059]/20 hover:text-[#DFC488] transition-all text-[11px]"
                            title="Edit Purity, Weights, Making or HUID"
                          >
                            <Pencil size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add New Ornament Dialog */}
      <GlassDialog
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Add Stock Item or Bulk Lot"
        description="Tap an item type, choose Single Piece or Bulk Weight Lot, and save in seconds."
        maxWidth="lg"
      >
        <form onSubmit={handleAddItem} className="space-y-4 pt-1">
          {/* 1. Quick Item Presets (Clean, Non-Bulky) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Quick Item Preset
              </label>
              <button
                type="button"
                onClick={() => setSelectedPreset("Custom")}
                className={`text-xs font-medium px-2.5 py-1 rounded-md transition-colors ${
                  selectedPreset === "Custom"
                    ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                + Custom Item
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ITEM_PRESETS.map((p) => {
                const isSelected = selectedPreset === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyPreset(p.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                      isSelected
                        ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] border-transparent shadow-sm font-semibold"
                        : "bg-[var(--surface-secondary)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--accent-gold-border)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Entry Mode: Single Piece vs Bulk Lot (Weight + Optional Pieces) */}
          <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-[var(--text-primary)] block">
                  Entry Mode (एक पीस या थोक वजन)
                </span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Use Bulk Lot for e.g. 5 rings = 20g total, or 1000g nosepins by weight
                </span>
              </div>
              <div className="inline-flex p-1 rounded-lg bg-[var(--surface-primary)] border border-[var(--border-subtle)] text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setStockMode("single");
                    setIsUncountedBulk(false);
                  }}
                  className={`px-3 py-1 rounded-md font-medium transition-colors ${
                    stockMode === "single"
                      ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Single Piece
                </button>
                <button
                  type="button"
                  onClick={() => setStockMode("bulk_weight")}
                  className={`px-3 py-1 rounded-md font-medium transition-colors ${
                    stockMode === "bulk_weight"
                      ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Bulk Lot (Wt / Pcs)
                </button>
              </div>
            </div>

            {stockMode === "bulk_weight" && (
              <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <GlassInput
                    label={isUncountedBulk ? "Piece Count (Optional — Leave blank if uncounted)" : "Total Pieces in Lot (e.g. 5 Rings)"}
                    type="number"
                    min="1"
                    placeholder={isUncountedBulk ? "Optional (e.g. 100)" : "e.g. 5"}
                    value={pieceCount}
                    onChange={(e) => {
                      setPieceCount(e.target.value);
                      if (e.target.value.trim()) setIsUncountedBulk(false);
                    }}
                  />
                </div>
                <label className="flex items-start gap-2.5 cursor-pointer p-2.5 rounded-lg bg-[var(--surface-primary)] border border-[var(--border-subtle)] text-xs">
                  <input
                    type="checkbox"
                    checked={isUncountedBulk}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIsUncountedBulk(checked);
                      if (checked) setPieceCount("");
                    }}
                    className="mt-0.5 rounded border-[var(--border-subtle)] accent-[#C5A059]"
                  />
                  <div>
                    <span className="font-semibold text-[var(--text-primary)] block">
                      Uncounted Weight-Only Lot
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)]">
                      Best for 500g–1000g small nosepins/tops where pieces aren&apos;t counted
                    </span>
                  </div>
                </label>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <GlassInput
              label="Item Name *"
              placeholder="e.g. 22K Gold Ring"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <GlassInput
              label="Custom SKU (Optional)"
              placeholder="Leave blank to auto-generate"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <GlassSelect
              className="md:col-span-4"
              label="Category"
              value={category}
              onChange={(val) => setCategory(val as JewelleryCategory)}
              options={[
                { value: "Chains", label: "Chains", dotColor: "#D99B26" },
                { value: "Bangles & Kadas", label: "Bangles & Kadas", dotColor: "#B67B14" },
                { value: "Rings", label: "Rings", dotColor: "#4F8FF7" },
                { value: "Necklaces & Sets", label: "Necklaces & Sets", dotColor: "#9B6CF6" },
                { value: "Earrings & Jhumkas", label: "Earrings & Jhumkas", dotColor: "#E07A38" },
                { value: "Mangalsutras", label: "Mangalsutras", dotColor: "#C93B3B" },
                { value: "Silver Articles & Payal", label: "Silver Articles & Payal", dotColor: "#94A3B8" },
                { value: "Coins & Bullion", label: "Coins & Bullion", dotColor: "#1B7F46" },
                { value: "Other", label: "Nosepins & Other", dotColor: "#64748B" },
              ]}
            />

            <div className="md:col-span-3">
              <label className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5 block">
                Metal
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => {
                    setMetal("gold");
                    setPurity("22K");
                  }}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-semibold transition-all ${
                    metal === "gold"
                      ? "bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-[#D99B26]" />
                  Gold
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMetal("silver");
                    setPurity("925");
                  }}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-semibold transition-all ${
                    metal === "silver"
                      ? "bg-[var(--surface-primary)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-slate-400" />
                  Silver
                </button>
              </div>
            </div>

            <GlassSelect
              className="md:col-span-5"
              label="Purity"
              value={purity}
              onChange={(val) => setPurity(val)}
              options={
                metal === "gold"
                  ? [
                      { value: "22K", label: "22K (916)", badge: "91.6%", dotColor: "#D99B26" },
                      { value: "18K", label: "18K (750)", badge: "75.0%", dotColor: "#E07A38" },
                      { value: "24K", label: "24K (999)", badge: "99.9%", dotColor: "#B67B14" },
                      { value: "23K", label: "23K", badge: "95.8%", dotColor: "#D99B26" },
                      { value: "14K", label: "14K (585)", badge: "58.5%", dotColor: "#94A3B8" },
                    ]
                  : [
                      { value: "925", label: "925 Sterling", badge: "92.5%", dotColor: "#94A3B8" },
                      { value: "999", label: "999 Fine Silver", badge: "99.9%", dotColor: "#CBD5E1" },
                      { value: "900", label: "900 Coin Silver", badge: "90.0%", dotColor: "#64748B" },
                    ]
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <GlassInput
              label={stockMode === "bulk_weight" ? "Total Lot Gross Weight (g) *" : "Gross Weight (g) *"}
              type="number"
              step="0.001"
              required
              suffixSymbol="g"
              value={grossWeight}
              onChange={(e) => setGrossWeight(e.target.value)}
            />
            <GlassInput
              label="Stone Deduction (g)"
              type="number"
              step="0.001"
              suffixSymbol="g"
              value={stoneWeight}
              onChange={(e) => setStoneWeight(e.target.value)}
            />
            <GlassInput
              label="Other (Lac/Wax g)"
              type="number"
              step="0.001"
              suffixSymbol="g"
              value={otherDeductions}
              onChange={(e) => setOtherDeductions(e.target.value)}
            />
          </div>

          {/* 3. Optional Diamond / Solitaire Studded Toggle */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-secondary)]/60 p-3">
            <label className="flex items-center justify-between cursor-pointer text-xs">
              <span className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Sparkles size={14} className="text-[var(--accent-brand)]" />
                Has Diamond / Polki / Stone Studded?
              </span>
              <input
                type="checkbox"
                checked={hasDiamond}
                onChange={(e) => setHasDiamond(e.target.checked)}
                className="w-4 h-4 accent-[#C5A059]"
              />
            </label>

            {hasDiamond && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 border-t border-[var(--border-subtle)]">
                <GlassInput
                  label="Diamond Carats (ct)"
                  type="number"
                  step="0.01"
                  placeholder="e.g. 0.35"
                  suffixSymbol="ct"
                  value={diamondCarats}
                  onChange={(e) => setDiamondCarats(e.target.value)}
                />
                <GlassInput
                  label="Diamond Pieces"
                  type="number"
                  min="1"
                  placeholder="e.g. 12"
                  value={diamondPieces}
                  onChange={(e) => setDiamondPieces(e.target.value)}
                />
                <GlassInput
                  label="Clarity / Grade"
                  placeholder="e.g. VVS-EF / VS-GH"
                  value={diamondClarity}
                  onChange={(e) => setDiamondClarity(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <GlassInput
              label="Purchase Cost ₹ (Leave blank to auto-estimate)"
              type="number"
              prefixSymbol="₹"
              placeholder="Auto-calculated from metal"
              value={acquisitionCost}
              onChange={(e) => setAcquisitionCost(e.target.value)}
            />
            <GlassInput
              label="Default Making Charge (%)"
              type="number"
              suffixSymbol="%"
              value={makingVal}
              onChange={(e) => setMakingVal(e.target.value)}
            />
            <GlassInput
              label="Tray / Vault Location"
              value={trayLocation}
              onChange={(e) => setTrayLocation(e.target.value)}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[var(--border-subtle)]">
            <div className="text-[11px] text-[var(--text-secondary)] font-mono">
              {(() => {
                const netPreview = Math.max(
                  0,
                  (parseFloat(grossWeight) || 0) -
                    (parseFloat(stoneWeight) || 0) -
                    (parseFloat(otherDeductions) || 0)
                );
                if (stockMode === "bulk_weight") {
                  const pcs = parseInt(pieceCount, 10);
                  if (!Number.isNaN(pcs) && pcs > 0) {
                    return `Lot Preview: ${pcs} Pcs · ${netPreview.toFixed(3)}g total (~${(netPreview / pcs).toFixed(2)}g/pc)`;
                  }
                  return `Bulk Weight Preview: ${netPreview.toFixed(3)}g total (Uncounted lot)`;
                }
                return `Net Weight Preview: ${netPreview.toFixed(3)}g`;
              })()}
            </div>
            <div className="flex justify-end gap-2">
              <GlassButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsAddModalOpen(false)}
              >
                Cancel
              </GlassButton>
              <GlassButton type="submit" variant="primary" size="sm">
                Save to Stock
              </GlassButton>
            </div>
          </div>
        </form>
      </GlassDialog>

      {/* Jewellery Barcode Tag Printable Modal */}
      <JewelleryBarcodeTag
        isOpen={isTagModalOpen}
        onClose={() => setIsTagModalOpen(false)}
        item={activeTagItem}
        shopName={shopName}
      />

      {/* Bulk Stock Import Modal */}
      <BulkStockImportModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        onImportItems={(imported) => {
          if (onBulkImportStockItems) {
            onBulkImportStockItems(imported);
          } else {
            imported.forEach((it) => onAddStockItem(it));
          }
        }}
        existingCount={stockItems.length}
      />

      {/* Stock Movement Modal */}
      <StockMovementModal
        isOpen={isMovementModalOpen}
        onClose={() => setIsMovementModalOpen(false)}
        item={activeMovementItem}
        onUpdateStatus={handleUpdateStatus}
        movementHistory={movements}
      />

      {/* Physical Stock Audit & Tray Reconciliation Modal */}
      <StockAuditModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        onStockUpdated={(newStock) => {
          if (onBulkImportStockItems) {
            onBulkImportStockItems(newStock);
          }
        }}
      />

      {/* Edit Stock Item Modal */}
      {editTarget && (
        <GlassDialog
          isOpen={!!editTarget}
          onClose={() => setEditTarget(null)}
          title={`Edit Stock Piece · ${editTarget.sku}`}
          description={`Barcode: ${editTarget.barcode} · Net & fine weights automatically recalculate upon save.`}
          maxWidth="lg"
        >
          <form onSubmit={handleEditSubmit} className="space-y-4 pt-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <GlassInput
                label="Ornament Name *"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
              <GlassInput
                label="Purity (e.g. 22K, 18K, 999)"
                required
                value={editPurity}
                onChange={(e) => setEditPurity(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <GlassInput
                label="Gross Weight (g) *"
                type="number"
                step="0.001"
                suffixSymbol="g"
                required
                value={editGross}
                onChange={(e) => setEditGross(e.target.value)}
              />
              <GlassInput
                label="Stone Deduction (g)"
                type="number"
                step="0.001"
                suffixSymbol="g"
                value={editStone}
                onChange={(e) => setEditStone(e.target.value)}
              />
              <GlassInput
                label="Other (Lac/Wax g)"
                type="number"
                step="0.001"
                suffixSymbol="g"
                value={editOtherDed}
                onChange={(e) => setEditOtherDed(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <GlassSelect
                label="Making Charge Type"
                value={editMakingType}
                onChange={(val) =>
                  setEditMakingType(val as "percentage" | "per_gram" | "fixed")
                }
                options={[
                  { value: "percentage", label: "% on Metal Value", badge: "%" },
                  { value: "per_gram", label: "₹ / gram", badge: "/g" },
                  { value: "fixed", label: "Flat ₹", badge: "₹" },
                ]}
              />
              <GlassInput
                label="Making Value"
                type="number"
                step="0.01"
                value={editMakingVal}
                onChange={(e) => setEditMakingVal(e.target.value)}
              />
              <GlassInput
                label="BIS HUID (6-char)"
                placeholder="e.g. A8K9M2"
                value={editHuid}
                onChange={(e) => setEditHuid(e.target.value.toUpperCase())}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <GlassInput
                label="Display Location / Tray"
                value={editTray}
                onChange={(e) => setEditTray(e.target.value)}
              />
              {canViewCosts && (
                <GlassInput
                  label="Acquisition Cost (₹)"
                  type="number"
                  prefixSymbol="₹"
                  value={editCost}
                  onChange={(e) => setEditCost(e.target.value)}
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <GlassInput
                label="Piece Count (Bulk Lots)"
                type="number"
                min="1"
                placeholder="e.g. 5"
                value={editPieceCount}
                onChange={(e) => setEditPieceCount(e.target.value)}
              />
              <GlassInput
                label="Diamond Carats (ct)"
                type="number"
                step="0.01"
                placeholder="Optional"
                value={editDiamondCarats}
                onChange={(e) => setEditDiamondCarats(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.06]">
              <GlassButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setEditTarget(null)}
              >
                Cancel
              </GlassButton>
              <GlassButton type="submit" variant="primary" size="sm">
                Save Changes to Inventory
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}
    </div>
  );
};
