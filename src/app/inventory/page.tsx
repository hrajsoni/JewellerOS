"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { InventoryManager, EditableStockFields } from "../../components/inventory/InventoryManager";
import { useShowroom } from "../../context/ShowroomContext";
import { useRouter } from "next/navigation";
import { StockItem, StockStatus } from "../../modules/inventory/types";

function InventoryContent() {
  const router = useRouter();
  const { stockItems, goldRate, activeTenant, addStockItem, updateStockItem } = useShowroom();

  const handleAddStockItem = (item: StockItem) => {
    void addStockItem(item);
  };

  const handleEditStockItem = (id: string, updates: EditableStockFields) => {
    void updateStockItem(id, updates);
  };

  const handleUpdateStatus = (
    id: string,
    newStatus: StockStatus,
    reason: string,
    newLocation?: string
  ) => {
    void updateStockItem(id, {
      status: newStatus,
      trayLocation: newLocation,
    });
  };

  const handleLoadIntoCalculator = (item: StockItem) => {
    // Navigate to POS with preselected item
    router.push(`/pos?stockId=${encodeURIComponent(item.id)}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Inventory & Barcode Management</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Physical stock tracking, Code-128 tag printing, HUID hallmark verification, and real-time vault valuation.
        </p>
      </div>

      <InventoryManager
        stockItems={stockItems}
        onAddStockItem={handleAddStockItem}
        onEditStockItem={handleEditStockItem}
        onUpdateStockItemStatus={handleUpdateStatus}
        onLoadIntoCalculator={handleLoadIntoCalculator}
        currentGoldRate={goldRate}
        shopName={activeTenant.businessName}
      />
    </div>
  );
}

export default function InventoryPage() {
  return (
    <AppShell>
      <InventoryContent />
    </AppShell>
  );
}
