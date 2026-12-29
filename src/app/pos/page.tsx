"use client";

import React, { useState, useEffect, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { AppShell } from "../../components/layout/AppShell";
import { CounterCalculator, PreloadedCalcData } from "../../components/calculator/CounterCalculator";
import { useShowroom } from "../../context/ShowroomContext";

const BillingWorkspace = dynamic(
  () => import("../../components/billing/BillingWorkspace").then((m) => m.BillingWorkspace),
  {
    ssr: false,
    loading: () => (
      <div className="p-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] text-xs text-[var(--text-secondary)]">
        Preparing Tax Invoice Workspace...
      </div>
    ),
  }
);
const TaxInvoiceModal = dynamic(
  () => import("../../components/invoicing/TaxInvoiceModal").then((m) => m.TaxInvoiceModal),
  { ssr: false }
);
import { useAuth } from "../../modules/auth/AuthContext";
import { InvoiceLineItem, FinalizedInvoice, CustomerProfile, OldGoldExchangeItem } from "../../modules/invoicing/types";
import { GoldPurityKey, SilverPurityKey } from "../../modules/pricing/types";
import {
  generateIdempotencyKey,
  type InvoiceSubmissionOutcome,
} from "../../lib/invoicing/posSubmissionLifecycle";
import { Calculator, Receipt, AlertTriangle } from "lucide-react";

function PosContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const {
    goldRate,
    silverRate,
    activeTenant,
    stockItems,
    customers,
    bookings,
    showroomSettings,
    recordNewInvoice,
    refreshData,
    loadModuleData,
  } = useShowroom();

  const [activeView, setActiveView] = useState<"calculator" | "billing">("calculator");

  // Load stock/repairs lazily only when ?stockId= is targeted or user opens Billing Workspace
  const stockIdParam = searchParams.get("stockId");
  useEffect(() => {
    if (stockIdParam && stockItems.length === 0) {
      void loadModuleData("stock");
    }
  }, [stockIdParam, stockItems.length, loadModuleData]);

  useEffect(() => {
    if (activeView === "billing") {
      void loadModuleData("stock");
      void loadModuleData("repairs");
    }
  }, [activeView, loadModuleData]);
  const [draftItems, setDraftItems] = useState<InvoiceLineItem[]>([]);
  const draftStorageKey = `jewelbill_pos_draft_${activeTenant.id || "default"}`;

  // Persist POS draft cart across accidental page refreshes
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(draftStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setDraftItems(parsed);
        }
      }
    } catch {}
  }, [draftStorageKey]);

  useEffect(() => {
    try {
      if (draftItems.length > 0) {
        window.localStorage.setItem(draftStorageKey, JSON.stringify(draftItems));
      } else {
        window.localStorage.removeItem(draftStorageKey);
      }
    } catch {}
  }, [draftItems, draftStorageKey]);
  const [preloadedItem, setPreloadedItem] = useState<PreloadedCalcData | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
  const [handoffGst, setHandoffGst] = useState<boolean>(true);
  const [handoffOldGold, setHandoffOldGold] = useState<OldGoldExchangeItem[] | undefined>(undefined);
  const [handoffSplit, setHandoffSplit] = useState<{ cash?: number; upi?: number; card?: number } | undefined>(undefined);
  const [finalizedInvoice, setFinalizedInvoice] = useState<FinalizedInvoice | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [quickSubmitError, setQuickSubmitError] = useState<string | null>(null);
  const isQuickSubmittingRef = React.useRef(false);

  // Preload ornament from ?stockId=... when arriving from Inventory "Bill" button
  useEffect(() => {
    if (!stockIdParam || stockItems.length === 0) return;
    const matched = stockItems.find((s) => s.id === stockIdParam || s.barcode === stockIdParam);
    if (matched) {
      setPreloadedItem({
        stockItemId: matched.id,
        sku: matched.sku,
        barcode: matched.barcode,
        productName: matched.name,
        metal: matched.metal,
        grossWeight: matched.stockMode === "bulk_weight" ? "" : matched.grossWeight,
        stoneDeduction: matched.stockMode === "bulk_weight" ? 0 : matched.stoneWeight || 0,
        goldPurity: (matched.metal === "gold" ? matched.purity : undefined) as GoldPurityKey | undefined,
        silverPurity: (matched.metal === "silver" ? matched.purity : undefined) as SilverPurityKey | undefined,
        makingValue: matched.defaultMakingValue,
        makingType: matched.defaultMakingType,
        status: matched.status,
        stockMode: matched.stockMode,
        availableLotGrams: matched.grossWeight,
        availableLotPieces: matched.pieceCount,
      });
    }
  }, [stockIdParam, stockItems]);

  const handleAddToCart = (item: InvoiceLineItem) => {
    setDraftItems((prev) => [...prev, item]);
  };

  const handleRemoveItem = (id: string) => {
    setDraftItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleFinalizeInvoice = async (invoice: FinalizedInvoice): Promise<InvoiceSubmissionOutcome> => {
    setQuickSubmitError(null);
    const outcome = await recordNewInvoice(invoice, user.id);
    if (
      (outcome.submissionState === "CONFIRMED" || outcome.submissionState === "PENDING_SYNC") &&
      outcome.invoice
    ) {
      setFinalizedInvoice(outcome.invoice);
      setIsInvoiceModalOpen(true);
      setDraftItems([]);
    } else {
      setQuickSubmitError(
        outcome.error || "Invoice could not be confirmed by server. Your cart items are preserved."
      );
    }
    return outcome;
  };

  const handleQuickCashBill = async (applyGst: boolean, singleItem?: InvoiceLineItem) => {
    if (isQuickSubmittingRef.current) return;
    const itemsToBill = singleItem && draftItems.length === 0 ? [singleItem] : draftItems;
    if (itemsToBill.length === 0) return;
    isQuickSubmittingRef.current = true;
    try {
      const subtotal = itemsToBill.reduce((s, it) => s + it.totalBeforeTax, 0);
      const gstAmount = applyGst ? Math.round(subtotal * 0.03) : 0;
      const cgst = Math.round((gstAmount / 2) * 100) / 100;
      const sgst = Math.round((gstAmount / 2) * 100) / 100;
      const grandTotal = subtotal + gstAmount;
      const now = new Date();
      const idempotencyKey = generateIdempotencyKey();

      const quickInvoice: FinalizedInvoice = {
        id: `inv-cash-${Date.now()}`,
        invoiceNumber: `PENDING-${idempotencyKey.slice(0, 8).toUpperCase()}`,
        idempotencyKey,
        schemaVersion: "1.0",
        submissionState: "SUBMITTING",
        invoiceDate: now.toISOString().split("T")[0],
        createdAt: now.toISOString(),
        customer: {
          id: `walkin-${Date.now()}`,
          name: "Walk-in Cash Customer",
          phone: "",
          city: "Local",
          gstin: "URP (Retail Consumer)",
        },
        items: itemsToBill,
        itemsSubtotal: subtotal,
        oldGoldTotalCredit: 0,
        discountTotal: 0,
        taxableAmount: subtotal,
        gstPercentage: applyGst ? 3 : 0,
        cgstAmount: cgst,
        sgstAmount: sgst,
        totalGst: gstAmount,
        roundoff: 0,
        grandTotal,
        payments: [{ method: "Cash", amount: grandTotal, transactionRef: "Counter Quick Cash" }],
        totalPaid: grandTotal,
        balanceDue: 0,
        status: "paid",
        rateSnapshot: {
          gold24kPer10g: goldRate,
          silverPerKg: silverRate,
        },
        shopSnapshot: {
          name: activeTenant.businessName,
          address: activeTenant.address,
          phone: activeTenant.phone,
          gstin: activeTenant.gstin,
        },
      };
      await handleFinalizeInvoice(quickInvoice);
    } finally {
      isQuickSubmittingRef.current = false;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header and Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 pb-3 border-b border-[var(--border-subtle)]">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">Point of Sale (POS) &amp; Counter Billing</h1>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Real-time Sarafa calculations, multi-tender split payments, old gold exchange tender, and statutory GST compliance
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-subtle)] shrink-0 self-start sm:self-auto">
          <button
            onClick={() => setActiveView("calculator")}
            className={`flex items-center gap-2 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeView === "calculator"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Calculator size={14} />
            <span>Counter Calculator</span>
          </button>
          <button
            onClick={() => setActiveView("billing")}
            className={`flex items-center gap-2 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all relative ${
              activeView === "billing"
                ? "bg-[var(--accent-cta)] text-[var(--accent-cta-text)] shadow-sm"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Receipt size={14} />
            <span>Tax Invoice Cart</span>
            {draftItems.length > 0 && (
              <span className="w-5 h-5 rounded-full bg-[var(--accent-brand)] text-white text-[10px] font-bold flex items-center justify-center ml-1">
                {draftItems.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Error Banner for rejected submissions when in Quick Counter View */}
      {quickSubmitError && (
        <div className="p-3 rounded-xl border border-red-500/35 bg-red-500/10 text-xs text-red-400 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-red-400" />
            <span>{quickSubmitError}</span>
          </div>
          <button
            type="button"
            onClick={() => setQuickSubmitError(null)}
            className="text-[11px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main View Area */}
      {activeView === "calculator" ? (
        <CounterCalculator
          initialGoldRate={goldRate}
          initialSilverRate={silverRate}
          cartItems={draftItems}
          onAddToCart={handleAddToCart}
          onRemoveCartItem={handleRemoveItem}
          onClearCart={() => setDraftItems([])}
          onQuickCashBill={handleQuickCashBill}
          onBillWithCustomer={(customer, applyGst, oldGoldItems, splitPayments) => {
            setSelectedCustomer(customer);
            setHandoffGst(applyGst);
            setHandoffOldGold(oldGoldItems);
            setHandoffSplit(splitPayments);
            setActiveView("billing");
          }}
          preloadedItem={preloadedItem}
          customers={customers}
          shopName={activeTenant.businessName}
        />
      ) : (
        <BillingWorkspace
          draftItems={draftItems}
          onRemoveItem={handleRemoveItem}
          onNavigateToCalculator={() => setActiveView("calculator")}
          onFinalizeInvoice={handleFinalizeInvoice}
          gold24kRate={goldRate}
          silverRate={silverRate}
          stockItems={stockItems}
          activeBookings={bookings.filter((b) => b.status !== "delivered" && b.status !== "cancelled")}
          onAddScannedItem={handleAddToCart}
          onReturnProcessed={async (record) => {
            try {
              const { neonApi } = await import("../../lib/neonApi");
              await neonApi.processSalesReturn(activeTenant.id, record);
              await refreshData();
            } catch {
              // Offline queue / local fallback handled cleanly
            }
          }}
          shopDetails={{
            name: activeTenant.businessName,
            address: activeTenant.address,
            phone: activeTenant.phone,
            gstin: activeTenant.gstin,
          }}
          selectedCustomer={selectedCustomer}
          initialApplyGst={handoffGst}
          initialOldGoldItems={handoffOldGold}
          initialSplitPayments={handoffSplit}
        />
      )}

      {/* Finalized Invoice Dialog */}
      {finalizedInvoice && (
        <TaxInvoiceModal
          isOpen={isInvoiceModalOpen}
          onClose={() => setIsInvoiceModalOpen(false)}
          invoice={finalizedInvoice}
          shopDetails={{
            name: activeTenant.businessName,
            address: activeTenant.address,
            phone: activeTenant.phone,
            gstin: activeTenant.gstin,
          }}
        />
      )}
    </div>
  );
}

export default function PosPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-6 text-xs text-[var(--text-tertiary)]">Loading counter POS...</div>}>
        <PosContent />
      </Suspense>
    </AppShell>
  );
}
