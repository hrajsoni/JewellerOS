"use client";

import React, { useState } from "react";
import {
  InvoiceLineItem,
  OldGoldExchangeItem,
  CustomerProfile,
  FinalizedInvoice,
  PaymentMethod,
  PaymentRecord,
  SalesReturnRecord,
} from "../../modules/invoicing/types";
import { StockItem } from "../../modules/inventory/types";
import { CustomBookingOrder } from "../../modules/repairs/types";
import { calculateGoldPricing, calculateSilverPricing } from "../../modules/pricing/engine";
import { GoldPurityKey, SilverPurityKey } from "../../modules/pricing/types";
import { formatINR, formatGrams } from "../../lib/formatters";
import {
  generateIdempotencyKey,
  type InvoiceSubmissionState,
  type InvoiceSubmissionOutcome,
} from "../../lib/invoicing/posSubmissionLifecycle";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { SalesReturnModal } from "./SalesReturnModal";
import {
  Receipt,
  Plus,
  Trash2,
  Printer,
  Coins,
  ArrowRight,
  ShieldCheck,
  RotateCcw,
  CheckCircle2,
  CreditCard,
  Banknote,
  Smartphone,
  Building,
  Barcode,
  AlertTriangle,
} from "lucide-react";

export interface BillingWorkspaceProps {
  draftItems: InvoiceLineItem[];
  onRemoveItem: (id: string) => void;
  onNavigateToCalculator: () => void;
  onFinalizeInvoice: (invoice: FinalizedInvoice) => Promise<InvoiceSubmissionOutcome | void> | void;
  gold24kRate: number;
  silverRate?: number;
  stockItems?: StockItem[];
  activeBookings?: CustomBookingOrder[];
  onAddScannedItem?: (item: InvoiceLineItem) => void;
  onReturnProcessed?: (record: SalesReturnRecord) => void;
  shopDetails: {
    name: string;
    address: string;
    phone: string;
    gstin: string;
    state?: string;
  };
  selectedCustomer?: CustomerProfile | null;
  initialApplyGst?: boolean;
  initialOldGoldItems?: OldGoldExchangeItem[];
  initialSplitPayments?: { cash?: number; upi?: number; card?: number };
}

export const BillingWorkspace: React.FC<BillingWorkspaceProps> = ({
  draftItems,
  onRemoveItem,
  onNavigateToCalculator,
  onFinalizeInvoice,
  gold24kRate,
  silverRate = 95000,
  stockItems = [],
  activeBookings = [],
  onAddScannedItem,
  onReturnProcessed,
  shopDetails,
  selectedCustomer,
  initialApplyGst = true,
  initialOldGoldItems,
  initialSplitPayments,
}) => {
  // Customer details (Default Walk-in Cash so phone is optional for fast counter bills)
  const [customerName, setCustomerName] = useState("Walk-in Cash Customer");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerCity, setCustomerCity] = useState("Local");
  const [customerGstin, setCustomerGstin] = useState("URP (Retail Consumer)");
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);

  // Quick Unbarcoded Item Entry inside Billing (e.g. Ring / Chain / Nosepin / Payal)
  const [quickItemName, setQuickItemName] = useState("22K Gold Ring");
  const [quickItemMetal, setQuickItemMetal] = useState<"gold" | "silver">("gold");
  const [quickItemPurity, setQuickItemPurity] = useState<GoldPurityKey | SilverPurityKey>("22K");
  const [quickItemWeight, setQuickItemWeight] = useState("");
  const [quickItemMaking, setQuickItemMaking] = useState("15");
  const [bargainTargetBill, setBargainTargetBill] = useState("");

  // Fast Barcode / SKU Scanner State
  const [scanCode, setScanCode] = useState("");
  const [scanStatus, setScanStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const scanInputRef = React.useRef<HTMLInputElement>(null);
  const handleFinalizeRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        scanInputRef.current?.focus();
      } else if ((e.ctrlKey && e.key === "Enter") || e.key === "F9") {
        e.preventDefault();
        handleFinalizeRef.current?.();
      } else if (e.key === "Escape") {
        setScanStatus(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleBarcodeScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = scanCode.trim().toLowerCase();
    if (!query || !onAddScannedItem) return;

    const matched = stockItems.find(
      (s) =>
        (s.barcode.toLowerCase() === query || s.sku.toLowerCase() === query) &&
        s.status !== "sold"
    );

    if (!matched) {
      setScanStatus({
        ok: false,
        msg: `No available unsold stock found matching "${scanCode.trim()}"`,
      });
      return;
    }

    if (draftItems.some((d) => d.stockItemId === matched.id)) {
      setScanStatus({
        ok: false,
        msg: `"${matched.name}" (${matched.barcode}) is already in this bill.`,
      });
      return;
    }

    const totalDed = (matched.stoneWeight || 0) + (matched.otherDeductions || 0);
    const calc =
      matched.metal === "silver"
        ? calculateSilverPricing({
            metal: "silver",
            productName: matched.name,
            grossWeight: matched.grossWeight,
            stoneDeduction: totalDed,
            purityKey: (["999", "925", "900", "800"].includes(String(matched.purity))
              ? matched.purity
              : "999") as SilverPurityKey,
            silverRate,
            rateUnit: "per_kg",
            makingType: matched.defaultMakingType,
            makingValue: matched.defaultMakingValue,
          })
        : calculateGoldPricing({
            metal: "gold",
            productName: matched.name,
            grossWeight: matched.grossWeight,
            stoneDeduction: totalDed,
            purityKey: (["24K", "23K", "22K", "18K", "14K"].includes(String(matched.purity))
              ? matched.purity
              : "22K") as GoldPurityKey,
            rate24kPer10g: gold24kRate,
            makingType: matched.defaultMakingType,
            makingValue: matched.defaultMakingValue,
          });

    const lineItem: InvoiceLineItem = {
      id: `item-scan-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      stockItemId: matched.id,
      barcode: matched.barcode,
      sku: matched.sku,
      name: matched.name,
      metal: matched.metal,
      purity: matched.purity,
      purityDisplay: `${matched.purity} (${matched.category})`,
      grossWeight: matched.grossWeight,
      stoneWeight: totalDed,
      netWeight: calc.billableWeight.toNumber(),
      metalRate: matched.metal === "gold" ? gold24kRate : silverRate,
      effectiveRatePerGram: calc.effectiveRatePerGram.toNumber(),
      metalValue: calc.metalValue.toNumber(),
      makingType: matched.defaultMakingType,
      makingRate: matched.defaultMakingValue,
      makingCharges: calc.makingCharges.toNumber(),
      stoneValue: 0,
      discount: 0,
      totalBeforeTax: calc.subtotalBeforeTax.toNumber(),
      fineWeight: calc.fineWeight.toNumber(),
      fineGoldValue24k: calc.fineGoldValue24k.toNumber(),
      wastagePercentage: calc.wastagePercentage.toNumber(),
    };

    onAddScannedItem(lineItem);
    setScanCode("");
    setScanStatus({
      ok: true,
      msg: `Added ${matched.name} (${matched.sku}) · ${formatINR(lineItem.totalBeforeTax)}`,
    });
  };

  // Sync selected customer from directory
  React.useEffect(() => {
    if (selectedCustomer) {
      if (selectedCustomer.name) setCustomerName(selectedCustomer.name);
      if (selectedCustomer.phone) setCustomerPhone(selectedCustomer.phone);
      if (selectedCustomer.city) setCustomerCity(selectedCustomer.city);
      if (selectedCustomer.gstin) setCustomerGstin(selectedCustomer.gstin);
    }
  }, [selectedCustomer]);

  // Old gold exchange state
  const [showOldGold, setShowOldGold] = useState(Boolean(initialOldGoldItems?.length));
  const [oldGoldItems, setOldGoldItems] = useState<OldGoldExchangeItem[]>(initialOldGoldItems || []);
  const [ogDescription, setOgDescription] = useState("Old Gold Broken Ring");
  const [ogWeight, setOgWeight] = useState("5.0");
  const [ogDeduction, setOgDeduction] = useState("0.2");
  const [ogPurity, setOgPurity] = useState("85"); // 85% touch/tunch
  const [ogMeltDeduction, setOgMeltDeduction] = useState("2"); // 2% melting loss

  // Concession & Tax (Default TRUE for statutory compliance under CGST Section 15)
  const [discountTotal, setDiscountTotal] = useState("0");
  const [selectedBookingId, setSelectedBookingId] = useState("");
  const [applyGst, setApplyGst] = useState(initialApplyGst);
  const [customerState, setCustomerState] = useState(shopDetails.state || "Rajasthan");
  const [customerPan, setCustomerPan] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = React.useRef(false);
  const [draftIdempotencyKey, setDraftIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const [submissionState, setSubmissionState] = useState<InvoiceSubmissionState>("DRAFT");
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  // Payment Recording
  const [primaryPaymentMode, setPrimaryPaymentMode] = useState<PaymentMethod>("UPI");
  const [paymentRef, setPaymentRef] = useState("UPI/GPay 489218");

  // Split Payment Matrix (Cash + UPI + Card + Customer Ledger)
  const hasInitialSplit = Boolean(
    initialSplitPayments &&
      ((initialSplitPayments.cash || 0) > 0 ||
        (initialSplitPayments.upi || 0) > 0 ||
        (initialSplitPayments.card || 0) > 0)
  );
  const [isSplitPayment, setIsSplitPayment] = useState<boolean>(hasInitialSplit);
  const [cashPart, setCashPart] = useState<string>(
    initialSplitPayments?.cash ? String(initialSplitPayments.cash) : ""
  );
  const [upiPart, setUpiPart] = useState<string>(
    initialSplitPayments?.upi ? String(initialSplitPayments.upi) : ""
  );
  const [upiRef, setUpiRef] = useState<string>("");
  const [cardPart, setCardPart] = useState<string>(
    initialSplitPayments?.card ? String(initialSplitPayments.card) : ""
  );
  const [cardRef, setCardRef] = useState<string>("");
  const [creditPart, setCreditPart] = useState<string>("");

  // Sum of jewellery items
  const itemsSubtotal = draftItems.reduce((acc, item) => acc + item.totalBeforeTax, 0);

  // Sum of old gold exchange credits
  const oldGoldTotalCredit = oldGoldItems.reduce(
    (acc, og) => acc + og.totalExchangeCredit,
    0
  );

  const discountAmount = parseFloat(discountTotal) || 0;
  // Statutory CGST Section 15: Taxable value is the gross outward jewellery supply (Items - Discount)
  const taxableAmount = Math.max(0, itemsSubtotal - discountAmount);

  // 3% GST on gross jewellery sale
  const gstRate = 3;
  const gstAmount = applyGst ? Math.round(taxableAmount * 0.03) : 0;
  const invoiceGrossTotal = taxableAmount + gstAmount;

  // Inter-state IGST vs Intra-state CGST + SGST (only treat GSTINs starting with valid 2-digit state codes as GSTINs; ignore "URP")
  const normalizedCustGstin = customerGstin.trim().toUpperCase();
  const normalizedShopGstin = (shopDetails?.gstin || "").trim().toUpperCase();
  const hasValidCustGstin = /^\d{2}[A-Z0-9]{13}$/.test(normalizedCustGstin);
  const hasValidShopGstin = /^\d{2}[A-Z0-9]{13}$/.test(normalizedShopGstin);
  const isInterState =
    Boolean(customerState && shopDetails?.state && customerState.trim().toLowerCase() !== shopDetails.state.trim().toLowerCase()) ||
    (hasValidCustGstin && hasValidShopGstin && normalizedCustGstin.slice(0, 2) !== normalizedShopGstin.slice(0, 2));

  const cgstAmount = isInterState ? 0 : (applyGst ? Math.round((gstAmount / 2) * 100) / 100 : 0);
  const sgstAmount = isInterState ? 0 : (applyGst ? Math.round((gstAmount / 2) * 100) / 100 : 0);
  const igstAmount = isInterState ? (applyGst ? gstAmount : 0) : 0;

  const selectedBooking = activeBookings.find((b) => b.id === selectedBookingId);
  const maxRedeemableBooking = selectedBooking ? selectedBooking.advanceReceivedAmount : 0;
  const bookingAdvanceApplied = Math.min(
    maxRedeemableBooking,
    Math.max(0, invoiceGrossTotal - oldGoldTotalCredit)
  );

  // Old gold exchange & redeemed custom booking advance apply against gross total
  const grandTotal = Math.max(0, invoiceGrossTotal - oldGoldTotalCredit - bookingAdvanceApplied);

  // Split calculations
  const cashNum = parseFloat(cashPart) || 0;
  const upiNum = parseFloat(upiPart) || 0;
  const cardNum = parseFloat(cardPart) || 0;
  const creditNum = parseFloat(creditPart) || 0;
  const splitTotalPaid = cashNum + upiNum + cardNum + creditNum;
  const splitBalanceDue = Math.max(0, grandTotal - splitTotalPaid);

  // Section 269ST & Rule 114B checks
  const isCashExceedingLimit = (!isSplitPayment && primaryPaymentMode === "Cash" && grandTotal >= 200000) || (isSplitPayment && cashNum >= 200000);
  const requiresPan = invoiceGrossTotal >= 200000;

  const handleAddOldGold = () => {
    const gross = parseFloat(ogWeight) || 0;
    const stone = parseFloat(ogDeduction) || 0;
    const net = Math.max(0, gross - stone);
    const purityPct = parseFloat(ogPurity) || 0;
    const meltLossPct = parseFloat(ogMeltDeduction) || 0;

    // Net fine weight = net * (purity - meltLoss) / 100
    const effectivePurity = Math.max(0, purityPct - meltLossPct);
    const fineWeight = (net * effectivePurity) / 100;
    const ratePerGram24k = gold24kRate / 10;
    const totalCredit = Math.round(fineWeight * ratePerGram24k);

    const newItem: OldGoldExchangeItem = {
      id: `og-${Date.now()}`,
      description: ogDescription,
      metal: "gold",
      grossWeight: gross,
      stoneDeduction: stone,
      netWeight: net,
      assessedPurityPercentage: purityPct,
      meltDeductionPercentage: meltLossPct,
      fineWeight,
      currentRate24k: gold24kRate,
      totalExchangeCredit: totalCredit,
    };

    setOldGoldItems([...oldGoldItems, newItem]);
    setOgWeight("");
    setOgDeduction("0");
  };

  const handleRemoveOldGold = (id: string) => {
    setOldGoldItems(oldGoldItems.filter((i) => i.id !== id));
  };

  const handleFinalize = async () => {
    if (isSubmittingRef.current || isSubmitting || draftItems.length === 0 || isCashExceedingLimit) return;
    if (requiresPan && !customerPan.trim()) return;

    const invoiceDate = new Date().toISOString().split("T")[0];

    let payments: PaymentRecord[] = [];
    let totalPaid = 0;
    let balanceDue = 0;

    if (isSplitPayment) {
      if (cashNum > 0) {
        payments.push({
          method: "Cash",
          amount: cashNum,
          transactionRef: "Cash at counter",
        });
      }
      if (upiNum > 0) {
        payments.push({
          method: "UPI",
          amount: upiNum,
          transactionRef: upiRef.trim() || "UPI / QR Settlement",
        });
      }
      if (cardNum > 0) {
        payments.push({
          method: "Card",
          amount: cardNum,
          transactionRef: cardRef.trim() || "POS Card Swipe",
        });
      }
      if (creditNum > 0) {
        payments.push({
          method: "Customer Credit",
          amount: creditNum,
          transactionRef: "Customer Ledger / Udhar Khata",
        });
      }

      if (payments.length === 0) {
        payments.push({
          method: "Cash",
          amount: grandTotal,
          transactionRef: "Cash Counter Payment",
        });
        totalPaid = grandTotal;
        balanceDue = 0;
      } else {
        totalPaid = splitTotalPaid;
        balanceDue = splitBalanceDue;
      }
    } else {
      payments = [
        {
          method: primaryPaymentMode,
          amount: grandTotal,
          transactionRef: paymentRef,
        },
      ];
      totalPaid = grandTotal;
      balanceDue = 0;
    }

    const status: "paid" | "partial" | "pending" =
      balanceDue === 0 ? "paid" : totalPaid > 0 ? "partial" : "pending";

    const finalized: FinalizedInvoice = {
      id: `inv-${Date.now()}`,
      invoiceNumber: `PENDING-${draftIdempotencyKey.slice(0, 8).toUpperCase()}`,
      idempotencyKey: draftIdempotencyKey,
      schemaVersion: "1.0",
      submissionState: "SUBMITTING",
      invoiceDate,
      createdAt: new Date().toISOString(),
      customer: {
        id:
          selectedCustomer?.id &&
          customerName === selectedCustomer.name &&
          customerPhone === (selectedCustomer.phone || "")
            ? selectedCustomer.id
            : "",
        name: customerName,
        phone: customerPhone,
        city: customerCity,
        state: customerState,
        pan: customerPan,
        gstin: customerGstin,
      },
      items: draftItems,
      oldGoldExchange: oldGoldItems,
      itemsSubtotal,
      oldGoldTotalCredit,
      discountTotal: discountAmount,
      taxableAmount,
      gstPercentage: applyGst ? gstRate : 0,
      cgstAmount,
      sgstAmount,
      igstAmount,
      totalGst: gstAmount,
      invoiceGrossTotal,
      roundoff: 0,
      grandTotal,
      payments,
      totalPaid,
      balanceDue,
      status,
      bookingOrderId: selectedBooking?.id,
      bookingAdvanceApplied: bookingAdvanceApplied > 0 ? bookingAdvanceApplied : undefined,
      rateSnapshot: {
        gold24kPer10g: gold24kRate,
        silverPerKg: silverRate,
      },
      shopSnapshot: shopDetails,
    };

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmissionState("SUBMITTING");
    setSubmissionError(null);
    try {
      const outcome = await onFinalizeInvoice(finalized);
      if (outcome?.submissionState === "REJECTED" || outcome?.submissionState === "CONFLICT") {
        setSubmissionState(outcome.submissionState);
        setSubmissionError(
          outcome.error || "Invoice submission was rejected. Your cart is preserved for correction."
        );
      } else {
        setSubmissionState(outcome?.submissionState || "CONFIRMED");
        setSubmissionError(null);
        // Generate a fresh key only after confirmation or durable offline queueing
        setDraftIdempotencyKey(generateIdempotencyKey());
      }
    } catch (err: any) {
      setSubmissionState("REJECTED");
      setSubmissionError(err?.message || "Unexpected submission error. Please retry.");
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  React.useEffect(() => {
    handleFinalizeRef.current = () => {
      void handleFinalize();
    };
  });

  return (
    <div className="space-y-6">
      {/* Sub-Section Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
        <div>
          <h2 className="text-base sm:text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Tax Invoice Cart &amp; Settlement
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Multi-item billing, old-gold exchange credits, and print-ready GST invoices
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GlassButton
            variant="secondary"
            size="sm"
            onClick={() => setIsReturnModalOpen(true)}
            icon={<RotateCcw size={14} className="text-[#DFC488]" />}
          >
            Sales Return / Credit Note
          </GlassButton>
          <GlassButton
            variant="secondary"
            size="sm"
            onClick={onNavigateToCalculator}
            icon={<Plus size={14} />}
          >
            Add Item from Calculator
          </GlassButton>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Customer + Cart Items + Old Gold (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 1: Customer Profile */}
          <div className="rounded-xl p-5 sm:p-6 bg-[var(--surface-primary)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Customer Details (Phone Optional)
              </span>
              <button
                type="button"
                onClick={() => {
                  setCustomerName("Walk-in Cash Customer");
                  setCustomerPhone("");
                  setCustomerCity("Local");
                  setCustomerGstin("URP (Retail Consumer)");
                }}
                className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Walk-in Cash (No Phone)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <GlassInput
                label="Customer Name"
                placeholder="Walk-in Cash Customer"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
              <GlassInput
                label="Mobile Number (Optional)"
                placeholder="Optional (for WhatsApp bill)"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
              />
              <GlassInput
                label="City / Address"
                placeholder="City"
                value={customerCity}
                onChange={(e) => setCustomerCity(e.target.value)}
              />
              <GlassInput
                label="GSTIN / Status"
                placeholder="URP or GSTIN"
                value={customerGstin}
                onChange={(e) => setCustomerGstin(e.target.value)}
              />
            </div>
          </div>

          {/* Card 2: Multi-Item Cart */}
          <div className="rounded-xl p-5 sm:p-6 bg-[var(--surface-primary)] border border-white/[0.06] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.05]">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                Jewellery Items ({draftItems.length})
              </span>
              <button
                onClick={onNavigateToCalculator}
                className="text-xs text-[#DFC488] hover:underline flex items-center gap-1 font-medium"
              >
                <Plus size={13} /> Add More Items
              </button>
            </div>

            {onAddScannedItem && (
              <form onSubmit={handleBarcodeScanSubmit} className="space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Barcode
                      size={14}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-[#C5A059] pointer-events-none"
                    />
                    <input
                      ref={scanInputRef}
                      type="text"
                      placeholder="Scan tag barcode or SKU [Alt+S] & press Enter (Finalize: Ctrl+Enter / F9)..."
                      value={scanCode}
                      onChange={(e) => setScanCode(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-lg bg-black/40 border border-white/[0.08] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]/70"
                    />
                  </div>
                  <GlassButton type="submit" variant="gold-outline" size="sm">
                    Scan & Add
                  </GlassButton>
                </div>
                {scanStatus && (
                  <p
                    className={`text-[11px] font-medium ${
                      scanStatus.ok ? "text-emerald-500" : "text-amber-500"
                    }`}
                  >
                    {scanStatus.msg}
                  </p>
                )}
              </form>
            )}

            {/* Quick Unbarcoded Counter Item Entry (No Barcode Tag Needed) */}
            {onAddScannedItem && (
              <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Quick Add Unbarcoded Item (बिना बारकोड आइटम जोड़ें)
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: "Ring", metal: "gold" as const, purity: "22K" as GoldPurityKey, name: "22K Gold Ring" },
                      { label: "Chain", metal: "gold" as const, purity: "22K" as GoldPurityKey, name: "22K Gold Chain" },
                      { label: "Nosepin", metal: "gold" as const, purity: "22K" as GoldPurityKey, name: "22K Gold Nosepin" },
                      { label: "Payal", metal: "silver" as const, purity: "925" as SilverPurityKey, name: "925 Silver Payal" },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setQuickItemName(p.name);
                          setQuickItemMetal(p.metal);
                          setQuickItemPurity(p.purity);
                          setQuickItemMaking(p.metal === "silver" ? "12" : "15");
                        }}
                        className="px-2 py-0.5 rounded bg-[var(--surface-primary)] border border-[var(--border-subtle)] text-[10px] font-medium hover:border-[var(--accent-brand)]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                  <div className="col-span-2">
                    <GlassInput
                      label="Item Name"
                      value={quickItemName}
                      onChange={(e) => setQuickItemName(e.target.value)}
                    />
                  </div>
                  <GlassInput
                    label="Weight (g)"
                    type="number"
                    step="0.001"
                    placeholder="e.g. 4.5"
                    value={quickItemWeight}
                    onChange={(e) => setQuickItemWeight(e.target.value)}
                  />
                  <GlassInput
                    label="Making %"
                    type="number"
                    step="0.5"
                    value={quickItemMaking}
                    onChange={(e) => setQuickItemMaking(e.target.value)}
                  />
                  <GlassButton
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const wt = parseFloat(quickItemWeight);
                      if (!wt || wt <= 0) return;
                      const mVal = parseFloat(quickItemMaking) || 0;
                      const calc =
                        quickItemMetal === "silver"
                          ? calculateSilverPricing({
                              metal: "silver",
                              productName: quickItemName.trim() || "Silver Item",
                              grossWeight: wt,
                              stoneDeduction: 0,
                              purityKey: (quickItemPurity === "999" ? "999" : "925") as SilverPurityKey,
                              silverRate,
                              rateUnit: "per_kg",
                              makingType: "percentage",
                              makingValue: mVal,
                            })
                          : calculateGoldPricing({
                              metal: "gold",
                              productName: quickItemName.trim() || "Gold Ornament",
                              grossWeight: wt,
                              stoneDeduction: 0,
                              purityKey: (["24K", "22K", "18K", "14K"].includes(quickItemPurity)
                                ? quickItemPurity
                                : "22K") as GoldPurityKey,
                              rate24kPer10g: gold24kRate,
                              makingType: "percentage",
                              makingValue: mVal,
                            });
                      onAddScannedItem({
                        id: `quick-${Date.now()}`,
                        name: quickItemName.trim() || "Ornament",
                        metal: quickItemMetal,
                        purity: quickItemPurity,
                        purityDisplay: quickItemPurity,
                        grossWeight: wt,
                        stoneWeight: 0,
                        netWeight: wt,
                        metalRate: quickItemMetal === "gold" ? gold24kRate : silverRate,
                        effectiveRatePerGram: calc.effectiveRatePerGram.toNumber(),
                        metalValue: calc.metalValue.toNumber(),
                        makingType: "percentage",
                        makingRate: mVal,
                        makingCharges: calc.makingCharges.toNumber(),
                        stoneValue: 0,
                        discount: 0,
                        totalBeforeTax: calc.subtotalBeforeTax.toNumber(),
                        fineWeight: calc.fineWeight.toNumber(),
                        fineGoldValue24k: calc.fineGoldValue24k.toNumber(),
                        wastagePercentage: calc.wastagePercentage.toNumber(),
                      });
                      setQuickItemWeight("");
                    }}
                  >
                    + Add
                  </GlassButton>
                </div>
              </div>
            )}

            {draftItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-tertiary)] space-y-2">
                <p>No jewellery items currently on this bill.</p>
                <GlassButton
                  variant="gold-outline"
                  size="sm"
                  onClick={onNavigateToCalculator}
                >
                  Calculate & Add Item
                </GlassButton>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.04] space-y-2">
                {draftItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="pt-3 first:pt-0 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-medium text-[var(--text-primary)] flex items-center gap-2">
                        <span>{item.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/[0.04] text-[#DFC488] border border-white/[0.08] font-mono">
                          {item.purityDisplay}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-tertiary)]">
                        Net: {formatGrams(item.netWeight)} · Metal: {formatINR(item.metalValue)} · Making: +{formatINR(item.makingCharges)}
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <span className="font-mono font-semibold text-[var(--text-primary)] text-sm num-tabular">
                        {formatINR(item.totalBeforeTax)}
                      </span>
                      <button
                        onClick={() => onRemoveItem(item.id)}
                        className="text-[var(--text-tertiary)] hover:text-[var(--accent-coral)] transition-colors p-1"
                        title="Remove Item"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Card 3: Old Gold Exchange Module */}
          <div className="rounded-xl p-5 sm:p-6 bg-[var(--surface-primary)] border border-white/[0.06] space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.05]">
              <div className="flex items-center gap-2">
                <Coins size={15} className="text-[#DFC488]" />
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                  Old Gold Exchange Adjustment
                </span>
              </div>
              <button
                onClick={() => setShowOldGold(!showOldGold)}
                className="text-xs text-[#DFC488] hover:underline"
              >
                {showOldGold ? "Close" : "+ Add Old Gold Credit"}
              </button>
            </div>

            {showOldGold && (
              <div className="space-y-4 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <GlassInput
                    label="Description"
                    value={ogDescription}
                    onChange={(e) => setOgDescription(e.target.value)}
                  />
                  <GlassInput
                    label="Gross Weight (g)"
                    type="number"
                    step="0.001"
                    suffixSymbol="g"
                    value={ogWeight}
                    onChange={(e) => setOgWeight(e.target.value)}
                  />
                  <GlassInput
                    label="Deduction (Stones/Dirt)"
                    type="number"
                    step="0.001"
                    suffixSymbol="g"
                    value={ogDeduction}
                    onChange={(e) => setOgDeduction(e.target.value)}
                  />
                  <GlassInput
                    label="Assessed Purity (Tunch %)"
                    type="number"
                    step="0.1"
                    suffixSymbol="%"
                    value={ogPurity}
                    onChange={(e) => setOgPurity(e.target.value)}
                    helperText="e.g. 85% or 91.6%"
                  />
                </div>

                <div className="flex justify-end">
                  <GlassButton
                    variant="gold-outline"
                    size="sm"
                    onClick={handleAddOldGold}
                  >
                    Apply Exchange Credit
                  </GlassButton>
                </div>
              </div>
            )}

            {/* List of Applied Old Gold Credits */}
            {oldGoldItems.length > 0 && (
              <div className="divide-y divide-white/[0.04] pt-2 space-y-2">
                {oldGoldItems.map((og) => (
                  <div
                    key={og.id}
                    className="pt-2 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-medium text-[var(--text-primary)]">
                        {og.description}
                      </span>
                      <div className="text-[11px] text-[var(--text-tertiary)]">
                        {formatGrams(og.netWeight)} @ {og.assessedPurityPercentage}% touch
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-semibold text-[var(--accent-emerald)] text-sm num-tabular">
                        −{formatINR(og.totalExchangeCredit)}
                      </span>
                      <button
                        onClick={() => handleRemoveOldGold(og.id)}
                        className="text-[var(--text-tertiary)] hover:text-[var(--accent-coral)]"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Bill Summary & Finalization (5 cols) */}
        <div className="lg:col-span-5 sticky top-20">
          <div className="rounded-xl p-6 sm:p-7 bg-[var(--surface-primary)] border border-[#C5A059]/30 shadow-2xl space-y-6">
            <div className="pb-3 border-b border-white/[0.06]">
              <span className="text-[10px] uppercase font-bold tracking-wider text-[#DFC488]">
                Settlement Summary
              </span>
              <div className="text-sm font-medium text-[var(--text-primary)] mt-0.5">
                {customerName}
              </div>
            </div>

            {/* Final Grand Total Amount */}
            <div className="py-4 text-center border-b border-[var(--border-subtle)] space-y-2">
              <span className="text-[11px] font-medium tracking-wide uppercase text-[var(--text-secondary)]">
                Net Payable Amount
              </span>
              <div className="text-4xl sm:text-5xl font-semibold tracking-tight text-[var(--text-primary)] num-tabular">
                {formatINR(grandTotal)}
              </div>
              <span className="text-[11px] text-[var(--text-tertiary)] block">
                {applyGst ? "Inclusive of 3% GST" : "Before GST / Counter Bill"}
              </span>

              {/* Customer Bargain Reverse Discount Box */}
              {itemsSubtotal > 0 && (
                <div className="flex items-center gap-1.5 max-w-xs mx-auto pt-1">
                  <input
                    type="number"
                    placeholder="Bargain final ₹ (e.g. 48000)"
                    value={bargainTargetBill}
                    onChange={(e) => setBargainTargetBill(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent-brand)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const target = parseFloat(bargainTargetBill);
                      if (Number.isNaN(target) || target <= 0) return;
                      const grossTarget = target + oldGoldTotalCredit;
                      const preTaxTarget = applyGst ? grossTarget / 1.03 : grossTarget;
                      const neededDisc = Math.max(0, Math.round(itemsSubtotal - preTaxTarget));
                      setDiscountTotal(String(neededDisc));
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-[11px] font-semibold hover:bg-[var(--accent-cta-hover)] shrink-0 transition-colors"
                  >
                    Set Final ₹
                  </button>
                </div>
              )}
            </div>

            {/* Financial Details Table */}
            <div className="space-y-2.5 text-xs sm:text-sm">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Items Subtotal:</span>
                <span className="font-mono font-medium text-[var(--text-primary)]">
                  {formatINR(itemsSubtotal)}
                </span>
              </div>

              {discountAmount > 0 && (
                <div className="flex justify-between text-[var(--accent-emerald)]">
                  <span>Concession / Discount:</span>
                  <span className="font-mono font-medium">
                    −{formatINR(discountAmount)}
                  </span>
                </div>
              )}

              {applyGst && (
                <div className="flex justify-between text-[var(--text-secondary)] pt-2 border-t border-white/[0.04]">
                  <span>{isInterState ? "IGST (3.0% Inter-State):" : "GST (1.5% CGST + 1.5% SGST):"}</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    +{formatINR(gstAmount)}
                  </span>
                </div>
              )}

              <div className="flex justify-between font-semibold text-[var(--text-primary)] pt-1 border-t border-white/[0.04]">
                <span>Gross Invoice Total:</span>
                <span className="font-mono text-[#DFC488]">
                  {formatINR(invoiceGrossTotal)}
                </span>
              </div>

              {oldGoldTotalCredit > 0 && (
                <div className="flex justify-between text-[var(--accent-emerald)]">
                  <span>Old-Gold Exchange Credit (Tender):</span>
                  <span className="font-mono font-medium">
                    −{formatINR(oldGoldTotalCredit)}
                  </span>
                </div>
              )}

              {activeBookings.length > 0 && (
                <div className="p-2.5 rounded-lg bg-[#C5A059]/10 border border-[#C5A059]/25 space-y-1.5 text-xs">
                  <label className="text-[11px] font-semibold text-[#DFC488] block">
                    Redeem Custom Booking Advance (ऑर्डर अग्रिम समायोजन)
                  </label>
                  <select
                    value={selectedBookingId}
                    onChange={(e) => {
                      const bId = e.target.value;
                      setSelectedBookingId(bId);
                      const matched = activeBookings.find((b) => b.id === bId);
                      if (matched) {
                        setCustomerName(matched.customerName);
                        setCustomerPhone(matched.customerPhone);
                      }
                    }}
                    className="w-full px-2 py-1.5 rounded bg-black/40 border border-white/[0.1] text-xs text-[var(--text-primary)]"
                  >
                    <option value="">-- No booking order attached --</option>
                    {activeBookings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bookingNumber} · {b.customerName} (Adv {formatINR(b.advanceReceivedAmount)}
                        {b.fixedGoldRate ? ` · Locked ₹${b.fixedGoldRate}/10g` : ""})
                      </option>
                    ))}
                  </select>
                  {bookingAdvanceApplied > 0 && (
                    <div className="flex justify-between text-[var(--accent-emerald)] font-medium pt-0.5">
                      <span>Booking Advance Applied (GL 2030):</span>
                      <span className="font-mono">−{formatINR(bookingAdvanceApplied)}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Statutory Income Tax Notices */}
              {isCashExceedingLimit && (
                <div className="p-2.5 bg-red-500/10 border border-red-500/30 rounded-lg text-xs text-red-400">
                  ⚠️ <strong>Section 269ST Warning:</strong> Cash receipts of ₹2,00,000 or more for a single invoice are prohibited by Indian Income Tax law. Please accept payment via UPI, Bank Transfer, or Card.
                </div>
              )}

              {requiresPan && (
                <div className="p-2.5 bg-amber-500/10 border border-amber-500/25 rounded-lg text-xs text-amber-700 dark:text-amber-300 space-y-2">
                  <div>Quoting Customer PAN is mandatory under Rule 114B for sales ≥ ₹2,00,000.</div>
                  <GlassInput
                    label="Customer PAN (10-char) *"
                    placeholder="e.g. ABCDE1234F"
                    maxLength={10}
                    value={customerPan}
                    onChange={(e) => setCustomerPan(e.target.value.toUpperCase())}
                  />
                </div>
              )}

              {/* GST & Place of Supply Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={applyGst}
                    onChange={(e) => setApplyGst(e.target.checked)}
                    className="rounded border-[var(--border-strong)]"
                  />
                  <span>Apply GST (3%)</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-[var(--text-tertiary)]">State:</span>
                  <input
                    type="text"
                    aria-label="Customer State"
                    value={customerState}
                    onChange={(e) => setCustomerState(e.target.value)}
                    className="w-28 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--surface-secondary)] text-xs text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>

            {/* Payment Method Selector & Split Payment Matrix */}
            <div className="space-y-3 pt-3 border-t border-white/[0.06]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Payment Method
                </span>
                {/* Single vs Split Toggle */}
                <div className="inline-flex p-0.5 rounded-lg bg-black/40 border border-white/[0.06] text-[10px]">
                  <button
                    type="button"
                    onClick={() => setIsSplitPayment(false)}
                    className={`px-2 py-1 rounded transition-all ${
                      !isSplitPayment
                        ? "bg-[#C5A059] text-[#08090C] font-bold"
                        : "text-[var(--text-tertiary)] hover:text-white"
                    }`}
                  >
                    Single Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSplitPayment(true);
                      if (!cashPart && !upiPart && !cardPart && !creditPart) {
                        setCashPart(grandTotal.toString());
                      }
                    }}
                    className={`px-2 py-1 rounded transition-all ${
                      isSplitPayment
                        ? "bg-[#C5A059] text-[#08090C] font-bold"
                        : "text-[var(--text-tertiary)] hover:text-white"
                    }`}
                  >
                    Split Payment
                  </button>
                </div>
              </div>

              {!isSplitPayment ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-4 gap-1.5 p-1 rounded-lg bg-black/30 border border-white/[0.06]">
                    {(["UPI", "Cash", "Card", "Bank Transfer"] as PaymentMethod[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setPrimaryPaymentMode(mode)}
                        className={`py-1.5 rounded text-xs font-medium transition-all ${
                          primaryPaymentMode === mode
                            ? "bg-[#C5A059] text-[#08090C] font-semibold shadow-sm"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  <GlassInput
                    label="Transaction / Reference Note"
                    placeholder="e.g. UPI Ref / Cheque No / Card Auth"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                  />
                </div>
              ) : (
                <div className="space-y-3 p-3 rounded-xl bg-black/30 border border-white/[0.06]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <GlassInput
                      label="Cash (रोकड़)"
                      type="number"
                      prefixSymbol="₹"
                      placeholder="0"
                      value={cashPart}
                      onChange={(e) => setCashPart(e.target.value)}
                    />
                    <div className="space-y-1">
                      <GlassInput
                        label="UPI / QR (ऑनलाइन)"
                        type="number"
                        prefixSymbol="₹"
                        placeholder="0"
                        value={upiPart}
                        onChange={(e) => setUpiPart(e.target.value)}
                      />
                      {upiNum > 0 && (
                        <input
                          type="text"
                          placeholder="UPI Ref / UTR (e.g. 489218)"
                          value={upiRef}
                          onChange={(e) => setUpiRef(e.target.value)}
                          className="w-full text-[11px] px-2 py-1 rounded bg-black/40 border border-white/[0.08] text-[var(--text-primary)] focus:border-[#C5A059] focus:outline-none"
                        />
                      )}
                    </div>
                    <div className="space-y-1">
                      <GlassInput
                        label="Card / POS Machine"
                        type="number"
                        prefixSymbol="₹"
                        placeholder="0"
                        value={cardPart}
                        onChange={(e) => setCardPart(e.target.value)}
                      />
                      {cardNum > 0 && (
                        <input
                          type="text"
                          placeholder="Card Auth / Slip Ref"
                          value={cardRef}
                          onChange={(e) => setCardRef(e.target.value)}
                          className="w-full text-[11px] px-2 py-1 rounded bg-black/40 border border-white/[0.08] text-[var(--text-primary)] focus:border-[#C5A059] focus:outline-none"
                        />
                      )}
                    </div>
                    <GlassInput
                      label="Customer Ledger / Udhar"
                      type="number"
                      prefixSymbol="₹"
                      placeholder="0"
                      value={creditPart}
                      onChange={(e) => setCreditPart(e.target.value)}
                    />
                  </div>

                  {/* Live Allocation Meter */}
                  <div className="p-2.5 rounded-lg bg-black/40 border border-white/[0.05] space-y-1.5 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-[var(--text-secondary)]">Total Allocated:</span>
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        {formatINR(splitTotalPaid)} / {formatINR(grandTotal)}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-[11px]">
                      <span>Settlement Status:</span>
                      {splitTotalPaid === grandTotal ? (
                        <span className="text-emerald-400 font-semibold flex items-center gap-1">
                          <CheckCircle2 size={12} /> Exact Full Settlement
                        </span>
                      ) : splitTotalPaid < grandTotal ? (
                        <span className="text-amber-400 font-semibold">
                          Due: {formatINR(splitBalanceDue)}
                        </span>
                      ) : (
                        <span className="text-coral-400 font-semibold">
                          Excess: +{formatINR(splitTotalPaid - grandTotal)}
                        </span>
                      )}
                    </div>

                    {/* Quick auto-balance button */}
                    {splitBalanceDue > 0 && (
                      <div className="pt-1 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setCashPart((cashNum + splitBalanceDue).toString())}
                          className="text-[10px] text-[#DFC488] hover:underline"
                        >
                          + Put remaining {formatINR(splitBalanceDue)} in Cash
                        </button>
                        <button
                          type="button"
                          onClick={() => setUpiPart((upiNum + splitBalanceDue).toString())}
                          className="text-[10px] text-[#DFC488] hover:underline"
                        >
                          + in UPI
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="space-y-2.5 pt-2">
              {(submissionState === "REJECTED" || submissionState === "CONFLICT") && submissionError && (
                <div className="p-3 rounded-xl border border-red-500/35 bg-red-500/10 text-xs text-red-400 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-red-300">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>
                      {submissionState === "CONFLICT"
                        ? "Stock / Payload Conflict"
                        : "Server Rejected Invoice"}
                    </span>
                  </div>
                  <p className="leading-relaxed">{submissionError}</p>
                  <p className="text-[10px] text-[var(--text-tertiary)] font-mono">
                    Cart preserved · Idempotency Key: {draftIdempotencyKey.slice(0, 12)}...
                  </p>
                </div>
              )}

              <GlassButton
                variant="primary"
                size="lg"
                className="w-full text-xs sm:text-sm font-semibold"
                icon={<Receipt size={16} />}
                onClick={handleFinalize}
                loading={isSubmitting}
                disabled={
                  isSubmitting ||
                  draftItems.length === 0 ||
                  isCashExceedingLimit ||
                  (requiresPan && !customerPan.trim())
                }
              >
                {isSubmitting
                  ? "Confirming with Server..."
                  : submissionState === "REJECTED" || submissionState === "CONFLICT"
                  ? "Retry Same Submission Safely"
                  : "Finalize & Generate Tax Bill"}
              </GlassButton>
            </div>
          </div>
        </div>
      </div>

      {/* Sales Return & Credit Note Modal */}
      <SalesReturnModal
        isOpen={isReturnModalOpen}
        onClose={() => setIsReturnModalOpen(false)}
        onReturnProcessed={onReturnProcessed}
      />
    </div>
  );
};
