import { describe, it, beforeEach } from "node:test";
import assert from "node:assert";
import {
  isEInvoiceMandatory,
  buildEInvoicePayload,
  computeIrnHash,
  generateEInvoice,
  SARAFA_HSN_CODES,
  formatToEInvoiceDate,
} from "../src/lib/einvoicing/service";
import {
  buildEscposReceipt,
  formatTwoColumn,
  ESC_COMMANDS,
} from "../src/lib/hardware/escposPrinter";
import {
  buildTsplJewelleryTag,
  JewelleryTagData,
} from "../src/lib/hardware/tsplPrinter";
import {
  acquireItemCartLock,
  releaseItemCartLock,
  getItemLockStatus,
  clearAllCartLocks,
} from "../src/lib/locking/lockService";
import { trackExecutionTime } from "../src/lib/observability/telemetry";
import { FinalizedInvoice } from "../src/modules/invoicing/types";

// Mock B2B jewellery invoice
const mockB2bInvoice: FinalizedInvoice = {
  id: "inv_test_101",
  invoiceNumber: "INV-2026-0042",
  invoiceDate: "2026-12-01T10:30:00.000Z",
  createdAt: "2026-12-01T10:30:00.000Z",
  customer: {
    id: "cust_99",
    name: "Mangal Fashions Pvt Ltd",
    phone: "9829012345",
    gstin: "08AABCM1234F1Z1", // Valid Rajasthan GSTIN
    state: "Rajasthan",
    stateCode: "08",
  },
  items: [
    {
      id: "item_1",
      name: "22K Traditional Bridal Necklace",
      metal: "gold",
      purity: "22K",
      purityDisplay: "22K (916)",
      grossWeight: 45.5,
      stoneWeight: 0.5,
      netWeight: 45.0,
      metalRate: 7200,
      effectiveRatePerGram: 7200,
      metalValue: 324000,
      makingType: "per_gram",
      makingRate: 450,
      makingCharges: 20250,
      stoneValue: 1500,
      discount: 2000,
      totalBeforeTax: 343750,
      fineWeight: 41.22,
      fineGoldValue24k: 329760,
      wastagePercentage: 0,
    },
  ],
  itemsSubtotal: 345750,
  oldGoldTotalCredit: 0,
  discountTotal: 2000,
  taxableAmount: 343750,
  gstPercentage: 3.0,
  cgstAmount: 5156.25,
  sgstAmount: 5156.25,
  totalGst: 10312.5,
  invoiceGrossTotal: 354062.5,
  placeOfSupply: "08",
  roundoff: 0.5,
  grandTotal: 354063,
  payments: [{ method: "Bank Transfer", amount: 354063, transactionRef: "RTGS998811" }],
  totalPaid: 354063,
  balanceDue: 0,
  status: "paid",
  shopSnapshot: {
    name: "JewelBill Flagship",
    address: "Johari Bazar, Jaipur",
    phone: "9414012345",
    gstin: "08AAAAA0000A1Z5",
  },
};

// Mock B2C retail invoice
const mockB2cInvoice: FinalizedInvoice = {
  ...mockB2bInvoice,
  customer: {
    id: "cust_retail_1",
    name: "Aarav Sharma",
    phone: "9414099999",
    // No GSTIN
  },
};

describe("Phase 5: Enterprise Features & Hardware Drivers Test Suite", () => {
  describe("1. NIC / IRP E-Invoicing Engine", () => {
    it("evaluates statutory E-Invoice applicability correctly", () => {
      // B2B with turnover >= 5 Cr is mandatory
      assert.strictEqual(isEInvoiceMandatory(mockB2bInvoice, 5), true);
      assert.strictEqual(isEInvoiceMandatory(mockB2bInvoice, 10), true);

      // B2C retail sale is NOT mandatory under Rule 48(4)
      assert.strictEqual(isEInvoiceMandatory(mockB2cInvoice, 10), false);
    });

    it("builds compliant INV-01 payload with correct Sarafa HSN and tax breakup", () => {
      const payload = buildEInvoicePayload(mockB2bInvoice);

      assert.strictEqual(payload.Version, "1.1");
      assert.strictEqual(payload.DocDtls.No, "INV-2026-0042");
      assert.strictEqual(payload.DocDtls.Dt, "01/12/2026");
      assert.strictEqual(payload.SellerDtls.Gstin, "08AAAAA0000A1Z5");
      assert.strictEqual(payload.BuyerDtls.Gstin, "08AABCM1234F1Z1");

      // Verify item details & HSN
      assert.strictEqual(payload.ItemList.length, 1);
      const item = payload.ItemList[0];
      assert.strictEqual(item.HsnCd, SARAFA_HSN_CODES.GOLD_JEWELLERY); // 711319
      assert.strictEqual(item.AssAmt, 343750);
      assert.strictEqual(item.GstRt, 3.0);
      assert.strictEqual(item.CgstAmt, 5156.25);
      assert.strictEqual(item.SgstAmt, 5156.25);

      // Verify rounded total
      assert.strictEqual(payload.ValDtls.TotInvVal, 354063);
    });

    it("computes deterministic 64-char SHA-256 IRN hash", () => {
      const irn = computeIrnHash("08AAAAA0000A1Z5", "INV", "INV-2026-0042", "01/12/2026");
      assert.strictEqual(typeof irn, "string");
      assert.strictEqual(irn.length, 64);
      assert.match(irn, /^[a-f0-9]{64}$/);

      // Identical inputs produce identical hash
      const irn2 = computeIrnHash("08AAAAA0000A1Z5", "INV", "INV-2026-0042", "01/12/2026");
      assert.strictEqual(irn, irn2);
    });

    it("generates e-invoice with signed QR code for valid B2B invoice", async () => {
      const result = await generateEInvoice(mockB2bInvoice);
      assert.strictEqual(result.success, true);
      assert.strictEqual(result.status, "GENERATED");
      assert.ok(result.irn && result.irn.length === 64);
      assert.ok(result.ackNo && result.ackNo.length >= 10);
      assert.ok(result.signedQrCode && result.signedQrCode.includes("."));
    });

    it("rejects e-invoice generation for retail consumer without buyer GSTIN", async () => {
      const result = await generateEInvoice(mockB2cInvoice);
      assert.strictEqual(result.success, false);
      assert.strictEqual(result.status, "NOT_APPLICABLE");
    });
  });

  describe("2. Direct ESC/POS Hardware Receipt Printing", () => {
    it("formats two-column thermal line with exact width padding", () => {
      const line = formatTwoColumn("Taxable Total:", "Rs. 50,000", 32);
      assert.strictEqual(line.endsWith("\n"), true);
      assert.strictEqual(line.replace("\n", "").length, 32);
      assert.ok(line.startsWith("Taxable Total:"));
      assert.ok(line.includes("Rs. 50,000"));
    });

    it("builds valid binary ESC/POS buffer with init, drawer kick, and paper cut commands", () => {
      const bytes = buildEscposReceipt(mockB2bInvoice, { openCashDrawer: true, cutPaper: true });
      assert.ok(bytes instanceof Uint8Array);
      assert.ok(bytes.length > 100);

      // Verify ESC @ (0x1B, 0x40) initialization
      assert.strictEqual(bytes[0], 0x1B);
      assert.strictEqual(bytes[1], 0x40);

      // Verify presence of partial cut command (0x1D, 0x56, 0x42, 0x00)
      const lastFour = Array.from(bytes.slice(-4));
      assert.deepStrictEqual(lastFour, [0x1D, 0x56, 0x42, 0x00]);
    });
  });

  describe("3. TSPL Barcode Tag Printing for TSC / Zebra", () => {
    it("generates millimetric TSPL script with HUID, purity, weights, and Code128", () => {
      const tagData: JewelleryTagData = {
        shopName: "JEWELBILL",
        itemCode: "8909160042",
        title: "22K Gold Bangles",
        purity: "22K916",
        grossWeight: 24.5,
        netWeight: 24.1,
        huid: "XY9876",
      };

      const tspl = buildTsplJewelleryTag(tagData);
      assert.ok(tspl.includes("SIZE 50 mm, 14 mm"));
      assert.ok(tspl.includes("DIRECTION 1"));
      assert.ok(tspl.includes("JEWELBILL"));
      assert.ok(tspl.includes("22K916"));
      assert.ok(tspl.includes("G:24.500g"));
      assert.ok(tspl.includes("N:24.100g"));
      assert.ok(tspl.includes("HUID:XY9876"));
      assert.ok(tspl.includes('BARCODE 16,68,"128",26,1,0,1,2,"8909160042"'));
      assert.ok(tspl.includes("PRINT 1,1"));
    });
  });

  describe("4. Distributed Cart Lock Service", () => {
    beforeEach(() => {
      clearAllCartLocks();
    });

    it("acquires cart lock and prevents another counter from scanning the same barcode", async () => {
      const businessId = "biz_sarafa_1";
      const barcode = "8909160001";

      // Counter 1 acquires lock
      const lock1 = await acquireItemCartLock(businessId, barcode, "Counter 1", {
        staffName: "Pooja",
        ttlSeconds: 300,
      });
      assert.strictEqual(lock1.success, true);
      assert.strictEqual(lock1.lock?.counterId, "Counter 1");

      // Check lock status
      const status = getItemLockStatus(businessId, barcode);
      assert.strictEqual(status.isLocked, true);
      assert.strictEqual(status.lock?.counterId, "Counter 1");

      // Counter 2 attempts to acquire lock on the SAME item -> must be rejected
      const lock2 = await acquireItemCartLock(businessId, barcode, "Counter 2", {
        staffName: "Rahul",
      });
      assert.strictEqual(lock2.success, false);
      assert.strictEqual(lock2.conflictHolder?.counterId, "Counter 1");
      assert.strictEqual(lock2.conflictHolder?.staffName, "Pooja");
      assert.ok(lock2.message.includes("reserved by Counter 'Counter 1'"));

      // Counter 1 releases lock
      const release = await releaseItemCartLock(businessId, barcode, "Counter 1");
      assert.strictEqual(release.success, true);
      assert.strictEqual(release.released, true);

      // Now Counter 2 can acquire lock successfully
      const lock3 = await acquireItemCartLock(businessId, barcode, "Counter 2", {
        staffName: "Rahul",
      });
      assert.strictEqual(lock3.success, true);
      assert.strictEqual(lock3.lock?.counterId, "Counter 2");
    });

    it("auto-expires stale lock after TTL elapsed", async () => {
      const businessId = "biz_sarafa_1";
      const barcode = "8909160099";

      // Acquire lock with 1-second TTL
      await acquireItemCartLock(businessId, barcode, "Counter 1", { ttlSeconds: -1 }); // already expired

      // Status check should report expired/unlocked
      const status = getItemLockStatus(businessId, barcode);
      assert.strictEqual(status.isLocked, false);
    });
  });

  describe("5. Enterprise Observability & Telemetry", () => {
    it("measures execution time of async operations", async () => {
      let executed = false;
      const res = await trackExecutionTime("test_db_query", async () => {
        executed = true;
        return { count: 42 };
      });

      assert.strictEqual(executed, true);
      assert.strictEqual(res.count, 42);
    });
  });
});
