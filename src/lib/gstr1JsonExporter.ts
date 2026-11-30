import { FinalizedInvoice } from "../modules/invoicing/types";

export interface Gstr1HsnItem {
  num: number;
  hsn_sc: string;
  desc: string;
  uqc: "GMS";
  qty: number;
  val: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr1B2csItem {
  sply_ty: "INTRA" | "INTER";
  pos: string;
  typ: "OE";
  rt: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr1B2bCustomer {
  ctin: string;
  inv: Array<{
    inum: string;
    idt: string;
    val: number;
    pos: string;
    rchrg: "N" | "Y";
    inv_typ: "R";
    itms: Array<{
      num: number;
      itm_det: {
        rt: number;
        txval: number;
        iamt: number;
        camt: number;
        samt: number;
        csamt: number;
      };
    }>;
  }>;
}

export interface Gstr1GovtJsonPayload {
  gstin: string;
  fp: string;
  version: "GST3.0.4";
  hash: string;
  b2b: Gstr1B2bCustomer[];
  b2cs: Gstr1B2csItem[];
  hsn: {
    data: Gstr1HsnItem[];
  };
  doc_issue: {
    doc_det: Array<{
      doc_num: number;
      doc_typ: string;
      docs: Array<{
        num: number;
        from: string;
        to: string;
        totnum: number;
        canc: number;
        net_issue: number;
      }>;
    }>;
  };
}

export interface Gstr1ExportOptions {
  startDate?: string;
  endDate?: string;
  showroomGstin?: string;
  stateCode?: string;
}

/**
 * Transforms retail and wholesale finalised invoices into Government GST Offline Tool
 * compliant GSTR-1 schema (HSN 7113 Gold/Silver jewellery) ready for GST Portal upload.
 * Strictly adheres to Indian GSTN specifications:
 * - Proper date filtering (startDate, endDate)
 * - Excludes cancelled invoices from taxable supply while tracking in Table 13 (doc_issue)
 * - Supports inter-state IGST vs intra-state CGST+SGST by Place of Supply (POS)
 */
export function generateGstr1GovtJson(
  invoices: FinalizedInvoice[],
  options?: string | Gstr1ExportOptions,
  legacyStateCode = "08"
): Gstr1GovtJsonPayload {
  const opts: Gstr1ExportOptions =
    typeof options === "string"
      ? { showroomGstin: options, stateCode: legacyStateCode }
      : options || {};

  const showroomGstin = opts.showroomGstin || "08AAAAJ1234F1Z8";
  const showroomStateCode = opts.stateCode || (showroomGstin ? showroomGstin.slice(0, 2) : "08");

  // Date Filtering
  const start = opts.startDate ? new Date(opts.startDate) : null;
  const end = opts.endDate ? new Date(opts.endDate) : null;

  const filteredInvoices = invoices.filter((inv) => {
    const invDate = new Date(inv.invoiceDate || inv.createdAt);
    if (start && invDate < start) return false;
    if (end && invDate > end) return false;
    return true;
  });

  const now = new Date();
  const currentMonth = String(now.getMonth() + 1).padStart(2, "0");
  const currentYear = String(now.getFullYear());
  const fp = `${currentMonth}${currentYear}`;

  let totalGoldGrams = 0;
  let totalSilverGrams = 0;
  let totalGrossValue = 0;
  let totalHsnTxval = 0;
  let totalHsnIamt = 0;
  let totalHsnCamt = 0;
  let totalHsnSamt = 0;

  const b2bMap: Record<string, Gstr1B2bCustomer> = {};
  const b2csMap: Record<string, Gstr1B2csItem> = {};
  let cancelledCount = 0;

  filteredInvoices.forEach((inv) => {
    const isCancelled =
      (inv as any).status === "cancelled" ||
      (inv as any).status === "CANCELLED";
    if (isCancelled) {
      cancelledCount++;
      return; // Exclude cancelled invoices from outward taxable calculations
    }

    const pos =
      (inv as any).placeOfSupply ||
      (inv as any).pos ||
      (inv.customer as any)?.stateCode ||
      (inv.customer as any)?.state?.slice(0, 2) ||
      showroomStateCode;
    const isInterState = pos !== showroomStateCode || Number((inv as any).igstAmount || 0) > 0;
    const sply_ty: "INTRA" | "INTER" = isInterState ? "INTER" : "INTRA";

    const taxable = Number(inv.taxableAmount || 0);
    const cgst = isInterState ? 0 : Number(inv.cgstAmount || (taxable * 0.015));
    const sgst = isInterState ? 0 : Number(inv.sgstAmount || (taxable * 0.015));
    const igst = isInterState ? Number((inv as any).igstAmount || (taxable * 0.03)) : 0;
    const invoiceVal = Number(inv.grandTotal || (taxable + cgst + sgst + igst));

    totalGrossValue += invoiceVal;
    totalHsnTxval += taxable;
    totalHsnIamt += igst;
    totalHsnCamt += cgst;
    totalHsnSamt += sgst;

    inv.items.forEach((item) => {
      if (item.metal === "silver") {
        totalSilverGrams += item.grossWeight || 0;
      } else {
        totalGoldGrams += item.grossWeight || 0;
      }
    });

    const invDateStr = (() => {
      const d = new Date(inv.invoiceDate || inv.createdAt);
      const dd = String(d.getDate()).padStart(2, "0");
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      return `${dd}-${mm}-${d.getFullYear()}`;
    })();

    const invGstin = inv.customer?.gstin?.trim();
    const isB2B = invGstin && invGstin.length === 15 && !invGstin.startsWith("URP");

    if (isB2B) {
      if (!b2bMap[invGstin]) {
        b2bMap[invGstin] = {
          ctin: invGstin,
          inv: [],
        };
      }

      b2bMap[invGstin].inv.push({
        inum: inv.invoiceNumber,
        idt: invDateStr,
        val: Math.round(invoiceVal * 100) / 100,
        pos,
        rchrg: "N",
        inv_typ: "R",
        itms: [
          {
            num: 1,
            itm_det: {
              rt: 3.0,
              txval: Math.round(taxable * 100) / 100,
              iamt: Math.round(igst * 100) / 100,
              camt: Math.round(cgst * 100) / 100,
              samt: Math.round(sgst * 100) / 100,
              csamt: 0,
            },
          },
        ],
      });
    } else {
      const groupKey = `${pos}_${sply_ty}`;
      if (!b2csMap[groupKey]) {
        b2csMap[groupKey] = {
          sply_ty,
          pos,
          typ: "OE",
          rt: 3.0,
          txval: 0,
          iamt: 0,
          camt: 0,
          samt: 0,
          csamt: 0,
        };
      }
      b2csMap[groupKey].txval += taxable;
      b2csMap[groupKey].iamt += igst;
      b2csMap[groupKey].camt += cgst;
      b2csMap[groupKey].samt += sgst;
    }
  });

  const b2bList: Gstr1B2bCustomer[] = Object.values(b2bMap);
  const b2csList: Gstr1B2csItem[] = Object.values(b2csMap).map((b) => ({
    ...b,
    txval: Math.round(b.txval * 100) / 100,
    iamt: Math.round(b.iamt * 100) / 100,
    camt: Math.round(b.camt * 100) / 100,
    samt: Math.round(b.samt * 100) / 100,
  }));

  const totalQuantityGms = Math.round((totalGoldGrams + totalSilverGrams) * 1000) / 1000;

  const hsnData: Gstr1HsnItem[] = [
    {
      num: 1,
      hsn_sc: "711319",
      desc: "Articles of jewellery and parts thereof, of precious metal",
      uqc: "GMS",
      qty: totalQuantityGms,
      val: Math.round(totalGrossValue * 100) / 100,
      txval: Math.round(totalHsnTxval * 100) / 100,
      iamt: Math.round(totalHsnIamt * 100) / 100,
      camt: Math.round(totalHsnCamt * 100) / 100,
      samt: Math.round(totalHsnSamt * 100) / 100,
      csamt: 0,
    },
  ];

  const sortedInvoices = [...filteredInvoices].sort((a, b) =>
    a.invoiceNumber.localeCompare(b.invoiceNumber)
  );

  const totalInvoices = sortedInvoices.length;
  const netIssued = Math.max(0, totalInvoices - cancelledCount);

  const docIssue = {
    doc_det: [
      {
        doc_num: 1,
        doc_typ: "Invoices for outward supply",
        docs: [
          {
            num: 1,
            from: sortedInvoices[0]?.invoiceNumber || "INV-001",
            to: sortedInvoices[sortedInvoices.length - 1]?.invoiceNumber || "INV-001",
            totnum: totalInvoices,
            canc: cancelledCount,
            net_issue: netIssued,
          },
        ],
      },
    ],
  };

  return {
    gstin: showroomGstin,
    fp,
    version: "GST3.0.4",
    hash: `hash_${Date.now().toString(36)}`,
    b2b: b2bList,
    b2cs: b2csList,
    hsn: { data: hsnData },
    doc_issue: docIssue,
  };
}

/**
 * Triggers a browser file download of the GSTR-1 JSON file
 */
export function downloadGstr1JsonFile(
  invoices: FinalizedInvoice[],
  showroomGstin = "08AAAAJ1234F1Z8",
  stateCode = "08"
): void {
  const payload = generateGstr1GovtJson(invoices, { showroomGstin, stateCode });
  const jsonString = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonString], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `GSTR1_${payload.gstin}_${payload.fp}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
