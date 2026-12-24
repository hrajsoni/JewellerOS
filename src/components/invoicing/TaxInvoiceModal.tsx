"use client";

import React, { useState } from "react";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassButton } from "../glass/GlassButton";
import { formatINR, formatGrams } from "../../lib/formatters";
import { Printer, MessageCircle } from "lucide-react";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { ShowroomMasterSettings } from "../../modules/settings/types";
import { useShowroomOptional } from "../../context/ShowroomContext";
import { CustomizableInvoiceDocument } from "./CustomizableInvoiceDocument";

export interface TaxInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoiceData?: FinalizedInvoice;
  invoice?: FinalizedInvoice;
  shopDetails?: {
    name: string;
    address: string;
    phone: string;
    gstin: string;
  };
  showroomSettings?: ShowroomMasterSettings;
}

export const TaxInvoiceModal: React.FC<TaxInvoiceModalProps> = ({
  isOpen,
  onClose,
  invoiceData: propInvoiceData,
  invoice: altInvoice,
  shopDetails: propShopDetails,
  showroomSettings: propSettings,
}) => {
  const ctx = useShowroomOptional();
  const activeSettings = propSettings ?? ctx?.showroomSettings;
  const invoiceData = propInvoiceData || altInvoice;
  const defaultLayout: "a4" | "thermal" =
    activeSettings?.printConfig?.paperSize === "thermal_80mm" ||
    activeSettings?.printConfig?.paperSize === "thermal_58mm"
      ? "thermal"
      : "a4";
  const [printLayout, setPrintLayout] = useState<"a4" | "thermal">(defaultLayout);

  if (!invoiceData) return null;

  const handlePrint = () => {
    window.print();
  };

  const shop = propShopDetails || invoiceData.shopSnapshot || {
    name: activeSettings?.businessName || "Sandhya Jewellers",
    address: activeSettings?.address || "142 Sarafa Bazar, M.I. Road, Jaipur, RJ 302001",
    phone: activeSettings?.phone || "+91 94140 12345",
    gstin: activeSettings?.gstin || "08AAAAJ1234F1Z8",
  };

  const handleShareWhatsApp = () => {
    const waCfg = activeSettings?.experienceConfig?.whatsAppConfig;
    const includeWeights = waCfg?.includeItemizedWeights ?? true;
    const includeMaking = waCfg?.includeMakingBreakdown ?? true;

    const cleanPhone = invoiceData.customer.phone.replace(/[^0-9]/g, "");
    const itemsText = invoiceData.items
      .map((item, idx) => {
        const line1 = `${idx + 1}. *${item.name}*`;
        const wtPart = includeWeights
          ? `\n   Weight: ${formatGrams(item.grossWeight)} (${item.purityDisplay || item.purity})`
          : "";
        const pricePart = includeMaking
          ? `\n   Making: +${formatINR(item.makingCharges)} | Subtotal: ${formatINR(item.totalBeforeTax)}`
          : `\n   Amount: ${formatINR(item.totalBeforeTax)}`;
        return `${line1}${wtPart}${pricePart}`;
      })
      .join("\n\n");

    const ogText =
      invoiceData.oldGoldExchange && invoiceData.oldGoldExchange.length > 0
        ? `\n\n*OLD GOLD EXCHANGE:* \n` +
          invoiceData.oldGoldExchange
            .map(
              (og) =>
                `• ${og.description} (${formatGrams(og.netWeight)} @ ${og.assessedPurityPercentage}% touch): -${formatINR(og.totalExchangeCredit)}`
            )
            .join("\n") +
          `\nTotal Exchange Credit: -${formatINR(invoiceData.oldGoldTotalCredit)}`
        : "";

    const paymentsText = invoiceData.payments
      .map(
        (p) =>
          `• ${p.method}${p.transactionRef ? ` (${p.transactionRef})` : ""}: ${formatINR(p.amount)}`
      )
      .join("\n");

    const extraLinks = [
      waCfg?.storeMapsLink ? `Directions: ${waCfg.storeMapsLink}` : "",
      waCfg?.googleReviewLink ? `Review Us: ${waCfg.googleReviewLink}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const message =
      (waCfg?.festiveBannerText ? `_${waCfg.festiveBannerText}_\n` : "") +
      `*TAX INVOICE · ${shop.name.toUpperCase()}*\n` +
      `Invoice: *${invoiceData.invoiceNumber}* | Date: ${invoiceData.invoiceDate}\n` +
      `Customer: *${invoiceData.customer.name}* (${invoiceData.customer.phone})\n` +
      `--------------------------------\n` +
      `*PURCHASED ORNAMENTS:*\n` +
      `${itemsText}` +
      `${ogText}\n` +
      `--------------------------------\n` +
      `Items Subtotal: ${formatINR(invoiceData.itemsSubtotal)}\n` +
      (invoiceData.discountTotal > 0 ? `Concession: -${formatINR(invoiceData.discountTotal)}\n` : "") +
      (invoiceData.gstPercentage > 0 ? `GST (3%): +${formatINR(invoiceData.totalGst)}\n` : "") +
      `*GRAND TOTAL: ${formatINR(invoiceData.grandTotal)}*\n` +
      `--------------------------------\n` +
      `*PAYMENT DETAILS:*\n` +
      `${paymentsText}\n` +
      `Total Paid: ${formatINR(invoiceData.totalPaid)}\n` +
      (invoiceData.balanceDue > 0
        ? `*Balance Due: ${formatINR(invoiceData.balanceDue)}*\n`
        : `*Status: FULLY PAID (चुक्ता)*\n`) +
      `--------------------------------\n` +
      `*${shop.name}*\n` +
      `${shop.address}\n` +
      `Phone: ${shop.phone} · GSTIN: ${shop.gstin}\n` +
      (extraLinks ? `${extraLinks}\n` : "") +
      `_Govt Approved BIS Hallmarked Jewellery_`;

    const target = cleanPhone.length === 10 ? "91" + cleanPhone : cleanPhone || "";
    const url = target
      ? `https://wa.me/${target}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank");
  };

  const isProvisional =
    invoiceData.submissionState === "PENDING_SYNC" ||
    invoiceData.invoiceNumber.startsWith("PROV-");

  return (
    <GlassDialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        isProvisional
          ? "Provisional Offline Receipt (Pending Server Sync)"
          : "Official GST Tax Invoice Preview"
      }
      description={
        isProvisional
          ? "Saved securely in offline queue · Official tax invoice number will be assigned automatically upon reconnect"
          : "Customized to your showroom's Bill Studio layout · Ready for A4 or thermal print"
      }
      maxWidth="xl"
    >
      {isProvisional && (
        <div className="mb-3 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/35 text-xs text-amber-300 no-print">
          <strong>Provisional Offline Receipt:</strong> This bill has NOT received an official
          FY tax invoice number yet. Open the Sync Console once online to receive the confirmed
          invoice sequence number.
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-white/[0.08] no-print">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--text-secondary)]">Layout:</span>
          <button
            type="button"
            onClick={() => setPrintLayout("a4")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              printLayout === "a4"
                ? "bg-[#C5A059]/20 border-[#C5A059] text-[#DFC488]"
                : "bg-white/[0.03] border-white/[0.06] text-[var(--text-secondary)] hover:text-white"
            }`}
          >
            A4 Tax Sheet
          </button>
          <button
            type="button"
            onClick={() => setPrintLayout("thermal")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              printLayout === "thermal"
                ? "bg-[#C5A059]/20 border-[#C5A059] text-[#DFC488]"
                : "bg-white/[0.03] border-white/[0.06] text-[var(--text-secondary)] hover:text-white"
            }`}
          >
            80mm Thermal Roll
          </button>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="secondary"
            size="sm"
            onClick={handleShareWhatsApp}
            icon={<MessageCircle size={14} className="text-emerald-400" />}
          >
            Send WhatsApp Bill
          </GlassButton>
          <GlassButton
            variant="primary"
            size="sm"
            onClick={handlePrint}
            icon={<Printer size={14} />}
          >
            Print / Save PDF
          </GlassButton>
        </div>
      </div>

      <CustomizableInvoiceDocument
        invoiceData={invoiceData}
        shop={shop}
        settings={activeSettings}
        printLayout={printLayout}
      />
    </GlassDialog>
  );
};
