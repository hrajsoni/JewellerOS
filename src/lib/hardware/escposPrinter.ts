/**
 * Direct ESC/POS Thermal Receipt Printer Driver for JewelBill
 * Communicates directly with USB/Serial thermal printers (Epson, TVS, NGX, POS-58/80)
 * via WebUSB and WebSerial API without browser print dialogs.
 */

import { FinalizedInvoice } from "@/modules/invoicing/types";

export const ESC_COMMANDS = {
  INIT: [0x1B, 0x40], // ESC @
  ALIGN_LEFT: [0x1B, 0x61, 0x00],
  ALIGN_CENTER: [0x1B, 0x61, 0x01],
  ALIGN_RIGHT: [0x1B, 0x61, 0x02],
  BOLD_ON: [0x1B, 0x45, 0x01],
  BOLD_OFF: [0x1B, 0x45, 0x00],
  DOUBLE_HEIGHT_ON: [0x1B, 0x21, 0x10],
  DOUBLE_WIDTH_ON: [0x1B, 0x21, 0x20],
  DOUBLE_SIZE_ON: [0x1B, 0x21, 0x30],
  NORMAL_TEXT: [0x1B, 0x21, 0x00],
  CUT_FULL: [0x1D, 0x56, 0x41, 0x00], // GS V A 0
  CUT_PARTIAL: [0x1D, 0x56, 0x42, 0x00], // GS V B 0
  DRAWER_KICK: [0x1B, 0x70, 0x00, 0x19, 0xFA], // ESC p 0 25 250 (Cash drawer pulse)
  FEED_LINES: (lines: number) => [0x1B, 0x64, lines],
};

export interface ReceiptPrinterConfig {
  lineWidth?: number; // 32 for 58mm (2-inch), 48 for 80mm (3-inch)
  openCashDrawer?: boolean;
  cutPaper?: boolean;
  printBarcode?: boolean;
}

/**
 * Pads left and right text to fit a fixed character width on thermal printers
 */
export function formatTwoColumn(left: string, right: string, width: number = 42): string {
  const leftTrimmed = left.substring(0, width - right.length - 1);
  const spaces = Math.max(1, width - leftTrimmed.length - right.length);
  return leftTrimmed + " ".repeat(spaces) + right + "\n";
}

/**
 * Builds raw binary ESC/POS buffer for a finalized tax invoice
 */
export function buildEscposReceipt(
  invoice: FinalizedInvoice,
  config: ReceiptPrinterConfig = {}
): Uint8Array {
  const lineWidth = config.lineWidth || 42;
  const buffer: number[] = [];

  const addBytes = (...bytes: number[]) => {
    buffer.push(...bytes);
  };

  const addText = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      buffer.push(code <= 0x7f ? code : 0x20); // ASCII safe
    }
  };

  const addLine = (text: string = "") => {
    addText(text + "\n");
  };

  // 1. Initialize
  addBytes(...ESC_COMMANDS.INIT);

  // Cash drawer kick if enabled
  if (config.openCashDrawer) {
    addBytes(...ESC_COMMANDS.DRAWER_KICK);
  }

  // 2. Header (Centered, bold)
  addBytes(...ESC_COMMANDS.ALIGN_CENTER);
  addBytes(...ESC_COMMANDS.BOLD_ON, ...ESC_COMMANDS.DOUBLE_HEIGHT_ON);
  addLine(invoice.shopSnapshot?.name || "JEWELBILL SHOWROOM");
  addBytes(...ESC_COMMANDS.NORMAL_TEXT);
  addBytes(...ESC_COMMANDS.BOLD_OFF);

  addLine(invoice.shopSnapshot?.address || "Main Sarafa Bazar");
  addLine(`Phone: ${invoice.shopSnapshot?.phone || "9414012345"}`);
  if (invoice.shopSnapshot?.gstin) {
    addLine(`GSTIN: ${invoice.shopSnapshot.gstin}`);
  }
  addLine("-".repeat(lineWidth));

  // 3. Invoice Meta (Left aligned)
  addBytes(...ESC_COMMANDS.ALIGN_LEFT);
  addLine(formatTwoColumn(`INV: ${invoice.invoiceNumber}`, `Date: ${invoice.invoiceDate ? invoice.invoiceDate.substring(0, 10) : new Date().toISOString().substring(0, 10)}`, lineWidth));
  if (invoice.customer?.name) {
    addLine(`Customer: ${invoice.customer.name}`);
    if (invoice.customer.phone) addLine(`Mobile: ${invoice.customer.phone}`);
    if (invoice.customer.gstin) addLine(`Buyer GSTIN: ${invoice.customer.gstin}`);
  }
  addLine("=".repeat(lineWidth));

  // 4. Items Table
  addLine(formatTwoColumn("ITEM / PURITY", "WEIGHT   AMOUNT", lineWidth));
  addLine("-".repeat(lineWidth));

  invoice.items.forEach((item) => {
    const itemName = `${item.name} (${item.purityDisplay || "22K"})`;
    const rightCol = `${item.netWeight.toFixed(3)}g  ${Math.round(item.totalBeforeTax).toLocaleString("en-IN")}`;
    addLine(formatTwoColumn(itemName, rightCol, lineWidth));
  });
  addLine("-".repeat(lineWidth));

  // 5. Totals & Tax
  addLine(formatTwoColumn("Taxable Amount:", `Rs. ${Math.round(invoice.taxableAmount).toLocaleString("en-IN")}`, lineWidth));
  if (invoice.cgstAmount && invoice.sgstAmount) {
    addLine(formatTwoColumn("CGST (1.5%):", `Rs. ${Math.round(invoice.cgstAmount).toLocaleString("en-IN")}`, lineWidth));
    addLine(formatTwoColumn("SGST (1.5%):", `Rs. ${Math.round(invoice.sgstAmount).toLocaleString("en-IN")}`, lineWidth));
  } else if (invoice.igstAmount) {
    addLine(formatTwoColumn("IGST (3.0%):", `Rs. ${Math.round(invoice.igstAmount).toLocaleString("en-IN")}`, lineWidth));
  }

  if (invoice.oldGoldTotalCredit && invoice.oldGoldTotalCredit > 0) {
    addLine(formatTwoColumn("Old Gold Exchange:", `-Rs. ${Math.round(invoice.oldGoldTotalCredit).toLocaleString("en-IN")}`, lineWidth));
  }

  addLine("=".repeat(lineWidth));
  addBytes(...ESC_COMMANDS.BOLD_ON, ...ESC_COMMANDS.DOUBLE_HEIGHT_ON);
  addLine(formatTwoColumn("NET PAYABLE:", `Rs. ${Math.round(invoice.grandTotal).toLocaleString("en-IN")}`, lineWidth));
  addBytes(...ESC_COMMANDS.NORMAL_TEXT, ...ESC_COMMANDS.BOLD_OFF);

  // 6. Payments Breakdown
  if (invoice.payments && invoice.payments.length > 0) {
    addLine("-".repeat(lineWidth));
    invoice.payments.forEach((p) => {
      addLine(formatTwoColumn(`Paid (${p.method}):`, `Rs. ${Math.round(p.amount).toLocaleString("en-IN")}`, lineWidth));
    });
  }

  // 7. Footer
  addLine("-".repeat(lineWidth));
  addBytes(...ESC_COMMANDS.ALIGN_CENTER);
  addLine("Thank You for Visiting! Visit Again.");
  addLine("Gold items hallmarked as per BIS regulations.");
  addBytes(...ESC_COMMANDS.FEED_LINES(3));

  // 8. Cut Paper
  if (config.cutPaper !== false) {
    addBytes(...ESC_COMMANDS.CUT_PARTIAL);
  }

  return new Uint8Array(buffer);
}

/**
 * Sends ESC/POS binary stream to a paired WebUSB thermal printer
 */
export async function printDirectWebUsb(bytes: Uint8Array): Promise<{ success: boolean; error?: string }> {
  if (typeof navigator === "undefined" || !(navigator as any).usb) {
    return { success: false, error: "WebUSB API is not supported in this browser." };
  }

  try {
    const navUsb = (navigator as any).usb;
    const device = await navUsb.requestDevice({ filters: [] });
    await device.open();
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }
    await device.claimInterface(0);

    // Find OUT endpoint for bulk transfer
    const iface = device.configuration.interfaces[0];
    const endpoint = iface.alternate.endpoints.find((e: any) => e.direction === "out");
    if (!endpoint) {
      throw new Error("No bulk output endpoint found on printer device.");
    }

    await device.transferOut(endpoint.endpointNumber, bytes);
    await device.close();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to communicate with USB printer." };
  }
}
