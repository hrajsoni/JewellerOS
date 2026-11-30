/**
 * TSPL / ZPL Hardware Driver for Jewellery Barcode Tag Printing
 * Compatible with TSC TE244, Citizen CL-S621, Godex G500, Zebra GK420t.
 * Formats rattail/dumbbell jewellery butterfly tags with millimeter precision.
 */

export interface JewelleryTagData {
  shopName?: string;
  itemCode: string; // Barcode number
  title: string;
  purity: string; // "22K916", "18K750", etc.
  grossWeight: number; // in grams
  netWeight: number;   // in grams
  stoneWeight?: number; // in grams
  huid?: string; // 6-digit BIS Hallmarking Unique ID
  mrp?: number;
}

export interface TagDimensions {
  widthMm: number;  // e.g., 50mm
  heightMm: number; // e.g., 12mm
  gapMm: number;    // e.g., 2mm
}

/**
 * Builds TSPL (TSC Printer Language) command script for a single or 2-across jewellery tag
 */
export function buildTsplJewelleryTag(
  data: JewelleryTagData,
  dimensions: TagDimensions = { widthMm: 50, heightMm: 14, gapMm: 2 }
): string {
  const shop = (data.shopName || "JEWELBILL").substring(0, 12).toUpperCase();
  const purity = (data.purity || "22K916").toUpperCase();
  const gwStr = `G:${data.grossWeight.toFixed(3)}g`;
  const nwStr = `N:${data.netWeight.toFixed(3)}g`;
  const huidStr = data.huid ? `HUID:${data.huid.toUpperCase()}` : "";
  const barcode = data.itemCode;

  // Convert mm to printer dots (at 203 DPI: 1mm = 8 dots)
  const dotsPerMm = 8;
  const widthDots = dimensions.widthMm * dotsPerMm;
  const heightDots = dimensions.heightMm * dotsPerMm;

  const commands: string[] = [
    `SIZE ${dimensions.widthMm} mm, ${dimensions.heightMm} mm`,
    `GAP ${dimensions.gapMm} mm, 0 mm`,
    `DIRECTION 1`,
    `CLS`,
    // Left Wing: Shop name & Purity
    `TEXT 16,12,"1",0,1,1,"${shop}"`,
    `TEXT 16,36,"2",0,1,1,"${purity}"`,
    // Right Wing: Weights & HUID
    `TEXT 200,12,"1",0,1,1,"${gwStr}"`,
    `TEXT 200,34,"1",0,1,1,"${nwStr}"`,
  ];

  if (huidStr) {
    commands.push(`TEXT 200,56,"1",0,1,1,"${huidStr}"`);
  }

  // Tail / Lower Area: Code 128 Barcode
  // BARCODE X, Y, "128", height, human_readable(0/1/2), rotation, narrow, wide, "data"
  commands.push(`BARCODE 16,68,"128",26,1,0,1,2,"${barcode}"`);
  commands.push(`PRINT 1,1`);
  commands.push("");

  return commands.join("\r\n");
}

/**
 * Direct WebSerial transmission for TSC / Zebra USB-to-Serial barcode printers
 */
export async function sendTsplToSerial(tsplScript: string, baudRate: number = 9600): Promise<{ success: boolean; error?: string }> {
  if (typeof navigator === "undefined" || !(navigator as any).serial) {
    return { success: false, error: "WebSerial API is not supported in this browser." };
  }

  try {
    const navSerial = (navigator as any).serial;
    const port = await navSerial.requestPort();
    await port.open({ baudRate });

    const encoder = new TextEncoder();
    const writer = port.writable.getWriter();
    await writer.write(encoder.encode(tsplScript));
    writer.releaseLock();
    await port.close();

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to communicate with serial barcode printer." };
  }
}
