import test from "node:test";
import assert from "node:assert/strict";
import {
  createConsignmentMemo,
  settleLenDenMemo,
  recordLocalWholesalePurchase,
  getSavedMemos,
} from "../src/modules/wholesale/store";
import { encodeMemoNotesWithLenDen, decodeMemoNotesWithLenDen } from "../src/modules/wholesale/types";
import { getSavedStock } from "../src/modules/inventory/store";

test("Wholesale Len-Den: 500g dispatch -> 490g returned + 10g (2 pcs differential wastage) settled", () => {
  const tenantId = `tenant-lenden-test-${Date.now()}`;

  const memo = createConsignmentMemo(
    {
      jewellerPartnerName: "Retailer B Jewellers",
      jewellerPhone: "+91 9829011223",
      jewellerCity: "Jaipur",
      validDays: 7,
      items: [
        {
          name: "22K Assorted Gold Approval Lot",
          category: "Assorted",
          metal: "gold",
          purity: "22K (916)",
          grossWeight: 500,
          netWeight: 500,
          fineWeight: 458.35,
          wholesaleRate: 15000,
          totalValue: 7500000,
        },
      ],
    },
    tenantId
  );

  assert.equal(memo.status, "active_issued");
  assert.equal(memo.totalNetWeight, 500);

  // Settle: 490g returned + 10g sold across 2 pieces with different tunch & wastage
  const settled = settleLenDenMemo(
    memo.id,
    {
      returnedWeight: 490,
      returnedPieces: 48,
      soldLines: [
        {
          itemName: "Gold Ring",
          pieces: 1,
          weight: 4,
          tunchPercent: 91.6,
          wastagePercent: 6.0,
          ratePerGram: 15000,
        },
        {
          itemName: "Gold Chain",
          pieces: 1,
          weight: 6,
          tunchPercent: 75.0,
          wastagePercent: 10.0,
          ratePerGram: 15000,
        },
      ],
      notes: "490g received back cleanly; 10g 2pcs billed at differential wastage",
    },
    tenantId
  );

  assert.ok(settled);
  assert.equal(settled.status, "fully_converted_invoice");

  const returnedWeightSum = settled.items
    .filter((i) => i.status === "returned_to_stock")
    .reduce((s, i) => s + i.netWeight, 0);
  const soldWeightSum = settled.items
    .filter((i) => i.status === "sold_billed")
    .reduce((s, i) => s + i.netWeight, 0);
  const pendingWeightSum = settled.items
    .filter((i) => i.status === "on_memo")
    .reduce((s, i) => s + i.netWeight, 0);

  assert.equal(returnedWeightSum, 490);
  assert.equal(soldWeightSum, 10);
  assert.equal(pendingWeightSum, 0);
  assert.equal(settled.lenDenSettlements?.length, 1);

  const rec = settled.lenDenSettlements![0];
  assert.equal(rec.soldTotalPieces, 2);
  // 4*(91.6+6)/100 = 3.904, 6*(75+10)/100 = 5.100 => total fine 9.004g
  assert.equal(rec.totalFinePayable, 9.004);
  assert.equal(rec.totalBillAmount, Math.round(3.904 * 15000) + Math.round(5.1 * 15000));

  // Verify notes encode/decode round-trip
  const encoded = encodeMemoNotesWithLenDen("Clean memo", settled.lenDenSettlements);
  const decoded = decodeMemoNotesWithLenDen(encoded);
  assert.equal(decoded.notes, "Clean memo");
  assert.equal(decoded.lenDenSettlements?.length, 1);
  assert.equal(decoded.lenDenSettlements?.[0].soldTotalWeight, 10);

  const savedMemos = getSavedMemos(tenantId);
  assert.ok(savedMemos.some((m) => m.id === memo.id && m.status === "fully_converted_invoice"));
});

test("Local Wholesale Purchase: inwarding sold local-jeweller item preserves stock tally without negative drift", () => {
  const tenantId = `tenant-local-pur-test-${Date.now()}`;

  const soldLocalItem = recordLocalWholesalePurchase(
    {
      localJewellerName: "Shree Balaji Jewellers",
      itemName: "22K Antique Ring",
      category: "Rings",
      metal: "gold",
      purity: "22K",
      grossWeight: 8.5,
      netWeight: 8.5,
      pieceCount: 1,
      tunchPercent: 91.6,
      wastagePercent: 5.0,
      ratePerGram: 15000,
      totalCost: 123165,
      alreadySoldToCustomer: true,
    },
    tenantId
  );

  assert.equal(soldLocalItem.status, "sold");
  assert.equal(soldLocalItem.localSourceJeweller, "Shree Balaji Jewellers");

  const stock = getSavedStock(tenantId);
  const matched = stock.find((s) => s.id === soldLocalItem.id);
  assert.ok(matched);
  assert.equal(matched.netWeight, 8.5);
  assert.equal(matched.status, "sold");
});
