"use client";

import React, { useEffect, useState } from "react";
import { MapPin, Phone, ShieldCheck } from "lucide-react";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { ShowroomMasterSettings } from "../../modules/settings/types";
import { buildUpiPaymentUri } from "../../modules/settings/customization";
import { formatINR, formatGrams } from "../../lib/formatters";
import { generateQrSvg } from "../../lib/barcode/code128";
import { ShowroomBrandMark, getFirmMonogram } from "../glass/ShowroomBrandMark";

export interface CustomizableInvoiceDocumentProps {
  invoiceData: FinalizedInvoice;
  shop: {
    name: string;
    address: string;
    phone: string;
    gstin: string;
  };
  settings?: ShowroomMasterSettings;
  printLayout: "a4" | "thermal";
  documentId?: string;
}

export const CustomizableInvoiceDocument: React.FC<CustomizableInvoiceDocumentProps> = ({
  invoiceData,
  shop,
  settings,
  printLayout,
  documentId = "printable-invoice",
}) => {
  const pc = settings?.printConfig;
  const brandLogo = settings?.brandLogoConfig;
  const templateId = pc?.templateId ?? "classic_heritage";
  const headerAlignment = pc?.headerAlignment ?? "split";
  const bilingual = pc?.bilingualMode ?? false;
  const showLogo = pc?.showLogo ?? true;
  const showTagline = pc?.showTagline ?? false;
  const showGstin = pc?.showGstin ?? true;
  const showBis = pc?.showBisLicense ?? false;
  const showHuid = pc?.showHuidHallmark ?? true;
  const showOldGold = pc?.showOldGoldDeductionBreakdown ?? true;
  const showBankDetails = pc?.showBankDetails ?? true;
  const showDeclaration = pc?.showDeclaration ?? true;
  const showWatermark = pc?.showWatermark ?? false;
  const showUpiQr = pc?.showUpiQr ?? true;

  const showCustPhone = pc?.showCustomerPhone ?? true;
  const showCustCity = pc?.showCustomerCity ?? true;
  const showCustGstin = pc?.showCustomerGstin ?? true;

  const showPurityCol = pc?.showPurityColumn ?? true;
  const showGrossCol = pc?.showGrossWeightColumn ?? true;
  const showStoneCol = pc?.showStoneWeightColumn ?? false;
  const showNetCol = pc?.showNetWeightColumn ?? true;
  const showWastageCol = pc?.showWastageColumn ?? false;
  const showRateCol = pc?.showRateColumn ?? true;
  const showMakingCol = pc?.showMakingColumn ?? true;
  const showHsnCol = pc?.showHsnColumn ?? true;

  const customFields = pc?.customFields ?? [];
  const headerCustomFields = customFields.filter((f) => f.placement === "header");
  const customerCustomFields = customFields.filter((f) => f.placement === "customer");
  const footerCustomFields = customFields.filter((f) => f.placement === "footer");

  const accent = brandLogo?.monochromeThermal
    ? "#1C1B18"
    : brandLogo?.accentColor || "#8C6A22";

  const upiVpa = pc?.bankDetails?.upiVpa?.trim() || "";
  const upiPayload =
    showUpiQr && upiVpa
      ? buildUpiPaymentUri(
          upiVpa,
          shop.name,
          invoiceData.balanceDue > 0 ? invoiceData.balanceDue : invoiceData.grandTotal,
          invoiceData.invoiceNumber
        )
      : "";

  const [upiQrSvg, setUpiQrSvg] = useState<string>("");

  useEffect(() => {
    let active = true;
    if (!upiPayload) {
      setUpiQrSvg("");
      return;
    }
    generateQrSvg(upiPayload, 2)
      .then((svg) => {
        if (active) {
          setUpiQrSvg(
            svg.replace(/<\?xml.*?\?>/gi, "").replace(/<!DOCTYPE.*?>/gi, "")
          );
        }
      })
      .catch(() => {
        if (active) setUpiQrSvg("");
      });
    return () => {
      active = false;
    };
  }, [upiPayload]);

  const terms =
    pc?.termsAndConditions && pc.termsAndConditions.length > 0
      ? pc.termsAndConditions
      : [
          "1. All gold jewellery items are sold with official BIS Hallmark certification guaranteeing standard purity.",
          "2. Customer has inspected ornaments, weights, stones, and purity at the electronic scale before payment.",
        ];

  const isThermal = printLayout === "thermal" || templateId === "counter_thermal";
  const isCentered = headerAlignment === "center";

  const isProvisional =
    invoiceData.submissionState === "PENDING_SYNC" ||
    invoiceData.invoiceNumber.startsWith("PROV-");

  const badgeLabel = isProvisional
    ? "PROVISIONAL RECEIPT · NOT A TAX INVOICE"
    : pc?.headerBadgeText?.trim() || "TAX INVOICE";
  const fullBadge = bilingual && !isProvisional ? `${badgeLabel} / कर बीजक` : badgeLabel;

  return (
    <div
      id={documentId}
      className={`relative overflow-hidden bg-white text-[#1C1B18] p-6 sm:p-8 rounded-xl shadow-lg font-sans border print:p-0 print:border-none print:shadow-none ${
        templateId === "modern_minimal" ? "border-zinc-200" : "border-[#E5E0D5]"
      } ${isThermal ? "max-w-[380px] mx-auto text-xs p-4 sm:p-5" : "w-full"}`}
    >
      {/* Faint Crest Watermark */}
      {showWatermark && !isThermal && (
        <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center opacity-[0.045]">
          <div className="text-[110px] font-brand-house font-black tracking-widest uppercase -rotate-12">
            {getFirmMonogram(shop.name)}
          </div>
        </div>
      )}

      {/* Shop Header */}
      <div
        className={`relative pb-4 mb-4 border-b-2 ${
          isCentered
            ? "flex flex-col items-center text-center gap-3"
            : "flex flex-wrap justify-between items-start gap-4"
        }`}
        style={{ borderColor: templateId === "modern_minimal" ? accent : "#1C1B18" }}
      >
        <div className={isCentered ? "flex flex-col items-center" : ""}>
          {showLogo ? (
            <ShowroomBrandMark
              name={shop.name}
              subtitle={
                pc?.customHeaderNote?.trim() ||
                (showTagline ? settings?.tagline : undefined)
              }
              logoConfig={brandLogo}
              variant="invoice"
            />
          ) : (
            <div>
              <h1 className="font-brand-house text-2xl font-extrabold uppercase tracking-[0.06em] text-[#1C1B18]">
                {shop.name}
              </h1>
              {pc?.customHeaderNote && (
                <p className="text-xs font-semibold mt-0.5" style={{ color: accent }}>
                  {pc.customHeaderNote}
                </p>
              )}
            </div>
          )}

          {showTagline && settings?.tagline && showLogo && pc?.customHeaderNote && (
            <p className="text-[11px] italic text-[#666] mt-0.5">{settings.tagline}</p>
          )}

          <div
            className={`text-[11px] text-[#555] mt-1.5 space-y-0.5 ${
              isCentered ? "flex flex-col items-center" : ""
            }`}
          >
            <div className="flex items-center gap-1">
              <MapPin size={11} /> {shop.address}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="flex items-center gap-1">
                <Phone size={11} /> {shop.phone}
              </span>
              {showGstin && shop.gstin && <span>· GSTIN: {shop.gstin}</span>}
              {showBis && settings?.bisLicenseNumber && (
                <span>· BIS: {settings.bisLicenseNumber}</span>
              )}
            </div>
            {headerCustomFields.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-1 text-[10px] text-[#444]">
                {headerCustomFields.map((f) => (
                  <span key={f.id}>
                    <strong>{f.label}:</strong> {f.value}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={isCentered ? "text-center" : "text-right"}>
          <span
            className="inline-block px-2.5 py-1 font-black text-xs uppercase tracking-wider rounded text-[#FAF7F2]"
            style={{ backgroundColor: templateId === "modern_minimal" ? accent : "#1C1B18" }}
          >
            {fullBadge}
          </span>
          <div className="text-xs font-mono font-bold text-[#1C1B18] mt-2">
            {invoiceData.invoiceNumber}
          </div>
          {isProvisional && (
            <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">
              Provisional Ref (Awaiting Server Sync)
            </div>
          )}
          <div className="text-[11px] text-[#666] mt-0.5">
            {bilingual ? "दिनांक / Date: " : "Date: "}
            {invoiceData.invoiceDate}
          </div>
        </div>
      </div>

      {/* Customer & Payment Details */}
      <div
        className={`relative grid ${isThermal ? "grid-cols-1 gap-2" : "grid-cols-2 gap-4"} text-xs mb-5 bg-[#F9F8F6] p-3 rounded-lg border border-[#EDE8DE]`}
      >
        <div>
          <span
            className="font-bold uppercase tracking-wider text-[10px]"
            style={{ color: accent }}
          >
            {bilingual ? "ग्राहक / Billed To:" : "Billed To:"}
          </span>
          <div className="font-bold text-[#1C1B18] text-sm mt-0.5">
            {invoiceData.customer.name}
          </div>
          {showCustPhone && (
            <div className="text-[#666]">{invoiceData.customer.phone}</div>
          )}
          {(showCustCity || showCustGstin) && (
            <div className="text-[10px] text-[#888]">
              {[
                showCustCity ? invoiceData.customer.city : "",
                showCustGstin ? invoiceData.customer.gstin : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          )}
          {customerCustomFields.length > 0 && (
            <div className="mt-1.5 space-y-0.5 text-[10px] text-[#555]">
              {customerCustomFields.map((f) => (
                <div key={f.id}>
                  <span className="font-semibold text-[#1C1B18]">{f.label}:</span> {f.value}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={isThermal ? "text-left" : "text-right"}>
          <span
            className="font-bold uppercase tracking-wider text-[10px]"
            style={{ color: accent }}
          >
            {bilingual ? "भुगतान स्थिति / Payment Status:" : "Payment Status:"}
          </span>
          <div className="font-bold text-emerald-800 text-sm mt-0.5 uppercase">
            {invoiceData.status === "paid" ? "PAID FULL" : "PARTIAL / PENDING"}
          </div>
          <div className="text-[#666]">
            {invoiceData.payments
              .map((p) => `${p.method}: ${formatINR(p.amount)}`)
              .join(", ")}
          </div>
          <div className="text-[10px] text-[#888]">Rate Locked at Billing Counter</div>
        </div>
      </div>

      {/* Items Table with Dynamic Columns */}
      <div className="relative overflow-x-auto">
        <table className="w-full text-left text-xs mb-5 border-collapse">
          <thead>
            <tr className="border-b-2 border-[#1C1B18] text-[10px] uppercase tracking-wider font-bold text-[#1C1B18]">
              <th className="py-2 pr-2">
                {bilingual ? "विवरण / Item" : "Item Description"}
              </th>
              {showPurityCol && <th className="py-2 text-center">Purity</th>}
              {showGrossCol && <th className="py-2 text-right">Gross</th>}
              {showStoneCol && <th className="py-2 text-right">Stone</th>}
              {showNetCol && <th className="py-2 text-right">Net Wt</th>}
              {showWastageCol && <th className="py-2 text-right">Wastage</th>}
              {showRateCol && <th className="py-2 text-right">Rate</th>}
              {showMakingCol && <th className="py-2 text-right">Making</th>}
              <th className="py-2 text-right pl-2">Amount (₹)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EDE8DE]">
            {invoiceData.items.map((item) => (
              <tr key={item.id}>
                <td className="py-2.5 pr-2 font-medium">
                  <div>{item.name}</div>
                  {(showHsnCol || showHuid) && (
                    <div className="text-[10px] text-[#777]">
                      {showHsnCol ? "HSN: 7113" : ""}
                      {showHsnCol && showHuid && item.huid ? " · " : ""}
                      {showHuid && item.huid ? `HUID: ${item.huid}` : ""}
                    </div>
                  )}
                </td>
                {showPurityCol && (
                  <td
                    className="py-2.5 text-center font-bold"
                    style={{ color: accent }}
                  >
                    {item.purityDisplay || item.purity}
                  </td>
                )}
                {showGrossCol && (
                  <td className="py-2.5 text-right font-mono">
                    {formatGrams(item.grossWeight)}
                  </td>
                )}
                {showStoneCol && (
                  <td className="py-2.5 text-right font-mono">
                    {formatGrams(item.stoneWeight || 0)}
                  </td>
                )}
                {showNetCol && (
                  <td className="py-2.5 text-right font-mono font-semibold">
                    {formatGrams(item.netWeight)}
                  </td>
                )}
                {showWastageCol && (
                  <td className="py-2.5 text-right font-mono">
                    {item.wastagePercentage ? `${item.wastagePercentage}%` : "—"}
                  </td>
                )}
                {showRateCol && (
                  <td className="py-2.5 text-right font-mono">
                    {formatINR(item.effectiveRatePerGram)}/g
                  </td>
                )}
                {showMakingCol && (
                  <td className="py-2.5 text-right font-mono">
                    +{formatINR(item.makingCharges)}
                  </td>
                )}
                <td className="py-2.5 text-right pl-2 font-mono font-bold text-[#1C1B18]">
                  {formatINR(item.totalBeforeTax)}
                </td>
              </tr>
            ))}

            {invoiceData.oldGoldExchange &&
              invoiceData.oldGoldExchange.map((og) => (
                <tr key={og.id} className="text-emerald-800 bg-emerald-50/40">
                  <td className="py-2 pr-2 font-medium">
                    <div>Old Gold Exchange: {og.description}</div>
                    <div className="text-[10px] text-emerald-600">
                      Gross: {formatGrams(og.grossWeight)} · Touch:{" "}
                      {og.assessedPurityPercentage}%
                    </div>
                  </td>
                  {showPurityCol && (
                    <td className="py-2 text-center font-semibold text-emerald-700">
                      Exchange
                    </td>
                  )}
                  {showGrossCol && (
                    <td className="py-2 text-right font-mono">
                      {formatGrams(og.grossWeight)}
                    </td>
                  )}
                  {showStoneCol && <td className="py-2 text-right font-mono">—</td>}
                  {showNetCol && (
                    <td className="py-2 text-right font-mono">
                      {formatGrams(og.netWeight)}
                    </td>
                  )}
                  {showWastageCol && <td className="py-2 text-right font-mono">—</td>}
                  {showRateCol && (
                    <td className="py-2 text-right font-mono">24ct Basis</td>
                  )}
                  {showMakingCol && <td className="py-2 text-right font-mono">—</td>}
                  <td className="py-2 text-right pl-2 font-mono font-bold">
                    −{formatINR(og.totalExchangeCredit)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Dedicated Old Gold Exchange Voucher */}
      {showOldGold &&
        invoiceData.oldGoldExchange &&
        invoiceData.oldGoldExchange.length > 0 && (
          <div className="relative mb-5 p-3.5 rounded-lg bg-[#F3F8F5] border border-[#CDE3D5] text-xs space-y-2">
            <div className="flex items-center justify-between pb-1.5 border-b border-[#CDE3D5]">
              <span className="font-bold text-[#1E5631] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <ShieldCheck size={14} /> Old Gold Exchange Voucher (पुराने आभूषण विनिमय वाउचर)
              </span>
              <span className="text-[10px] text-[#2D6A4F] font-medium">
                Adjusted against #{invoiceData.invoiceNumber}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="text-[#2D6A4F] border-b border-[#D8EADB]">
                    <th className="py-1">Scrap Description</th>
                    <th className="py-1 text-right">Gross Wt</th>
                    <th className="py-1 text-right">Deduction</th>
                    <th className="py-1 text-right">Net Wt</th>
                    <th className="py-1 text-center">Touch %</th>
                    <th className="py-1 text-right">Fine (24ct)</th>
                    <th className="py-1 text-right">Credit Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EFE5]">
                  {invoiceData.oldGoldExchange.map((og) => (
                    <tr key={og.id}>
                      <td className="py-1.5 font-medium text-[#1E5631]">
                        {og.description}
                      </td>
                      <td className="py-1.5 text-right font-mono">
                        {formatGrams(og.grossWeight)}
                      </td>
                      <td className="py-1.5 text-right font-mono text-[#888]">
                        −{formatGrams(og.stoneDeduction)}
                      </td>
                      <td className="py-1.5 text-right font-mono font-medium">
                        {formatGrams(og.netWeight)}
                      </td>
                      <td className="py-1.5 text-center font-bold text-[#2D6A4F]">
                        {og.assessedPurityPercentage}%
                      </td>
                      <td className="py-1.5 text-right font-mono font-semibold">
                        {formatGrams(og.fineWeight)}
                      </td>
                      <td className="py-1.5 text-right font-mono font-bold text-[#1E5631]">
                        −{formatINR(og.totalExchangeCredit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      {/* Totals & Payments + UPI QR */}
      <div
        className={`relative grid ${isThermal ? "grid-cols-1 gap-4" : "grid-cols-1 sm:grid-cols-2 gap-6"} pt-3 border-t-2 border-[#1C1B18]`}
      >
        <div className="p-3 rounded-lg bg-[#F9F8F6] border border-[#EDE8DE] text-xs space-y-2">
          <span
            className="font-bold uppercase tracking-wider text-[10px] block"
            style={{ color: accent }}
          >
            Settlement &amp; Bank / UPI Details:
          </span>
          <div className="space-y-1 text-xs">
            {invoiceData.payments?.map((p, idx) => (
              <div key={idx} className="flex justify-between items-center text-[#444]">
                <span>
                  <span className="font-semibold text-[#1C1B18]">{p.method}</span>
                  {p.transactionRef && (
                    <span className="text-[10px] text-[#777] ml-1">
                      ({p.transactionRef})
                    </span>
                  )}
                </span>
                <span className="font-mono font-medium text-[#1C1B18]">
                  {formatINR(p.amount)}
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-[#DDD] space-y-1">
            <div className="flex justify-between text-xs font-semibold text-[#1C1B18]">
              <span>Total Received:</span>
              <span className="font-mono">{formatINR(invoiceData.totalPaid)}</span>
            </div>
            <div className="flex justify-between text-xs font-bold">
              <span>Balance Remaining:</span>
              <span
                className={`font-mono ${
                  invoiceData.balanceDue > 0 ? "text-amber-800" : "text-emerald-800"
                }`}
              >
                {invoiceData.balanceDue > 0
                  ? formatINR(invoiceData.balanceDue)
                  : "₹0 (Fully Paid)"}
              </span>
            </div>
          </div>

          {showBankDetails && pc?.bankDetails?.bankName && (
            <div className="pt-2 border-t border-[#E5E0D5] flex items-center justify-between gap-3">
              <div className="text-[10px] text-[#555] space-y-0.5 min-w-0">
                <div className="font-semibold text-[#1C1B18] truncate">
                  {pc.bankDetails.bankName} · A/C {pc.bankDetails.accountNumber}
                </div>
                <div>
                  IFSC: {pc.bankDetails.ifscCode}
                  {pc.bankDetails.upiVpa ? ` · UPI: ${pc.bankDetails.upiVpa}` : ""}
                </div>
              </div>
              {showUpiQr && upiQrSvg && (
                <div
                  className="w-12 h-12 shrink-0 bg-white p-0.5 border border-[#DDD] rounded [&>svg]:w-full [&>svg]:h-full"
                  title="Scan to Pay via UPI"
                  dangerouslySetInnerHTML={{ __html: upiQrSvg }}
                />
              )}
            </div>
          )}
        </div>

        {/* Right: Financial Totals Summary */}
        <div className="space-y-1.5 text-xs font-mono">
          <div className="flex justify-between text-[#555]">
            <span>{bilingual ? "कुल मूल्य / Items Total:" : "Items Total:"}</span>
            <span>{formatINR(invoiceData.itemsSubtotal)}</span>
          </div>
          {invoiceData.oldGoldTotalCredit > 0 && (
            <div className="flex justify-between text-emerald-800">
              <span>Old Gold Credit:</span>
              <span>−{formatINR(invoiceData.oldGoldTotalCredit)}</span>
            </div>
          )}
          {invoiceData.discountTotal > 0 && (
            <div className="flex justify-between text-emerald-800">
              <span>Concession:</span>
              <span>−{formatINR(invoiceData.discountTotal)}</span>
            </div>
          )}
          {invoiceData.gstPercentage > 0 &&
            ((invoiceData.igstAmount ?? 0) > 0 ? (
              <div className="flex justify-between text-[#555]">
                <span>IGST ({invoiceData.gstPercentage}%):</span>
                <span>{formatINR(invoiceData.igstAmount ?? 0, { decimals: 2 })}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between text-[#555]">
                  <span>CGST (1.5%):</span>
                  <span>{formatINR(invoiceData.cgstAmount, { decimals: 2 })}</span>
                </div>
                <div className="flex justify-between text-[#555]">
                  <span>SGST (1.5%):</span>
                  <span>{formatINR(invoiceData.sgstAmount, { decimals: 2 })}</span>
                </div>
              </>
            ))}
          <div className="flex justify-between text-base font-black text-[#1C1B18] pt-2 border-t border-[#1C1B18]">
            <span>{bilingual ? "कुल देय / Grand Total:" : "Grand Total:"}</span>
            <span>{formatINR(invoiceData.grandTotal)}</span>
          </div>
        </div>
      </div>

      {/* Custom Footer Fields */}
      {footerCustomFields.length > 0 && (
        <div className="relative mt-4 pt-3 border-t border-dashed border-[#DDD] flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-[#444]">
          {footerCustomFields.map((f) => (
            <div key={f.id}>
              <span className="font-semibold text-[#1C1B18]">{f.label}:</span> {f.value}
            </div>
          ))}
        </div>
      )}

      {/* Declarations, Terms & Signature */}
      {showDeclaration && (
        <div className="relative mt-6 pt-4 border-t border-[#DDD] text-[10px] text-[#666] space-y-1">
          <p className="font-semibold text-[#1C1B18]">
            {bilingual ? "नियम व घोषणा / Terms & Declaration:" : "Terms & Declaration:"}
          </p>
          {terms.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          <div className="flex justify-between items-end pt-5">
            <div>
              <p className="font-bold text-[#1C1B18]">
                {pc?.customFooterNote?.trim() || "Thank you for your patronage!"}
              </p>
              <p className="text-[9px] text-[#777]">
                JewelleryOS Verified Digital System · {shop.name}
              </p>
            </div>
            <div className="text-right">
              {pc?.signatureImageDataUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={pc.signatureImageDataUrl}
                  alt="Authorized Signature"
                  className="h-9 max-w-[140px] object-contain ml-auto mb-1"
                />
              ) : (
                <div className="h-8 border-b border-[#888] w-36 mb-1" />
              )}
              <p className="font-bold text-[#1C1B18]">
                {pc?.signatureLabel?.trim() || "Authorized Signatory"}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
