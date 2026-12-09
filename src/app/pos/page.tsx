"use client";

import React, { useState } from "react";
import { AppShell } from "../../components/layout/AppShell";
import { CounterCalculator, PreloadedCalcData } from "../../components/calculator/CounterCalculator";
import { BillingWorkspace } from "../../components/billing/BillingWorkspace";
import { TaxInvoiceModal } from "../../components/invoicing/TaxInvoiceModal";
import { useShowroom } from "../../context/ShowroomContext";
import { useAuth } from "../../modules/auth/AuthContext";
import { InvoiceLineItem, FinalizedInvoice, CustomerProfile } from "../../modules/invoicing/types";
import { Calculator, Receipt } from "lucide-react";

function PosContent() {
  const { user } = useAuth();
  const {
    goldRate,
    silverRate,
    activeTenant,
    stockItems,
    customers,
    recordNewInvoice,
  } = useShowroom();

  const [activeView, setActiveView] = useState<"calculator" | "billing">("calculator");
  const [draftItems, setDraftItems] = useState<InvoiceLineItem[]>([]);
  const [preloadedItem, setPreloadedItem] = useState<PreloadedCalcData | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
  const [finalizedInvoice, setFinalizedInvoice] = useState<FinalizedInvoice | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);

  const handleAddToCart = (item: InvoiceLineItem) => {
    setDraftItems((prev) => [...prev, item]);
  };

  const handleRemoveItem = (id: string) => {
    setDraftItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleFinalizeInvoice = (invoice: FinalizedInvoice) => {
    void recordNewInvoice(invoice, user.id);
    setFinalizedInvoice(invoice);
    setIsInvoiceModalOpen(true);
    setDraftItems([]);
  };

  return (
    <div className="space-y-6">
      {/* Header and Sub-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 pb-3 border-b border-[var(--border-subtle)]">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-[var(--text-primary)]">Point of Sale (POS) & Counter Billing</h1>
          <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
            Real-time Sarafa calculations, multi-tender split payments, old gold exchange tender, and statutory GST Rule 46 compliance.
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

      {/* Main View Area */}
      {activeView === "calculator" ? (
        <CounterCalculator
          initialGoldRate={goldRate}
          initialSilverRate={silverRate}
          cartItems={draftItems}
          onAddToCart={handleAddToCart}
          onRemoveCartItem={handleRemoveItem}
          onClearCart={() => setDraftItems([])}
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
          onAddScannedItem={handleAddToCart}
          shopDetails={{
            name: activeTenant.businessName,
            address: activeTenant.address,
            phone: activeTenant.phone,
            gstin: activeTenant.gstin,
          }}
          selectedCustomer={selectedCustomer}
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
      <PosContent />
    </AppShell>
  );
}
