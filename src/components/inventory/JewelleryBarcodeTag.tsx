"use client";

import React, { useRef } from "react";
import { StockItem } from "../../modules/inventory/types";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassButton } from "../glass/GlassButton";
import { ThermalBarcodeTag } from "../barcode/ThermalBarcodeTag";
import { useShowroomOptional } from "../../context/ShowroomContext";
import { Printer } from "lucide-react";

export interface JewelleryBarcodeTagProps {
  item: StockItem | null;
  isOpen: boolean;
  onClose: () => void;
  shopName?: string;
}

export const JewelleryBarcodeTag: React.FC<JewelleryBarcodeTagProps> = ({
  item,
  isOpen,
  onClose,
  shopName = "Sandhya Jewellers",
}) => {
  const ctx = useShowroomOptional();
  const barcodeConfig = ctx?.showroomSettings?.barcodeConfig;
  const resolvedShop = ctx?.showroomSettings?.businessName || shopName;

  if (!isOpen || !item) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <GlassDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Print Jewellery Barcode Tag"
      description="Uses your showroom's Tag Designer layout & secret cipher. Ready for TSC, Zebra & Citizen printers."
      maxWidth="md"
    >
      <div className="space-y-5">
        <ThermalBarcodeTag
          item={{
            name: item.name,
            sku: item.sku,
            barcode: item.barcode || item.sku,
            purity: item.purityDisplay || item.purity,
            grossWeight: item.grossWeight,
            stoneWeight: item.stoneWeight,
            netWeight: item.netWeight,
            defaultMakingType: item.defaultMakingType,
            defaultMakingValue: item.defaultMakingValue,
            huid: item.huid,
            hsnCode: item.hsnCode,
          }}
          shopName={resolvedShop}
          barcodeConfig={barcodeConfig}
        />

        <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)]/60 border border-[var(--border-subtle)] space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Encoded Barcode:</span>
            <span className="font-mono text-[var(--text-primary)]">{item.barcode || item.sku}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Tray / Location:</span>
            <span className="text-[var(--text-primary)]">{item.trayLocation}</span>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
          <span className="text-[11px] text-[var(--text-tertiary)]">
            Print margin: 0mm · Scale: 100%
          </span>
          <div className="flex items-center gap-2">
            <GlassButton variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </GlassButton>
            <GlassButton variant="primary" size="sm" onClick={handlePrint} icon={<Printer size={14} />}>
              Print Tag (थर्मल टैग प्रिंट)
            </GlassButton>
          </div>
        </div>
      </div>
    </GlassDialog>
  );
};
