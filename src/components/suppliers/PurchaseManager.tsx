"use client";

import React, { useState } from "react";
import {
  SupplierProfile,
  PurchaseInvoice,
  PurchaseItemInput,
  SupplierPaymentRecord,
  NewSupplierInput,
  SupplierStatementSummary,
} from "../../modules/suppliers/types";
import { buildSupplierStatement, isSafeClientDocumentUrl } from "../../modules/suppliers/statement";
import { JewelleryCategory, StockItem } from "../../modules/inventory/types";
import { GoldPurityKey, SilverPurityKey, MakingChargeType } from "../../modules/pricing/types";
import { formatINR, formatGrams } from "../../lib/formatters";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassInput } from "../glass/GlassInput";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassDialog } from "../glass/GlassDialog";
import {
  Truck,
  Plus,
  Search,
  Receipt,
  UserPlus,
  Coins,
  CreditCard,
  Building2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Trash2,
  MessageCircle,
  Eye,
  ArrowRight,
  ShieldCheck,
  Scale,
  FileText,
  RotateCcw,
  ExternalLink,
} from "lucide-react";
import { useAuth } from "../../modules/auth/AuthContext";
import { toIstDateString } from "../../lib/datePolicy";

export interface PurchaseManagerProps {
  suppliers: SupplierProfile[];
  purchases: PurchaseInvoice[];
  payments: SupplierPaymentRecord[];
  onRecordPurchase: (
    invoice: Omit<PurchaseInvoice, "id" | "createdAt">
  ) => Promise<void> | void;
  onAddSupplier: (input: NewSupplierInput) => Promise<void> | void;
  onPaySupplier: (
    payment: Omit<SupplierPaymentRecord, "id" | "date">
  ) => Promise<void> | void;
  onPurchaseReturn?: (payload: {
    purchaseId: string;
    returnAmount: number;
    gstReversed?: number;
    refundMode?: "PAYABLE_CREDIT" | "Cash" | "Bank Transfer" | "UPI";
    reason?: string;
    idempotencyKey?: string;
  }) => Promise<void> | void;
  onReversePayment?: (payload: {
    paymentId: string;
    reason: string;
    idempotencyKey?: string;
  }) => Promise<void> | void;
  onLoadSupplierStatement?: (supplierId: string) => Promise<SupplierStatementSummary | null>;
  gold24kRate: number;
}

export const PurchaseManager: React.FC<PurchaseManagerProps> = ({
  suppliers,
  purchases,
  payments,
  onRecordPurchase,
  onAddSupplier,
  onPaySupplier,
  onPurchaseReturn,
  onReversePayment,
  onLoadSupplierStatement,
  gold24kRate,
}) => {
  const { hasPermission } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<"suppliers" | "invoices" | "payments">("suppliers");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals State
  const [isNewPurchaseModalOpen, setIsNewPurchaseModalOpen] = useState(false);
  const [isAddSupplierModalOpen, setIsAddSupplierModalOpen] = useState(false);
  const [isPaySupplierModalOpen, setIsPaySupplierModalOpen] = useState(false);
  const [selectedSupplierForPay, setSelectedSupplierForPay] = useState<SupplierProfile | null>(null);
  const [selectedSupplierStatement, setSelectedSupplierStatement] = useState<SupplierProfile | null>(null);

  // New Supplier Form State
  const [supName, setSupName] = useState("");
  const [supContact, setSupContact] = useState("");
  const [supPhone, setSupPhone] = useState("+91 ");
  const [supCity, setSupCity] = useState("Mumbai");
  const [supGstin, setSupGstin] = useState("");
  const [supPan, setSupPan] = useState("");
  const [supMetal, setSupMetal] = useState<"gold" | "silver" | "both">("gold");
  const [supOpeningBalance, setSupOpeningBalance] = useState("0");

  // New Purchase Invoice Form State
  const [isSimpleParchaMode, setIsSimpleParchaMode] = useState(true);
  const [parchaDesc, setParchaDesc] = useState("22K Wholesale Gold Lot");
  const [parchaWeight, setParchaWeight] = useState("25.0");
  const [parchaPurity, setParchaPurity] = useState<"22K" | "18K" | "24K" | "925">("22K");
  const [parchaTotalAmount, setParchaTotalAmount] = useState("");
  const [purSupplierId, setPurSupplierId] = useState(() => suppliers[0]?.id || "");
  const [purInvoiceNumber, setPurInvoiceNumber] = useState(
    () => `PUR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [purDate, setPurDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [purApplyGst, setPurApplyGst] = useState(true);
  const [purInputTaxEligible, setPurInputTaxEligible] = useState(true);
  const [purDocumentUrl, setPurDocumentUrl] = useState("");
  const [purUseSplitSettlement, setPurUseSplitSettlement] = useState(false);
  const [splitCash, setSplitCash] = useState("0");
  const [splitBank, setSplitBank] = useState("0");
  const [splitUpi, setSplitUpi] = useState("0");
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [purPaymentMode, setPurPaymentMode] = useState<
    "Cash" | "Bank Transfer" | "UPI" | "Cheque" | "Credit"
  >("Credit");
  const [purAmountPaid, setPurAmountPaid] = useState("0");
  const [purPaymentRef, setPurPaymentRef] = useState("");

  // Statement, Purchase Return & Payment Reversal Modal States
  const [statementData, setStatementData] = useState<SupplierStatementSummary | null>(null);
  const [statementLoading, setStatementLoading] = useState(false);
  const [returnTargetPurchase, setReturnTargetPurchase] = useState<PurchaseInvoice | null>(null);
  const [returnAmountStr, setReturnAmountStr] = useState("");
  const [returnGstStr, setReturnGstStr] = useState("0");
  const [returnRefundMode, setReturnRefundMode] = useState<"PAYABLE_CREDIT" | "Cash" | "Bank Transfer" | "UPI">("PAYABLE_CREDIT");
  const [returnReason, setReturnReason] = useState("Supplier quality/rate return");
  const [returnError, setReturnError] = useState<string | null>(null);
  const [reverseTargetPayment, setReverseTargetPayment] = useState<SupplierPaymentRecord | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [reverseError, setReverseError] = useState<string | null>(null);

  // Purchase Items State
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItemInput[]>([
    {
      description: "22K Solid Rajputana Bangles",
      category: "Bangles & Kadas",
      metal: "gold",
      purity: "22K",
      purityDisplay: "22K (916)",
      grossWeight: 25.0,
      stoneWeight: 0,
      netWeight: 25.0,
      fineWeight: 22.917,
      metalRate: gold24kRate,
      metalValue: 343750,
      makingType: "percentage",
      makingRate: 10,
      makingCharges: 34375,
      stoneValue: 0,
      subtotal: 378125,
      trayLocation: "Vault Safe #A",
    },
  ]);

  // Payment Modal State
  const [paySettlementMode, setPaySettlementMode] = useState<"CASH_BANK" | "BHAV_CUT">("CASH_BANK");
  const [payFineGrams, setPayFineGrams] = useState("");
  const [payBhavRate, setPayBhavRate] = useState(() => String(Math.round(gold24kRate / 10) || 14500));
  const [payDate, setPayDate] = useState(() => toIstDateString());
  const [payAllowAdvance, setPayAllowAdvance] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"Cash" | "Bank Transfer" | "UPI" | "Cheque">("Bank Transfer");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");

  // Filtered Suppliers
  const filteredSuppliers = suppliers.filter((s) => {
    const q = searchQuery.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.contactPerson.toLowerCase().includes(q) ||
      s.city.toLowerCase().includes(q) ||
      (s.gstin && s.gstin.toLowerCase().includes(q))
    );
  });

  // Aggregates
  const totalOutstandingLiability = suppliers.reduce((sum, s) => sum + s.outstandingBalanceINR, 0);
  const totalFineGoldDue = suppliers.reduce((sum, s) => sum + s.fineGoldBalanceGrams, 0);
  const totalSpendPurchases = purchases.reduce((sum, p) => sum + p.grandTotal, 0);

  // Purchase form item management
  const handleItemWeightChange = (index: number, grossStr: string, stoneStr: string) => {
    const gross = parseFloat(grossStr) || 0;
    const stone = parseFloat(stoneStr) || 0;
    const net = Math.max(0, gross - stone);

    setPurchaseItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const purityPct =
          item.purity === "24K"
            ? 0.999
            : item.purity === "22K"
            ? 0.9167
            : item.purity === "18K"
            ? 0.75
            : item.purity === "925"
            ? 0.925
            : 0.585;
        const fine = net * purityPct;
        const ratePerGram = (item.metalRate / 10);
        const metalVal = Math.round(fine * (item.metalRate / 10));
        const making =
          item.makingType === "percentage"
            ? Math.round((metalVal * item.makingRate) / 100)
            : Math.round(net * item.makingRate);
        const subtotal = metalVal + making + item.stoneValue;

        return {
          ...item,
          grossWeight: gross,
          stoneWeight: stone,
          netWeight: net,
          fineWeight: fine,
          metalValue: metalVal,
          makingCharges: making,
          subtotal,
        };
      })
    );
  };

  const handleAddNewPurchaseItem = () => {
    setPurchaseItems((prev) => [
      ...prev,
      {
        description: `Gold Ornament #${prev.length + 1}`,
        category: "Chains",
        metal: "gold",
        purity: "22K",
        purityDisplay: "22K (916)",
        grossWeight: 10.0,
        stoneWeight: 0,
        netWeight: 10.0,
        fineWeight: 9.167,
        metalRate: gold24kRate,
        metalValue: Math.round(9.167 * (gold24kRate / 10)),
        makingType: "percentage",
        makingRate: 10,
        makingCharges: Math.round(9.167 * (gold24kRate / 10) * 0.1),
        stoneValue: 0,
        subtotal: Math.round(9.167 * (gold24kRate / 10) * 1.1),
        trayLocation: "Vault Safe #A",
      },
    ]);
  };

  const handleRemovePurchaseItem = (index: number) => {
    setPurchaseItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Compute purchase invoice totals
  const parchaWtNum = parseFloat(parchaWeight) || 0;
  const parchaEstTotal = Math.round(
    parchaWtNum *
      (parchaPurity === "24K" ? 1 : parchaPurity === "22K" ? 0.9167 : parchaPurity === "18K" ? 0.75 : 0.925) *
      (gold24kRate / 10)
  );
  const parchaFinalTotal = parseFloat(parchaTotalAmount) || parchaEstTotal;

  const purchaseSubtotal = isSimpleParchaMode
    ? parchaFinalTotal
    : purchaseItems.reduce((sum, i) => sum + i.subtotal, 0);
  const purchaseTotalMaking = isSimpleParchaMode
    ? 0
    : purchaseItems.reduce((sum, i) => sum + i.makingCharges, 0);
  const purchaseGst = purApplyGst ? Math.round(purchaseSubtotal * 0.03) : 0;
  const purchaseGrandTotal = purchaseSubtotal + purchaseGst;
  const splitCashNum = Math.max(0, parseFloat(splitCash) || 0);
  const splitBankNum = Math.max(0, parseFloat(splitBank) || 0);
  const splitUpiNum = Math.max(0, parseFloat(splitUpi) || 0);
  const purchasePaid = purUseSplitSettlement
    ? Math.round((splitCashNum + splitBankNum + splitUpiNum) * 100) / 100
    : parseFloat(purAmountPaid) || 0;
  const purchaseBalanceDue = Math.max(0, Math.round((purchaseGrandTotal - purchasePaid) * 100) / 100);

  const handleOpenStatement = async (sup: SupplierProfile) => {
    setSelectedSupplierStatement(sup);
    setStatementLoading(true);
    try {
      if (onLoadSupplierStatement) {
        const res = await onLoadSupplierStatement(sup.id);
        setStatementData(res || buildSupplierStatement(sup, purchases, payments));
      } else {
        setStatementData(buildSupplierStatement(sup, purchases, payments));
      }
    } finally {
      setStatementLoading(false);
    }
  };

  const handleSubmitPurchaseInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setPurchaseError(null);
    const activeSupId = purSupplierId || suppliers[0]?.id;
    if (!activeSupId) {
      setPurchaseError("Please add or select a supplier first.");
      return;
    }
    const sup = suppliers.find((s) => s.id === activeSupId);
    if (!sup) return;

    if (purDocumentUrl.trim() && !isSafeClientDocumentUrl(purDocumentUrl)) {
      setPurchaseError("Document URL must be a safe https:// URL or relative /api/media/ key.");
      return;
    }

    if (purchasePaid > purchaseGrandTotal) {
      setPurchaseError("Amount paid cannot exceed Grand Purchase Total.");
      return;
    }

    const splitPayments = purUseSplitSettlement
      ? [
          ...(splitCashNum > 0 ? [{ method: "Cash", amount: splitCashNum }] : []),
          ...(splitBankNum > 0 ? [{ method: "Bank Transfer", amount: splitBankNum, referenceNo: purPaymentRef || undefined }] : []),
          ...(splitUpiNum > 0 ? [{ method: "UPI", amount: splitUpiNum }] : []),
        ]
      : undefined;

    const finalItems: PurchaseItemInput[] = isSimpleParchaMode
      ? [
          {
            description: parchaDesc.trim() || "Wholesale Purchase Lot",
            category: "Chains",
            metal: parchaPurity === "925" ? "silver" : "gold",
            purity: parchaPurity,
            purityDisplay: `${parchaPurity} Touch`,
            grossWeight: parchaWtNum,
            stoneWeight: 0,
            netWeight: parchaWtNum,
            fineWeight: Number(
              (
                parchaWtNum *
                (parchaPurity === "24K" ? 1 : parchaPurity === "22K" ? 0.9167 : parchaPurity === "18K" ? 0.75 : 0.925)
              ).toFixed(3)
            ),
            metalRate: gold24kRate,
            metalValue: purchaseSubtotal,
            makingType: "fixed",
            makingRate: 0,
            makingCharges: 0,
            stoneValue: 0,
            subtotal: purchaseSubtotal,
            stockMode: "bulk_weight",
            trayLocation: "Vault Safe #A",
          },
        ]
      : purchaseItems;

    try {
      await onRecordPurchase({
        invoiceNumber: purInvoiceNumber.trim(),
        supplierId: sup.id,
        supplierName: sup.name,
        invoiceDate: purDate,
        items: finalItems,
        itemsSubtotal: purchaseSubtotal,
        totalMaking: purchaseTotalMaking,
        totalGst: purchaseGst,
        grandTotal: purchaseGrandTotal,
        amountPaid: purchasePaid,
        balanceDue: purchaseBalanceDue,
        paymentMethod: purUseSplitSettlement ? "SPLIT" : purPaymentMode,
        payments: splitPayments,
        paymentRef: purPaymentRef || undefined,
        inputTaxEligible: purApplyGst ? purInputTaxEligible : true,
        documentUrl: purDocumentUrl.trim() || null,
        status: purchaseBalanceDue === 0 ? "paid" : purchasePaid > 0 ? "partial" : "pending",
      });

      setIsNewPurchaseModalOpen(false);
      setParchaTotalAmount("");
      setPurDocumentUrl("");
      setSplitCash("0");
      setSplitBank("0");
      setSplitUpi("0");
      setPurInvoiceNumber(`PUR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);
    } catch (err) {
      setPurchaseError(err instanceof Error ? err.message : "Failed to record purchase invoice.");
    }
  };

  const handleSubmitPurchaseReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTargetPurchase || !onPurchaseReturn) return;
    setReturnError(null);
    const amt = parseFloat(returnAmountStr) || 0;
    const gstRev = returnTargetPurchase.inputTaxEligible === false ? 0 : parseFloat(returnGstStr) || 0;
    if (amt <= 0) {
      setReturnError("Return amount must be positive.");
      return;
    }
    try {
      await onPurchaseReturn({
        purchaseId: returnTargetPurchase.id,
        returnAmount: amt,
        gstReversed: gstRev,
        refundMode: returnRefundMode,
        reason: returnReason.trim() || "Supplier quality/rate return",
        idempotencyKey: `pret-${returnTargetPurchase.id}-${Date.now()}`,
      });
      setReturnTargetPurchase(null);
      setReturnAmountStr("");
      setReturnGstStr("0");
    } catch (err) {
      setReturnError(err instanceof Error ? err.message : "Failed to process purchase return.");
    }
  };

  const handleSubmitReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTargetPayment || !onReversePayment) return;
    setReverseError(null);
    if (reverseReason.trim().length < 3) {
      setReverseError("Please provide a reversal reason (at least 3 characters).");
      return;
    }
    try {
      await onReversePayment({
        paymentId: reverseTargetPayment.id,
        reason: reverseReason.trim(),
        idempotencyKey: `rev-${reverseTargetPayment.id}-${Date.now()}`,
      });
      setReverseTargetPayment(null);
      setReverseReason("");
    } catch (err) {
      setReverseError(err instanceof Error ? err.message : "Failed to reverse supplier payment.");
    }
  };

  const handleCreateSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;

    onAddSupplier({
      name: supName.trim(),
      contactPerson: supContact.trim(),
      phone: supPhone.trim(),
      city: supCity.trim(),
      gstin: supGstin.trim() || undefined,
      panNumber: supPan.trim() || undefined,
      metalSupplied: supMetal,
      openingBalanceINR: parseFloat(supOpeningBalance) || 0,
    });

    setIsAddSupplierModalOpen(false);
    setSupName("");
    setSupContact("");
    setSupPhone("+91 ");
  };

  const handleExecutePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplierForPay) return;
    const fine = parseFloat(payFineGrams) || 0;
    const rate = parseFloat(payBhavRate) || 0;
    const amt = paySettlementMode === "BHAV_CUT" && fine > 0 && rate > 0
      ? Math.round(fine * rate * 100) / 100
      : parseFloat(payAmount) || 0;
    if (amt <= 0) return;

    setPayError(null);
    try {
      await onPaySupplier({
        supplierId: selectedSupplierForPay.id,
        supplierName: selectedSupplierForPay.name,
        amount: amt,
        method: paySettlementMode === "BHAV_CUT" ? "Bullion Bhav-Cut" : payMethod,
        settlementMode: paySettlementMode,
        fineGrams: paySettlementMode === "BHAV_CUT" ? fine : undefined,
        bhavRatePerGram: paySettlementMode === "BHAV_CUT" ? rate : undefined,
        paymentDate: payDate,
        allowAdvance: payAllowAdvance,
        referenceNo: payRef.trim() || undefined,
        notes: payNotes.trim() || undefined,
      });

      setIsPaySupplierModalOpen(false);
      setSelectedSupplierForPay(null);
      setPayAmount("");
      setPayFineGrams("");
      setPayRef("");
      setPayNotes("");
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Failed to record supplier payment");
    }
  };

  const handleShareStatement = (sup: SupplierProfile) => {
    const cleanPhone = sup.phone.replace(/[^0-9]/g, "");
    const msg =
      `*SUPPLIER STATEMENT · SANDHYA JEWELLERS*\n` +
      `Supplier: *${sup.name}* (${sup.contactPerson})\n` +
      `City: ${sup.city} · GSTIN: ${sup.gstin || "N/A"}\n` +
      `--------------------------------\n` +
      `Total Purchased: ${formatINR(sup.totalPurchasedINR)} (${formatGrams(sup.totalPurchasedGrams)})\n` +
      `Bullion Balance: ${formatGrams(sup.fineGoldBalanceGrams)} 24K Fine\n` +
      `*Current Outstanding Payable: ${formatINR(sup.outstandingBalanceINR)}*\n` +
      `--------------------------------\n` +
      `_Official Account Ledger Snapshot_`;

    const target = cleanPhone.length === 10 ? "91" + cleanPhone : cleanPhone || "";
    const url = target
      ? `https://wa.me/${target}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & KPI Stat Cards */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Purchases &amp; Suppliers (खरीद एवं सप्लायर खाता)
          </h1>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Simple parcha bills, bullion ledger liabilities, and automated inventory stock inwarding
          </p>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="ghost"
            size="sm"
            onClick={() => setIsAddSupplierModalOpen(true)}
            icon={<UserPlus size={14} />}
          >
            New Supplier
          </GlassButton>
          <GlassButton
            variant="primary"
            size="sm"
            onClick={() => {
              if (suppliers.length > 0) setPurSupplierId(suppliers[0].id);
              setIsNewPurchaseModalOpen(true);
            }}
            icon={<Plus size={14} />}
          >
            Record Purchase Bill
          </GlassButton>
        </div>
      </div>

      {/* Financial Overview KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text-tertiary)]">
            Total Supplier Liabilities (कुल देनदारी)
          </span>
          <div className="text-2xl font-bold font-mono text-[var(--accent-coral)]">
            {formatINR(totalOutstandingLiability)}
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] block">
            Across {suppliers.length} wholesale bullion suppliers
          </span>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text-tertiary)]">
            Pure Gold Bullion Balance (कच्चा टंच)
          </span>
          <div className="text-2xl font-bold font-mono text-[#DFC488]">
            {formatGrams(totalFineGoldDue)}
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] block">
            24ct fine bullion weight owed to refiners
          </span>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text-tertiary)]">
            Total Purchase Invoices Logged
          </span>
          <div className="text-2xl font-bold font-mono text-[var(--text-primary)]">
            {purchases.length} Bills
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] block">
            {formatINR(totalSpendPurchases)} total inward
          </span>
        </div>

        <div className="p-4 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text-tertiary)]">
            Active Supplier Network
          </span>
          <div className="text-2xl font-bold font-mono text-emerald-400">
            {suppliers.length} Houses
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)] block">
            Mumbai, Jaipur, Surat & Agra Bullion markets
          </span>
        </div>
      </div>

      {/* Main Sub-Tabs */}
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.05] pb-2">
        <div className="inline-flex p-1 rounded-lg bg-white/[0.03] border border-white/[0.06] text-xs">
          <button
            onClick={() => setActiveSubTab("suppliers")}
            className={`px-3 py-1.5 rounded-md font-medium transition-all ${
              activeSubTab === "suppliers"
                ? "bg-[#C5A059] text-[#08090C] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-white"
            }`}
          >
            Suppliers Directory ({suppliers.length})
          </button>
          <button
            onClick={() => setActiveSubTab("invoices")}
            className={`px-3 py-1.5 rounded-md font-medium transition-all ${
              activeSubTab === "invoices"
                ? "bg-[#C5A059] text-[#08090C] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-white"
            }`}
          >
            Purchase Invoices ({purchases.length})
          </button>
          <button
            onClick={() => setActiveSubTab("payments")}
            className={`px-3 py-1.5 rounded-md font-medium transition-all ${
              activeSubTab === "payments"
                ? "bg-[#C5A059] text-[#08090C] font-semibold shadow-sm"
                : "text-[var(--text-secondary)] hover:text-white"
            }`}
          >
            Payment Vouchers ({payments.length})
          </button>
        </div>

        {activeSubTab === "suppliers" && (
          <div className="w-64">
            <GlassInput
              placeholder="Search supplier, city, GSTIN..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              prefixSymbol={<Search size={14} className="text-[var(--text-tertiary)]" />}
            />
          </div>
        )}
      </div>

      {/* TAB 1: SUPPLIERS DIRECTORY */}
      {activeSubTab === "suppliers" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSuppliers.map((sup) => (
            <div
              key={sup.id}
              className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] hover:border-[#C5A059]/30 transition-all space-y-4 shadow-lg"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-semibold text-base text-[var(--text-primary)]">
                    {sup.name}
                  </h3>
                  <div className="text-xs text-[var(--text-tertiary)] flex items-center gap-1.5 mt-0.5">
                    <span>{sup.contactPerson}</span>
                    <span>·</span>
                    <span>{sup.city}</span>
                    {sup.gstin && (
                      <>
                        <span>·</span>
                        <span className="font-mono">{sup.gstin}</span>
                      </>
                    )}
                  </div>
                </div>

                <GlassBadge variant={sup.outstandingBalanceINR > 0 ? "coral" : "emerald"}>
                  {sup.metalSupplied.toUpperCase()} SUPPLIER
                </GlassBadge>
              </div>

              {/* Financial & Bullion Stats */}
              <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-black/30 border border-white/[0.04] text-xs">
                <div>
                  <span className="text-[10px] text-[var(--text-tertiary)] block">
                    Outstanding Payable (बकाया राशि)
                  </span>
                  <span
                    className={`font-mono text-base font-bold ${
                      sup.outstandingBalanceINR > 0 ? "text-[var(--accent-coral)]" : "text-emerald-400"
                    }`}
                  >
                    {formatINR(sup.outstandingBalanceINR)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-tertiary)] block">
                    Fine Bullion Owed (शुद्ध सोना)
                  </span>
                  <span className="font-mono text-base font-bold text-[#DFC488]">
                    {formatGrams(sup.fineGoldBalanceGrams)}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="text-[11px] text-[var(--text-tertiary)]">
                  Total Purchases: {formatINR(sup.totalPurchasedINR)}
                </span>

                <div className="flex items-center gap-2">
                  <GlassButton
                    variant="ghost"
                    size="sm"
                    onClick={() => handleOpenStatement(sup)}
                    icon={<FileText size={13} className="text-[#DFC488]" />}
                  >
                    Ledger
                  </GlassButton>

                  <GlassButton
                    variant="ghost"
                    size="sm"
                    onClick={() => handleShareStatement(sup)}
                    icon={<MessageCircle size={13} className="text-[#25D366]" />}
                    className="text-[#25D366] hover:bg-[#25D366]/10"
                  >
                    WhatsApp
                  </GlassButton>

                  <GlassButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSelectedSupplierForPay(sup);
                      setPayAmount(sup.outstandingBalanceINR.toString());
                      setIsPaySupplierModalOpen(true);
                    }}
                    icon={<CreditCard size={13} />}
                  >
                    Make Payment
                  </GlassButton>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: PURCHASE INVOICES REGISTRY */}
      {activeSubTab === "invoices" && (
        <div className="rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] overflow-hidden">
          {purchases.length === 0 ? (
            <div className="p-12 text-center text-xs text-[var(--text-tertiary)]">
              No purchase invoices recorded yet. Click &quot;Record Purchase Bill&quot; to inward new ornaments into the vault.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[10px] uppercase font-bold tracking-wider text-[var(--text-tertiary)] bg-black/20">
                    <th className="p-3">Bill # & Date</th>
                    <th className="p-3">Supplier</th>
                    <th className="p-3 text-right">Items & Weight</th>
                    <th className="p-3 text-right">Subtotal</th>
                    <th className="p-3 text-right">GST (3%)</th>
                    <th className="p-3 text-right">Grand Total</th>
                    <th className="p-3 text-right">Paid / Balance</th>
                    <th className="p-3 text-center">Status / Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {purchases.map((pur) => {
                    const grossTotal = pur.items.reduce((sum, i) => sum + i.grossWeight, 0);
                    const safeDocHref =
                      pur.documentUrl && isSafeClientDocumentUrl(pur.documentUrl)
                        ? pur.documentUrl
                        : null;
                    return (
                      <tr key={pur.id} className="hover:bg-white/[0.02]">
                        <td className="p-3 font-mono">
                          <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                            <span>{pur.invoiceNumber}</span>
                            {safeDocHref && (
                              <a
                                href={safeDocHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] text-[#DFC488] hover:underline inline-flex items-center gap-0.5"
                                title="View attached invoice/assay document"
                              >
                                <ExternalLink size={10} /> Doc
                              </a>
                            )}
                          </div>
                          <div className="text-[10px] text-[var(--text-tertiary)]">
                            {pur.invoiceDate}
                            {pur.totalGst > 0 && (
                              <span className="ml-1.5 text-[9px] uppercase px-1 py-0.5 rounded bg-white/[0.05]">
                                {pur.inputTaxEligible === false ? "Non-ITC" : "ITC"}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-medium text-[var(--text-primary)]">
                            {pur.supplierName}
                          </div>
                          <div className="text-[10px] text-[var(--text-tertiary)]">
                            {pur.items.map((i) => i.category).join(", ")}
                          </div>
                        </td>
                        <td className="p-3 text-right font-mono">
                          <div>{pur.items.length} ornaments</div>
                          <div className="text-[10px] text-[#DFC488]">{formatGrams(grossTotal)}</div>
                        </td>
                        <td className="p-3 text-right font-mono">{formatINR(pur.itemsSubtotal)}</td>
                        <td className="p-3 text-right font-mono">+{formatINR(pur.totalGst)}</td>
                        <td className="p-3 text-right font-mono font-bold text-[var(--text-primary)]">
                          {formatINR(pur.grandTotal)}
                        </td>
                        <td className="p-3 text-right font-mono">
                          <div className="text-emerald-400">Paid: {formatINR(pur.amountPaid)}</div>
                          {pur.balanceDue > 0 && (
                            <div className="text-[var(--accent-coral)]">
                              Due: {formatINR(pur.balanceDue)}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <GlassBadge
                              variant={
                                pur.status === "paid"
                                  ? "emerald"
                                  : pur.status === "partial"
                                  ? "gold"
                                  : "coral"
                              }
                            >
                              {pur.status.toUpperCase()}
                            </GlassBadge>
                            {onPurchaseReturn && pur.status !== "returned" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReturnTargetPurchase(pur);
                                  setReturnAmountStr(String(pur.grandTotal));
                                  setReturnGstStr(
                                    pur.inputTaxEligible === false ? "0" : String(pur.totalGst || 0)
                                  );
                                  setReturnRefundMode(
                                    pur.balanceDue > 0 ? "PAYABLE_CREDIT" : "Bank Transfer"
                                  );
                                  setReturnError(null);
                                }}
                                className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-red-500/20 text-[10px] text-[var(--text-secondary)] hover:text-red-300 inline-flex items-center gap-1"
                                title="Return items or amount to supplier"
                              >
                                <RotateCcw size={10} /> Return
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PAYMENT VOUCHERS */}
      {activeSubTab === "payments" && (
        <div className="rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] overflow-hidden">
          {payments.length === 0 ? (
            <div className="p-12 text-center text-xs text-[var(--text-tertiary)]">
              No supplier payments recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[10px] uppercase font-bold tracking-wider text-[var(--text-tertiary)] bg-black/20">
                    <th className="p-3">Payment Date</th>
                    <th className="p-3">Supplier Name</th>
                    <th className="p-3">Payment Mode</th>
                    <th className="p-3">Voucher / UTR</th>
                    <th className="p-3 text-right">Amount Paid</th>
                    <th className="p-3 text-center">Status / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {payments.map((p) => {
                    const isReversed = p.status === "REVERSED";
                    return (
                      <tr key={p.id} className="hover:bg-white/[0.02]">
                        <td className="p-3 font-mono">{p.date}</td>
                        <td className="p-3 font-semibold text-[var(--text-primary)]">{p.supplierName}</td>
                        <td className="p-3">{p.method}</td>
                        <td className="p-3 font-mono text-[11px] text-[var(--text-tertiary)]">
                          {p.voucherNumber || p.referenceNo || "—"}
                        </td>
                        <td
                          className={`p-3 text-right font-mono font-bold text-sm ${
                            isReversed ? "line-through text-zinc-500" : "text-emerald-400"
                          }`}
                        >
                          {formatINR(p.amount)}
                        </td>
                        <td className="p-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <GlassBadge variant={isReversed ? "coral" : "emerald"}>
                              {isReversed ? "REVERSED" : "POSTED"}
                            </GlassBadge>
                            {onReversePayment && !isReversed && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReverseTargetPayment(p);
                                  setReverseReason("");
                                  setReverseError(null);
                                }}
                                className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-red-500/20 text-[10px] text-[var(--text-secondary)] hover:text-red-300 inline-flex items-center gap-1"
                              >
                                <RotateCcw size={10} /> Reverse
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: RECORD PURCHASE INVOICE */}
      <GlassDialog
        isOpen={isNewPurchaseModalOpen}
        onClose={() => {
          setIsNewPurchaseModalOpen(false);
          setPurchaseError(null);
        }}
        title="Record Wholesale Purchase Invoice (माल खरीद वाउचर)"
        description="Dual entry: Inward physical ornaments into inventory while booking supplier liabilities"
        maxWidth="xl"
      >
        <form onSubmit={handleSubmitPurchaseInvoice} className="space-y-4">
          {purchaseError && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 text-xs">
              {purchaseError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-3 border-b border-white/[0.06]">
            <GlassSelect
              label="Supplier Profile"
              value={purSupplierId}
              onChange={(val) => setPurSupplierId(val)}
              options={suppliers.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.city})`,
              }))}
            />

            <GlassInput
              label="Supplier Bill # / Memo"
              value={purInvoiceNumber}
              onChange={(e) => setPurInvoiceNumber(e.target.value)}
              required
            />

            <GlassInput
              label="Invoice Date"
              type="date"
              value={purDate}
              onChange={(e) => setPurDate(e.target.value)}
              required
            />
          </div>

          <GlassInput
            label="Invoice / Assay Document URL (Optional — https:// or /api/media/...)"
            placeholder="https://cdn.example.com/invoices/pur-8891.pdf or /api/media/invoices/pur-8891.pdf"
            value={purDocumentUrl}
            onChange={(e) => setPurDocumentUrl(e.target.value)}
          />

          {/* Entry Mode Toggle: Simple Parcha vs Detailed Item Breakdown */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-xs">
            <span className="font-semibold text-[var(--text-primary)]">
              {isSimpleParchaMode
                ? "Simple Parcha Mode (तेज बिल एंट्री — बिना झंझट)"
                : "Detailed Item-by-Item Invoice"}
            </span>
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-primary)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setIsSimpleParchaMode(true)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                  isSimpleParchaMode
                    ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Simple Parcha
              </button>
              <button
                type="button"
                onClick={() => setIsSimpleParchaMode(false)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                  !isSimpleParchaMode
                    ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Detailed Items ({purchaseItems.length})
              </button>
            </div>
          </div>

          {isSimpleParchaMode ? (
            <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Item / Lot Summary *"
                placeholder="e.g. 22K Gold Bangles & Chains Lot"
                value={parchaDesc}
                onChange={(e) => setParchaDesc(e.target.value)}
                required
              />
              <GlassSelect
                label="Purity / Tunch"
                value={parchaPurity}
                onChange={(val) => setParchaPurity(val as any)}
                options={[
                  { value: "22K", label: "22K Gold (916)", dotColor: "#D99B26" },
                  { value: "18K", label: "18K Gold (750)", dotColor: "#E07A38" },
                  { value: "24K", label: "24K Bullion (999)", dotColor: "#B67B14" },
                  { value: "925", label: "925 Silver", dotColor: "#94A3B8" },
                ]}
              />
              <GlassInput
                label="Total Weight (g) *"
                type="number"
                step="0.001"
                suffixSymbol="g"
                value={parchaWeight}
                onChange={(e) => setParchaWeight(e.target.value)}
                required
              />
              <GlassInput
                label={`Total Bill Amount ₹ (Est: ₹${parchaEstTotal.toLocaleString("en-IN")})`}
                type="number"
                prefixSymbol="₹"
                placeholder={String(parchaEstTotal)}
                value={parchaTotalAmount}
                onChange={(e) => setParchaTotalAmount(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-brand)]">
                  Inward Ornaments ({purchaseItems.length})
                </span>
                <button
                  type="button"
                  onClick={handleAddNewPurchaseItem}
                  className="text-xs text-[var(--accent-brand)] hover:underline flex items-center gap-1"
                >
                  <Plus size={13} /> Add Another Ornament
                </button>
              </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {purchaseItems.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-black/30 border border-white/[0.06] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs"
                >
                  <div className="sm:col-span-3">
                    <label className="text-[10px] text-[var(--text-tertiary)] block">Description</label>
                    <input
                      type="text"
                      value={item.description}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPurchaseItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, description: val } : it))
                        );
                      }}
                      className="w-full px-2 py-1.5 rounded bg-black/40 border border-white/[0.08] text-xs text-[var(--text-primary)]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <GlassSelect
                      label="Purity"
                      size="sm"
                      value={item.purity}
                      onChange={(val) => {
                        setPurchaseItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, purity: val as any, purityDisplay: `${val} Touch` } : it))
                        );
                      }}
                      options={[
                        { value: "22K", label: "22K (916)" },
                        { value: "18K", label: "18K (750)" },
                        { value: "14K", label: "14K (585)" },
                        { value: "24K", label: "24K Bullion" },
                        { value: "925", label: "925 Silver" },
                      ]}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-[var(--text-tertiary)] block">Gross / Stone (g)</label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        step="0.001"
                        value={item.grossWeight || ""}
                        onChange={(e) => handleItemWeightChange(idx, e.target.value, item.stoneWeight.toString())}
                        className="w-1/2 px-1.5 py-1.5 rounded bg-black/40 border border-white/[0.08] text-xs text-[var(--text-primary)] font-mono"
                        title="Gross Weight (g)"
                      />
                      <input
                        type="number"
                        step="0.001"
                        value={item.stoneWeight || 0}
                        onChange={(e) => handleItemWeightChange(idx, item.grossWeight.toString(), e.target.value)}
                        className="w-1/2 px-1.5 py-1.5 rounded bg-black/40 border border-white/[0.08] text-xs text-[var(--text-primary)] font-mono"
                        title="Stone Deduction (g)"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <GlassSelect
                      label="Stock Mode"
                      size="sm"
                      value={item.stockMode || "single"}
                      onChange={(val) => {
                        setPurchaseItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, stockMode: val as "single" | "bulk_weight" } : it))
                        );
                      }}
                      options={[
                        { value: "single", label: "Serialized" },
                        { value: "bulk_weight", label: "Bulk Weight" },
                      ]}
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <GlassSelect
                      label="Tray"
                      size="sm"
                      value={item.trayLocation}
                      onChange={(val) => {
                        setPurchaseItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, trayLocation: val } : it))
                        );
                      }}
                      options={[
                        { value: "Vault Safe #A", label: "Vault Safe #A" },
                        { value: "Vault Safe #B", label: "Vault Safe #B" },
                        { value: "Tray #1 · Diamond Rings", label: "Tray #1 · Diamond Rings" },
                        { value: "Tray #2 · Chains Display", label: "Tray #2 · Chains Display" },
                        { value: "Tray #3 · Bangles Display", label: "Tray #3 · Bangles Display" },
                      ]}
                    />
                  </div>

                  <div className="sm:col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => handleRemovePurchaseItem(idx)}
                      disabled={purchaseItems.length === 1}
                      className="p-1.5 text-zinc-500 hover:text-red-400 disabled:opacity-30"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Totals & Settlement */}
          <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06] space-y-2 text-xs">
            <div className="flex justify-between items-center text-[var(--text-secondary)]">
              <span>Items Total:</span>
              <span className="font-mono text-[var(--text-primary)]">{formatINR(purchaseSubtotal)}</span>
            </div>

            <div className="flex items-center justify-between py-1 border-t border-white/[0.04]">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="purApplyGst"
                  checked={purApplyGst}
                  onChange={(e) => setPurApplyGst(e.target.checked)}
                  className="rounded border-white/20 bg-black/40 text-[#C5A059]"
                />
                <label htmlFor="purApplyGst" className="cursor-pointer text-[var(--text-secondary)]">
                  Add 3% Purchase GST
                </label>
              </div>
              <span className="font-mono">{purApplyGst ? `+${formatINR(purchaseGst)}` : "₹0"}</span>
            </div>

            {purApplyGst && (
              <div className="flex items-center justify-between py-1 border-t border-white/[0.04]">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="purInputTaxEligible"
                    checked={purInputTaxEligible}
                    onChange={(e) => setPurInputTaxEligible(e.target.checked)}
                    className="rounded border-white/20 bg-black/40 text-[#C5A059]"
                  />
                  <label htmlFor="purInputTaxEligible" className="cursor-pointer text-[var(--text-secondary)]">
                    Input Tax Credit (ITC) Eligible — uncheck to capitalize GST into Inventory (1040)
                  </label>
                </div>
                <span className="text-[10px] font-mono text-[#DFC488]">
                  {purInputTaxEligible ? "GL: ITC Receivable" : "GL: Capitalized in 1040"}
                </span>
              </div>
            )}

            <div className="flex justify-between items-center text-sm font-bold border-t border-white/[0.06] pt-1">
              <span>Grand Purchase Total:</span>
              <span className="font-mono text-[#DFC488] text-base">{formatINR(purchaseGrandTotal)}</span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Settlement Breakdown
              </span>
              <label className="flex items-center gap-1.5 text-[11px] cursor-pointer text-[#DFC488]">
                <input
                  type="checkbox"
                  checked={purUseSplitSettlement}
                  onChange={(e) => setPurUseSplitSettlement(e.target.checked)}
                  className="rounded border-white/20 bg-black/40"
                />
                <span>Split Cash / Bank / UPI + Credit</span>
              </label>
            </div>

            {purUseSplitSettlement ? (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <GlassInput
                  label="Cash (1010)"
                  type="number"
                  prefixSymbol="₹"
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value)}
                />
                <GlassInput
                  label="Bank / NEFT (1020)"
                  type="number"
                  prefixSymbol="₹"
                  value={splitBank}
                  onChange={(e) => setSplitBank(e.target.value)}
                />
                <GlassInput
                  label="UPI (1030)"
                  type="number"
                  prefixSymbol="₹"
                  value={splitUpi}
                  onChange={(e) => setSplitUpi(e.target.value)}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <GlassInput
                  label="Amount Paid at Inward (₹)"
                  type="number"
                  prefixSymbol="₹"
                  value={purAmountPaid}
                  onChange={(e) => setPurAmountPaid(e.target.value)}
                />
                <GlassSelect
                  label="Payment Mode"
                  value={purPaymentMode}
                  onChange={(val) => setPurPaymentMode(val as any)}
                  options={[
                    { value: "Credit", label: "Credit / Udhar (Pay Later)", dotColor: "#C93B3B" },
                    { value: "Bank Transfer", label: "Bank Transfer / NEFT / RTGS", dotColor: "#9B6CF6" },
                    { value: "Cash", label: "Cash at Counter", dotColor: "#1B7F46" },
                    { value: "UPI", label: "UPI / QR", dotColor: "#4F8FF7" },
                    { value: "Cheque", label: "Cheque", dotColor: "#4F8FF7" },
                  ]}
                />
              </div>
            )}

            {purchaseBalanceDue > 0 && (
              <div className="text-[11px] text-[var(--accent-coral)] text-right font-medium">
                ⚠️ Balance ₹{formatINR(purchaseBalanceDue)} will be added to supplier liability ledger.
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setIsNewPurchaseModalOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton variant="primary" size="sm" type="submit">
              Inward Stock & Post Purchase
            </GlassButton>
          </div>
        </form>
      </GlassDialog>

      {/* MODAL 2: REGISTER NEW SUPPLIER */}
      <GlassDialog
        isOpen={isAddSupplierModalOpen}
        onClose={() => setIsAddSupplierModalOpen(false)}
        title="Register Bullion / Jewellery Supplier"
        description="Add a new wholesale partner or manufacturer to your trade network"
        maxWidth="md"
      >
        <form onSubmit={handleCreateSupplier} className="space-y-3">
          <GlassInput
            label="Supplier / Business Name"
            placeholder="e.g. Zaveri Bullion Mumbai"
            value={supName}
            onChange={(e) => setSupName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <GlassInput
              label="Contact Person"
              placeholder="e.g. Dhirubhai Shah"
              value={supContact}
              onChange={(e) => setSupContact(e.target.value)}
              required
            />
            <GlassInput
              label="Phone Number"
              placeholder="+91 ..."
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <GlassInput
              label="City / Market"
              placeholder="e.g. Mumbai, Jaipur"
              value={supCity}
              onChange={(e) => setSupCity(e.target.value)}
              required
            />
            <GlassInput
              label="GSTIN (Optional)"
              placeholder="27AAAC..."
              value={supGstin}
              onChange={(e) => setSupGstin(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <GlassSelect
              label="Metal Supplied"
              value={supMetal}
              onChange={(val) => setSupMetal(val as any)}
              options={[
                { value: "gold", label: "Gold & Bullion", dotColor: "#D99B26" },
                { value: "silver", label: "Silver & Utensils", dotColor: "#94A3B8" },
                { value: "both", label: "Both Gold & Silver", dotColor: "#1B7F46" },
              ]}
            />
            <GlassInput
              label="Opening Due Balance (₹)"
              type="number"
              prefixSymbol="₹"
              value={supOpeningBalance}
              onChange={(e) => setSupOpeningBalance(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setIsAddSupplierModalOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton variant="primary" size="sm" type="submit">
              Register Supplier
            </GlassButton>
          </div>
        </form>
      </GlassDialog>

      {/* MODAL 3: PAY SUPPLIER */}
      <GlassDialog
        isOpen={isPaySupplierModalOpen}
        onClose={() => setIsPaySupplierModalOpen(false)}
        title={`Make Payment to ${selectedSupplierForPay?.name || "Supplier"}`}
        description={`Current Outstanding Balance: ${formatINR(selectedSupplierForPay?.outstandingBalanceINR || 0)}`}
        maxWidth="md"
      >
        <form onSubmit={handleExecutePayment} className="space-y-3 text-xs">
          {payError && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400">
              {payError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <GlassSelect
              label="Settlement Mode"
              value={paySettlementMode}
              onChange={(val) => setPaySettlementMode(val as "CASH_BANK" | "BHAV_CUT")}
              options={[
                { value: "CASH_BANK", label: "Cash / Bank / UPI Settlement" },
                { value: "BHAV_CUT", label: "Fine Bullion Bhav-Cut (धातु कटौती)" },
              ]}
            />
            <GlassInput
              label="Payment Date *"
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              required
            />
          </div>

          {paySettlementMode === "BHAV_CUT" ? (
            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Fine Metal Weight (g) *"
                type="number"
                step="0.001"
                placeholder="10.000"
                value={payFineGrams}
                onChange={(e) => {
                  setPayFineGrams(e.target.value);
                  const fg = parseFloat(e.target.value) || 0;
                  const rt = parseFloat(payBhavRate) || 0;
                  setPayAmount(String(Math.round(fg * rt)));
                }}
                required
              />
              <GlassInput
                label="Bhav Rate / Gram (₹) *"
                type="number"
                prefixSymbol="₹"
                value={payBhavRate}
                onChange={(e) => {
                  setPayBhavRate(e.target.value);
                  const fg = parseFloat(payFineGrams) || 0;
                  const rt = parseFloat(e.target.value) || 0;
                  setPayAmount(String(Math.round(fg * rt)));
                }}
                required
              />
            </div>
          ) : null}

          <GlassInput
            label="Settlement Value (₹)"
            type="number"
            prefixSymbol="₹"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            required
          />

          <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={payAllowAdvance}
              onChange={(e) => setPayAllowAdvance(e.target.checked)}
              className="rounded border-[var(--border-strong)]"
            />
            <span>Allow advance payment exceeding current payable due</span>
          </label>

          {paySettlementMode === "CASH_BANK" && (
            <div className="grid grid-cols-2 gap-3">
              <GlassSelect
                label="Payment Channel"
                value={payMethod}
                onChange={(val) => setPayMethod(val as any)}
                options={[
                  { value: "Bank Transfer", label: "Bank Transfer / NEFT / RTGS", dotColor: "#9B6CF6" },
                  { value: "Cash", label: "Cash Voucher", dotColor: "#1B7F46" },
                  { value: "UPI", label: "UPI / QR", dotColor: "#4F8FF7" },
                  { value: "Cheque", label: "Bank Cheque", dotColor: "#D99B26" },
                ]}
              />
              <GlassInput
                label="UTR / Cheque No"
                placeholder="e.g. UTR-98218902"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
              />
            </div>
          )}
          <GlassInput
            label="Internal Notes"
            placeholder="e.g. Cleared 18K hollow chain invoice"
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setIsPaySupplierModalOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton variant="primary" size="sm" type="submit">
              Record Payment
            </GlassButton>
          </div>
        </form>
      </GlassDialog>

      {/* MODAL 4: SUPPLIER STATEMENT & OUTSTANDING LEDGER */}
      <GlassDialog
        isOpen={Boolean(selectedSupplierStatement)}
        onClose={() => {
          setSelectedSupplierStatement(null);
          setStatementData(null);
        }}
        title={`Supplier Statement · ${selectedSupplierStatement?.name || ""}`}
        description="Chronological purchases, settlements, reversals, and running payable balance"
        maxWidth="xl"
      >
        {statementLoading ? (
          <div className="p-8 text-center text-xs text-[var(--text-tertiary)]">
            Loading supplier ledger statement...
          </div>
        ) : statementData ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-black/30 border border-white/[0.06]">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Outstanding Payable</div>
                <div className="font-mono font-bold text-base text-[var(--accent-coral)]">
                  {formatINR(statementData.currentOutstandingINR)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-black/30 border border-white/[0.06]">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Fine Gold Owed</div>
                <div className="font-mono font-bold text-base text-[#DFC488]">
                  {formatGrams(statementData.fineGoldBalanceGrams)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-black/30 border border-white/[0.06]">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Total Invoiced</div>
                <div className="font-mono font-bold text-base text-[var(--text-primary)]">
                  {formatINR(statementData.totalInvoicedINR)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-black/30 border border-white/[0.06]">
                <div className="text-[10px] text-[var(--text-tertiary)] uppercase">Net Payments</div>
                <div className="font-mono font-bold text-base text-emerald-400">
                  {formatINR(statementData.totalPaymentsPostedINR - statementData.totalPaymentsReversedINR)}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.06] overflow-x-auto max-h-72">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[10px] uppercase text-[var(--text-tertiary)] bg-black/30">
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Type</th>
                    <th className="p-2.5">Reference</th>
                    <th className="p-2.5">Description</th>
                    <th className="p-2.5 text-right">Debit (-Due)</th>
                    <th className="p-2.5 text-right">Credit (+Due)</th>
                    <th className="p-2.5 text-right">Running Bal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {statementData.entries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-[var(--text-tertiary)]">
                        No ledger transactions recorded yet for this supplier.
                      </td>
                    </tr>
                  ) : (
                    statementData.entries.map((entry) => (
                      <tr key={entry.id} className="hover:bg-white/[0.02]">
                        <td className="p-2.5 font-mono">{entry.date}</td>
                        <td className="p-2.5">
                          <GlassBadge
                            variant={
                              entry.type === "PAYMENT"
                                ? "emerald"
                                : entry.type === "PAYMENT_REVERSAL"
                                ? "coral"
                                : "gold"
                            }
                          >
                            {entry.type.replace("_", " ")}
                          </GlassBadge>
                        </td>
                        <td className="p-2.5 font-mono">{entry.reference}</td>
                        <td className="p-2.5">{entry.description}</td>
                        <td className="p-2.5 text-right font-mono text-emerald-400">
                          {entry.debitINR > 0 ? formatINR(entry.debitINR) : "—"}
                        </td>
                        <td className="p-2.5 text-right font-mono text-[var(--accent-coral)]">
                          {entry.creditINR > 0 ? formatINR(entry.creditINR) : "—"}
                        </td>
                        <td className="p-2.5 text-right font-mono font-semibold text-[var(--text-primary)]">
                          {formatINR(entry.runningBalanceINR)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              {selectedSupplierStatement && (
                <GlassButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleShareStatement(selectedSupplierStatement)}
                  icon={<MessageCircle size={13} className="text-[#25D366]" />}
                >
                  Share on WhatsApp
                </GlassButton>
              )}
              <GlassButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedSupplierStatement(null);
                  setStatementData(null);
                }}
              >
                Close
              </GlassButton>
            </div>
          </div>
        ) : null}
      </GlassDialog>

      {/* MODAL 5: PURCHASE RETURN */}
      <GlassDialog
        isOpen={Boolean(returnTargetPurchase)}
        onClose={() => setReturnTargetPurchase(null)}
        title={`Purchase Return · ${returnTargetPurchase?.invoiceNumber || ""}`}
        description={`Adjust supplier payable / cash refund and inventory valuation (${returnTargetPurchase?.supplierName || ""})`}
        maxWidth="md"
      >
        <form onSubmit={handleSubmitPurchaseReturn} className="space-y-3 text-xs">
          {returnError && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400">
              {returnError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <GlassInput
              label="Return Amount (₹)"
              type="number"
              prefixSymbol="₹"
              value={returnAmountStr}
              onChange={(e) => setReturnAmountStr(e.target.value)}
              required
            />
            <GlassInput
              label={
                returnTargetPurchase?.inputTaxEligible === false
                  ? "GST Reversed (Non-ITC = ₹0)"
                  : "GST Reversed (₹)"
              }
              type="number"
              prefixSymbol="₹"
              value={returnTargetPurchase?.inputTaxEligible === false ? "0" : returnGstStr}
              onChange={(e) => setReturnGstStr(e.target.value)}
              disabled={returnTargetPurchase?.inputTaxEligible === false}
            />
          </div>

          <GlassSelect
            label="Refund Mode"
            value={returnRefundMode}
            onChange={(val) => setReturnRefundMode(val as any)}
            options={[
              { value: "PAYABLE_CREDIT", label: "Adjust Supplier Payable (GL 2010)" },
              { value: "Bank Transfer", label: "Bank Refund (GL 1020)" },
              { value: "Cash", label: "Cash Refund (GL 1010)" },
              { value: "UPI", label: "UPI Refund (GL 1030)" },
            ]}
          />

          <GlassInput
            label="Return Reason *"
            value={returnReason}
            onChange={(e) => setReturnReason(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2 pt-2">
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setReturnTargetPurchase(null)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" variant="primary" size="sm">
              Confirm Purchase Return
            </GlassButton>
          </div>
        </form>
      </GlassDialog>

      {/* MODAL 6: REVERSE SUPPLIER PAYMENT */}
      <GlassDialog
        isOpen={Boolean(reverseTargetPayment)}
        onClose={() => setReverseTargetPayment(null)}
        title={`Reverse Payment · ${reverseTargetPayment?.voucherNumber || reverseTargetPayment?.supplierName || ""}`}
        description="Creates an exact mirror contra journal entry and restores supplier payable balance"
        maxWidth="md"
      >
        <form onSubmit={handleSubmitReversePayment} className="space-y-3 text-xs">
          {reverseError && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400">
              {reverseError}
            </div>
          )}

          <div className="p-3 rounded-lg bg-black/30 border border-white/[0.06] flex justify-between">
            <span className="text-[var(--text-secondary)]">Payment Amount to Reverse:</span>
            <span className="font-mono font-bold text-[var(--accent-coral)]">
              {formatINR(reverseTargetPayment?.amount || 0)}
            </span>
          </div>

          <GlassInput
            label="Reversal Reason *"
            placeholder="e.g. Cheque bounced / Wrong UTR entry"
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2 pt-2">
            <GlassButton type="button" variant="ghost" size="sm" onClick={() => setReverseTargetPayment(null)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" variant="primary" size="sm">
              Confirm Reversal
            </GlassButton>
          </div>
        </form>
      </GlassDialog>
    </div>
  );
};
