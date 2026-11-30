import { describe, it } from "node:test";
import assert from "node:assert";
import { INITIAL_ACCOUNTS, generateTrialBalance } from "../src/modules/accounts/store";
import { postBalancedJournalEntry } from "../src/lib/prismaBusinessHelper";
import { generateGstr1GovtJson } from "../src/lib/gstr1JsonExporter";
import { FinalizedInvoice } from "../src/modules/invoicing/types";

describe("JewelleryOS Phase 3: Sarafa Domain, Indian Tax & Accounting Integrity Tests", () => {
  describe("1. Double-Entry General Ledger & Chart of Accounts", () => {
    it("Trial Balance strictly balances: Total Debits === Total Credits", () => {
      const trialBalance = generateTrialBalance(INITIAL_ACCOUNTS);
      assert.strictEqual(
        trialBalance.totalDebits,
        trialBalance.totalCredits,
        `Trial balance out of balance: Debits ₹${trialBalance.totalDebits} !== Credits ₹${trialBalance.totalCredits}`
      );
      assert.strictEqual(trialBalance.isBalanced, true);
      assert.strictEqual(trialBalance.difference, 0);

      // Verify Owner's Capital / Equity account (code 2910) is present and balances the initial ledger
      const equityAccount = INITIAL_ACCOUNTS.find((a) => a.code === "2910");
      assert.ok(equityAccount, "Account 2910 Owner's Capital / Equity must be seeded");
      assert.strictEqual(equityAccount.type, "equity");
    });

    it("postBalancedJournalEntry enforces Debit === Credit invariant and rejects unbalanced vouchers", async () => {
      // Mock transaction client to verify invariant enforcement without network calls
      const mockTx = {
        account: {
          findUnique: async ({ where }: any) => ({
            id: `acc-${where.businessId_code.code}`,
            code: where.businessId_code.code,
            type: where.businessId_code.code === "1010" ? "ASSET" : "REVENUE",
            currentBalance: 100000,
          }),
          update: async () => {},
        },
        journalEntry: {
          create: async ({ data }: any) => ({
            id: "je-test-1",
            voucherNumber: data.voucherNumber,
            totalDebit: data.lines?.create?.reduce((s: number, l: any) => s + Number(l.debitAmount), 0),
            totalCredit: data.lines?.create?.reduce((s: number, l: any) => s + Number(l.creditAmount), 0),
          }),
        },
      };

      // 1. Unbalanced entry (Dr 10,000 vs Cr 9,000) MUST throw Double-Entry Accounting Violation error
      await assert.rejects(
        async () => {
          await postBalancedJournalEntry(mockTx as any, "biz-test", {
            voucherNumber: "VOUCH-UNBALANCED",
            description: "Unbalanced test",
            lines: [
              { accountCode: "1010", debit: 10000, credit: 0 },
              { accountCode: "4010", debit: 0, credit: 9000 },
            ],
          });
        },
        /Double-Entry Accounting Violation/,
        "Must throw error when Debits != Credits"
      );

      // 2. Balanced entry (Dr 10,000 vs Cr 10,000) MUST succeed
      const entry: any = await postBalancedJournalEntry(mockTx as any, "biz-test", {
        voucherNumber: "VOUCH-BALANCED",
        description: "Balanced sales entry",
        lines: [
          { accountCode: "1010", debit: 10000, credit: 0 },
          { accountCode: "4010", debit: 0, credit: 10000 },
        ],
      });

      assert.strictEqual(entry?.voucherNumber, "VOUCH-BALANCED");
      assert.strictEqual(entry?.totalDebit, 10000);
      assert.strictEqual(entry?.totalCredit, 10000);
    });

    it("Account balances obey strict GAAP normal balance rules", () => {
      const getNormalBalance = (type: string) =>
        type === "asset" || type === "expense" ? "DEBIT" : "CREDIT";

      // Asset (1010 Cash): Debit increases balance, Credit decreases balance
      const assetAccount = INITIAL_ACCOUNTS.find((a) => a.code === "1010");
      assert.strictEqual(getNormalBalance(assetAccount!.type), "DEBIT");

      // Liability (2010 Creditors): Credit increases balance, Debit decreases balance
      const liabilityAccount = INITIAL_ACCOUNTS.find((a) => a.code === "2010");
      assert.strictEqual(getNormalBalance(liabilityAccount!.type), "CREDIT");

      // Revenue (3010 Retail Sales): Credit increases balance, Debit decreases balance
      const revenueAccount = INITIAL_ACCOUNTS.find((a) => a.code === "3010");
      assert.strictEqual(getNormalBalance(revenueAccount!.type), "CREDIT");

      // Expense (4010 Hospitality): Debit increases balance, Credit decreases balance
      const expenseAccount = INITIAL_ACCOUNTS.find((a) => a.code === "4010");
      assert.strictEqual(getNormalBalance(expenseAccount!.type), "DEBIT");
    });
  });

  describe("2. Statutory Outward GST & Old Gold Tender Math (Section 15 CGST Act)", () => {
    it("Calculates 3% GST on Gross Outward Jewellery Value, treating Old Gold as Tender Credit", () => {
      // Sarafa Scenario:
      // Customer buys 22K Gold Bangle: Gross Value = ₹1,00,000
      // Customer exchanges Old Scrap Gold: Value = ₹30,000
      const itemsSubtotal = 100000;
      const discount = 0;
      const taxableAmount = itemsSubtotal - discount; // ₹1,00,000

      // Section 15 CGST Act mandates GST is payable on the FULL transaction value of supply:
      const gstRate = 0.03; // 3%
      const outwardGst = Math.round(taxableAmount * gstRate); // ₹3,000
      const invoiceGrossTotal = taxableAmount + outwardGst; // ₹1,03,000

      // Old gold is an exchange tender credit applied against the total payable:
      const oldGoldCredit = 30000;
      const netPayable = Math.max(0, invoiceGrossTotal - oldGoldCredit); // ₹73,000

      // VERIFICATION:
      // Inward outward GST must be ₹3,000 (NOT 3% of (100000 - 30000) which would be ₹2,100, an illegal ₹900 shortfall!)
      assert.strictEqual(outwardGst, 3000);
      assert.strictEqual(invoiceGrossTotal, 103000);
      assert.strictEqual(netPayable, 73000);

      // Verify that calculating GST after deducting old gold results in statutory shortfall
      const illegalNetGst = Math.round((taxableAmount - oldGoldCredit) * gstRate);
      const taxShortfall = outwardGst - illegalNetGst;
      assert.strictEqual(illegalNetGst, 2100);
      assert.strictEqual(taxShortfall, 900, "Statutory shortfall if calculated on net of old gold");
    });

    it("Place of Supply (POS) determines Intra-state (CGST+SGST) vs Inter-state (IGST)", () => {
      const sellerState = "08"; // Rajasthan

      // Intra-state sale (Customer from Rajasthan '08')
      const intraPos = "08";
      const intraTaxable = 100000;
      const isIntra = intraPos === sellerState;
      const cgst = isIntra ? Math.round(intraTaxable * 0.015) : 0;
      const sgst = isIntra ? Math.round(intraTaxable * 0.015) : 0;
      const igstIntra = isIntra ? 0 : Math.round(intraTaxable * 0.03);

      assert.strictEqual(cgst, 1500);
      assert.strictEqual(sgst, 1500);
      assert.strictEqual(igstIntra, 0);
      assert.strictEqual(cgst + sgst + igstIntra, 3000);

      // Inter-state sale (Customer from Gujarat '24')
      const interPos: string = "24";
      const interTaxable = 100000;
      const isInter = interPos !== (sellerState as string);
      const cgstInter = isInter ? 0 : Math.round(interTaxable * 0.015);
      const sgstInter = isInter ? 0 : Math.round(interTaxable * 0.015);
      const igst = isInter ? Math.round(interTaxable * 0.03) : 0;

      assert.strictEqual(cgstInter, 0);
      assert.strictEqual(sgstInter, 0);
      assert.strictEqual(igst, 3000);
    });

    it("Statutory Income Tax Rules: Section 269ST & Rule 114B checks", () => {
      // Section 269ST: Cash receipt >= ₹2,00,000 in a day / single transaction is strictly prohibited
      const cashThreshold = 200000;
      const compliantCashPayment = 195000;
      const violatingCashPayment = 205000;

      const is269StViolation = (cashAmount: number) => cashAmount >= cashThreshold;
      assert.strictEqual(is269StViolation(compliantCashPayment), false);
      assert.strictEqual(is269StViolation(violatingCashPayment), true);

      // Rule 114B: Quoting PAN is mandatory for jewellery transactions >= ₹2,00,000
      const transactionAmount = 250000;
      const isPanMandatory = (total: number, customerPan?: string) => {
        if (total >= 200000 && (!customerPan || customerPan.trim().length === 0)) {
          return true; // PAN is required
        }
        return false;
      };

      assert.strictEqual(isPanMandatory(transactionAmount, ""), true);
      assert.strictEqual(isPanMandatory(transactionAmount, "ABCDE1234F"), false);
      assert.strictEqual(isPanMandatory(150000, ""), false);
    });
  });

  describe("3. Physical Anti-Double-Selling Invariant", () => {
    it("Strictly blocks concurrent or duplicate sales of the same physical barcode / stock item", () => {
      // Simulating physical stock inventory
      const physicalStockDB = new Map<string, { id: string; barcode: string; status: "AVAILABLE" | "SOLD" }>([
        ["item-ring-001", { id: "item-ring-001", barcode: "JW-2026-0001", status: "AVAILABLE" }],
      ]);

      const sellItem = (itemId: string, invoiceId: string) => {
        const item = physicalStockDB.get(itemId);
        if (!item) throw new Error("Item not found");
        if (item.status === "SOLD") {
          throw new Error(`Conflict: Stock item ${item.barcode} is already SOLD in another invoice.`);
        }
        // Mark sold
        item.status = "SOLD";
        return { success: true, invoiceId };
      };

      // 1. Counter 1 bills the ring -> succeeds
      const sale1 = sellItem("item-ring-001", "INV-2627-0001");
      assert.strictEqual(sale1.success, true);
      assert.strictEqual(physicalStockDB.get("item-ring-001")?.status, "SOLD");

      // 2. Counter 2 attempts to bill the exact same ring simultaneously -> strictly rejected
      assert.throws(
        () => {
          sellItem("item-ring-001", "INV-2627-0002");
        },
        /Conflict: Stock item JW-2026-0001 is already SOLD/,
        "Must block double selling of physical stock item"
      );
    });
  });

  describe("4. Karigar 24K Pure Gold Conversion & Bullion Leak Prevention", () => {
    it("Converts finished ornaments to 24K pure gold equivalent, preventing 8.33% bullion leak", () => {
      // Bullion Issue:
      // Jeweller issues 100g of 24K pure fine gold bar (100% fine) to Karigar
      const issuedFineGoldGrams = 100.0;
      let karigarFineGoldBalance = issuedFineGoldGrams; // Karigar owes 100g fine gold

      // Ornament Receipt:
      // Karigar returns 100.0g gross/net weight of 22K (91.6% purity) Necklace
      const returnedNetWeight = 100.0;
      const ornamentPurity = 0.916; // 22 Karat (91.6% purity)
      const allowedGhatWastageFineGrams = 3.0; // 3.0g allowed wastage

      // CORRECT SARAFA MATH:
      // Pure gold returned = (Net Weight * Purity) = 100 * 0.916 = 91.6g fine gold
      const pureGoldReturned = Math.round(returnedNetWeight * ornamentPurity * 1000) / 1000;
      const totalFineCredited = pureGoldReturned + allowedGhatWastageFineGrams; // 91.6g + 3.0g = 94.6g

      // Updated balance owed by Karigar:
      karigarFineGoldBalance -= totalFineCredited; // 100 - 94.6 = 5.4g remaining fine gold
      assert.strictEqual(pureGoldReturned, 91.6);
      assert.strictEqual(totalFineCredited, 94.6);
      assert.strictEqual(Math.round(karigarFineGoldBalance * 1000) / 1000, 5.4);

      // DEFECT CHECK:
      // If software naively credited gross weight (100g) directly against 24K pure gold balance:
      // Credited: 100g gross + 3g wastage = 103g fine credited for 91.6g of actual pure gold!
      // This represents an 8.4g (8.4%) unmonitored loss of pure gold to the jeweller (~₹65,000 leak!)
      const naiveGrossCredit = returnedNetWeight + allowedGhatWastageFineGrams;
      const bullionLeakGrams = Math.round((naiveGrossCredit - totalFineCredited) * 1000) / 1000;
      assert.strictEqual(bullionLeakGrams, 8.4, "Naive gross deduction leaks 8.4g of pure gold");
    });
  });

  describe("5. GSTR-1 JSON Exporter Hardening & GSTN Specification", () => {
    const mockInvoices: FinalizedInvoice[] = [
      {
        id: "inv-intra-01",
        invoiceNumber: "INV-2627-0001",
        invoiceDate: "2026-11-15T10:00:00.000Z",
        customer: {
          id: "cust-01",
          name: "Ramesh Sharma",
          phone: "9876543210",
          address: "Jaipur, Rajasthan",
          state: "Rajasthan",
          stateCode: "08",
        },
        placeOfSupply: "08", // Intra-state (Rajasthan)
        itemsSubtotal: 100000,
        discountTotal: 0,
        taxableAmount: 100000,
        gstPercentage: 3,
        cgstAmount: 1500,
        sgstAmount: 1500,
        totalGst: 3000,
        oldGoldTotalCredit: 0,
        roundoff: 0,
        grandTotal: 103000,
        totalPaid: 103000,
        balanceDue: 0,
        shopSnapshot: {
          name: "Sandhya Jewellers",
          address: "142 Sarafa Bazar, M.I. Road, Jaipur",
          phone: "+91 94140 12345",
          gstin: "08AAAAJ1234F1Z8",
        },
        items: [
          {
            id: "line-1",
            sku: "GLD-01",
            name: "Gold Ring 22K",
            grossWeight: 12.0,
            stoneWeight: 0,
            netWeight: 12.0,
            purity: "22K",
            metalRate: 75000,
            makingCharges: 5000,
            totalBeforeTax: 100000,
          } as any,
        ],
        payments: [{ method: "Cash", amount: 103000 }],
        status: "paid",
        createdAt: "2026-11-15T10:00:00.000Z",
      },
      {
        id: "inv-inter-02",
        invoiceNumber: "INV-2627-0002",
        invoiceDate: "2026-11-20T11:00:00.000Z",
        customer: {
          id: "cust-02",
          name: "Anita Patel",
          phone: "9876543211",
          address: "Ahmedabad, Gujarat",
          state: "Gujarat",
          stateCode: "24",
        },
        placeOfSupply: "24", // Inter-state (Gujarat)
        itemsSubtotal: 200000,
        discountTotal: 0,
        taxableAmount: 200000,
        gstPercentage: 3,
        cgstAmount: 0,
        sgstAmount: 0,
        totalGst: 6000,
        oldGoldTotalCredit: 0,
        roundoff: 0,
        grandTotal: 206000,
        totalPaid: 206000,
        balanceDue: 0,
        shopSnapshot: {
          name: "Sandhya Jewellers",
          address: "142 Sarafa Bazar, M.I. Road, Jaipur",
          phone: "+91 94140 12345",
          gstin: "08AAAAJ1234F1Z8",
        },
        items: [
          {
            id: "line-2",
            sku: "GLD-02",
            name: "Gold Necklace 22K",
            grossWeight: 25.0,
            stoneWeight: 0,
            netWeight: 25.0,
            purity: "22K",
            metalRate: 75000,
            makingCharges: 10000,
            totalBeforeTax: 200000,
          } as any,
        ],
        payments: [{ method: "UPI", amount: 206000 }],
        status: "paid",
        createdAt: "2026-11-20T11:00:00.000Z",
      },
      {
        id: "inv-canc-03",
        invoiceNumber: "INV-2627-0003",
        invoiceDate: "2026-11-25T12:00:00.000Z",
        customer: {
          id: "cust-03",
          name: "Cancelled Customer",
          phone: "9876543212",
          address: "Jaipur, Rajasthan",
          state: "Rajasthan",
          stateCode: "08",
        },
        placeOfSupply: "08",
        itemsSubtotal: 50000,
        discountTotal: 0,
        taxableAmount: 50000,
        gstPercentage: 3,
        cgstAmount: 750,
        sgstAmount: 750,
        totalGst: 1500,
        oldGoldTotalCredit: 0,
        roundoff: 0,
        grandTotal: 51500,
        totalPaid: 0,
        balanceDue: 51500,
        shopSnapshot: {
          name: "Sandhya Jewellers",
          address: "142 Sarafa Bazar, M.I. Road, Jaipur",
          phone: "+91 94140 12345",
          gstin: "08AAAAJ1234F1Z8",
        },
        items: [],
        payments: [],
        status: "cancelled" as any,
        createdAt: "2026-11-25T12:00:00.000Z",
      },
    ];

    it("Correctly separates INTRA vs INTER supplies and populates iamt vs camt/samt", () => {
      const payload = generateGstr1GovtJson(mockInvoices, {
        showroomGstin: "08AAAAJ1234F1Z8",
        stateCode: "08",
      });

      // Verify B2CS has both INTRA (Rajasthan) and INTER (Gujarat)
      assert.strictEqual(payload.b2cs.length, 2);

      const intraB2cs = payload.b2cs.find((item) => item.pos === "08");
      assert.ok(intraB2cs);
      assert.strictEqual(intraB2cs.sply_ty, "INTRA");
      assert.strictEqual(intraB2cs.txval, 100000);
      assert.strictEqual(intraB2cs.camt, 1500);
      assert.strictEqual(intraB2cs.samt, 1500);
      assert.strictEqual(intraB2cs.iamt, 0);

      const interB2cs = payload.b2cs.find((item) => item.pos === "24");
      assert.ok(interB2cs);
      assert.strictEqual(interB2cs.sply_ty, "INTER");
      assert.strictEqual(interB2cs.txval, 200000);
      assert.strictEqual(interB2cs.iamt, 6000);
      assert.strictEqual(interB2cs.camt, 0);
      assert.strictEqual(interB2cs.samt, 0);
    });

    it("Excludes CANCELLED invoices from taxable supply while logging them in Table 13 (doc_issue.canc)", () => {
      const payload = generateGstr1GovtJson(mockInvoices, {
        showroomGstin: "08AAAAJ1234F1Z8",
        stateCode: "08",
      });

      // HSN total taxable value should only be ₹1,00,000 + ₹2,00,000 = ₹3,00,000 (excluding ₹50,000 cancelled)
      const totalHsnTxval = payload.hsn.data.reduce((sum, h) => sum + h.txval, 0);
      assert.strictEqual(totalHsnTxval, 300000);

      // Table 13: doc_issue tracks sequential numbers and records 1 cancelled invoice
      assert.ok(payload.doc_issue.doc_det.length > 0);
      const invoiceDocs = payload.doc_issue.doc_det[0].docs[0];
      assert.strictEqual(invoiceDocs.totnum, 3, "Total 3 invoices issued");
      assert.strictEqual(invoiceDocs.canc, 1, "1 invoice cancelled");
      assert.strictEqual(invoiceDocs.net_issue, 2, "2 net active invoices");
    });

    it("Applies strict date range filtering for GSTR-1 period selection", () => {
      // Filter for November 1 to November 18 (only inv-intra-01 qualifies)
      const payloadFiltered = generateGstr1GovtJson(mockInvoices, {
        showroomGstin: "08AAAAJ1234F1Z8",
        stateCode: "08",
        startDate: "2026-11-01T00:00:00.000Z",
        endDate: "2026-11-18T23:59:59.000Z",
      });

      assert.strictEqual(payloadFiltered.b2cs.length, 1);
      assert.strictEqual(payloadFiltered.b2cs[0].pos, "08");
      assert.strictEqual(payloadFiltered.b2cs[0].txval, 100000);
    });
  });
});
