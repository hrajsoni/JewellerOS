import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  confirmReconciliationMatchInTx,
  importBankStatementCsvInTx,
  parseBankStatementCsv,
  recordBankFeeOrDisputeInTx,
} from "../src/lib/accounting/bankReconciliationService";
import {
  createApprovalRequestInTx,
  decideApprovalRequestInTx,
  evaluateApprovalRequirementInTx,
  upsertApprovalPolicyInTx,
} from "../src/lib/approvals/approvalService";
import { computeOwnerExceptionsInTx } from "../src/lib/reports/ownerExceptionsService";

function createPhase6MockTx(seed?: {
  payments?: any[];
  servicePayments?: any[];
  supplierPayments?: any[];
}) {
  let seq = 1;
  const statementLines: any[] = [];
  const matches: any[] = [];
  const approvalPolicies: any[] = [];
  const approvalRequests: any[] = [];
  const auditLogs: any[] = [];
  const journals: any[] = [];
  const accounts = [
    { id: "acc-1020", businessId: "biz-1", code: "1020", name: "Bank", type: "ASSET", currentBalance: 50000 },
    { id: "acc-1030", businessId: "biz-1", code: "1030", name: "UPI", type: "ASSET", currentBalance: 20000 },
    { id: "acc-4040", businessId: "biz-1", code: "4040", name: "Utilities & Bank Fees", type: "EXPENSE", currentBalance: 0 },
  ];

  const payments = seed?.payments || [];
  const servicePayments = seed?.servicePayments || [];
  const supplierPayments = seed?.supplierPayments || [];

  const tx: any = {
    payment: {
      findMany: async () => payments,
      findFirst: async ({ where }: any) => payments.find((p) => p.id === where.id) || null,
    },
    servicePayment: {
      findMany: async () => servicePayments,
      findFirst: async ({ where }: any) => servicePayments.find((p) => p.id === where.id) || null,
    },
    supplierPayment: {
      findMany: async () => supplierPayments,
      findFirst: async ({ where }: any) => supplierPayments.find((p) => p.id === where.id) || null,
    },
    bankStatementLine: {
      findUnique: async ({ where }: any) =>
        statementLines.find(
          (l) =>
            l.businessId === where.businessId_fingerprint.businessId &&
            l.fingerprint === where.businessId_fingerprint.fingerprint
        ) || null,
      findFirst: async ({ where }: any) =>
        statementLines.find((l) => l.id === where.id && l.businessId === where.businessId) || null,
      findMany: async ({ where }: any) =>
        statementLines.filter((l) => {
          if (where.businessId && l.businessId !== where.businessId) return false;
          if (where.status?.in && !where.status.in.includes(l.status)) return false;
          if (where.id?.in && !where.id.in.includes(l.id)) return false;
          return true;
        }),
      create: async ({ data }: any) => {
        const row = { id: `bsl-${seq++}`, ...data };
        statementLines.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = statementLines.findIndex((l) => l.id === where.id);
        statementLines[idx] = { ...statementLines[idx], ...data };
        return {
          ...statementLines[idx],
          matches: matches.filter((m) => m.statementLineId === where.id),
        };
      },
    },
    bankReconciliationMatch: {
      findMany: async ({ where }: any) =>
        matches.filter((m) => !where.businessId || m.businessId === where.businessId),
      create: async ({ data }: any) => {
        const row = { id: `brm-${seq++}`, ...data };
        matches.push(row);
        return row;
      },
    },
    approvalPolicy: {
      findMany: async ({ where }: any) =>
        approvalPolicies.filter((p) => p.businessId === where.businessId),
      upsert: async ({ where, update, create }: any) => {
        const idx = approvalPolicies.findIndex(
          (p) =>
            p.businessId === where.businessId_actionType.businessId &&
            p.actionType === where.businessId_actionType.actionType
        );
        if (idx >= 0) {
          approvalPolicies[idx] = { ...approvalPolicies[idx], ...update };
          return approvalPolicies[idx];
        }
        const row = { id: `pol-${seq++}`, ...create };
        approvalPolicies.push(row);
        return row;
      },
    },
    approvalRequest: {
      findFirst: async ({ where }: any) =>
        approvalRequests.find((r) => {
          if (where.businessId && r.businessId !== where.businessId) return false;
          if (where.id && r.id !== where.id) return false;
          if (where.idempotencyKey && r.idempotencyKey !== where.idempotencyKey) return false;
          return true;
        }) || null,
      findMany: async ({ where }: any) =>
        approvalRequests.filter((r) => {
          if (where.businessId && r.businessId !== where.businessId) return false;
          if (where.status && r.status !== where.status) return false;
          return true;
        }),
      create: async ({ data }: any) => {
        const row = { id: `apr-${seq++}`, ...data };
        approvalRequests.push(row);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (let i = 0; i < approvalRequests.length; i++) {
          const r = approvalRequests[i];
          if (
            r.id === where.id &&
            r.businessId === where.businessId &&
            r.status === where.status
          ) {
            approvalRequests[i] = { ...r, ...data };
            count++;
          }
        }
        return { count };
      },
      update: async ({ where, data }: any) => {
        const idx = approvalRequests.findIndex((r) => r.id === where.id);
        approvalRequests[idx] = { ...approvalRequests[idx], ...data };
        return approvalRequests[idx];
      },
    },
    businessSequence: {
      upsert: async ({ create }: any) => ({
        prefix: create.prefix,
        lastNumber: seq++,
      }),
    },
    account: {
      findMany: async ({ where }: any) =>
        accounts.filter((a) => a.businessId === where.businessId),
      update: async ({ where, data }: any) => {
        const idx = accounts.findIndex((a) => a.id === where.id);
        if (data.currentBalance?.increment !== undefined) {
          accounts[idx].currentBalance += Number(data.currentBalance.increment);
        } else if (data.currentBalance?.decrement !== undefined) {
          accounts[idx].currentBalance -= Number(data.currentBalance.decrement);
        }
        return accounts[idx];
      },
    },
    journalEntry: {
      findUnique: async () => null,
      findFirst: async () => null,
      create: async ({ data }: any) => {
        const row = { id: `jv-${seq++}`, ...data };
        journals.push(row);
        return row;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: `al-${seq++}`, ...data };
        auditLogs.push(row);
        return row;
      },
    },
    __inspect: () => ({ statementLines, matches, approvalPolicies, approvalRequests, auditLogs, journals }),
  };

  return tx;
}

describe("Phase 6A: Bank & UPI Reconciliation", () => {
  it("parses CSV, prevents duplicate imports, auto-matches exact UTR, flags ambiguous same-amount entries, supports partial settlements, and blocks unauthorized adjustments", async () => {
    const csv = [
      "Date,Narration,Ref No,Credit,Debit",
      "23/12/2026,UPI/CR/435891002211/CUSTOMER ANANYA,435891002211,45000,",
      "23/12/2026,NEFT SAME AMOUNT TRANSFER A,,25000,",
      "23/12/2026,CARD SETTLEMENT NET OF MDR,SETTLE9901,98000,",
    ].join("\n");

    const parsed = parseBankStatementCsv(csv);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].referenceNumber, "435891002211");

    const tx = createPhase6MockTx({
      payments: [
        {
          id: "pay-1",
          method: "UPI",
          amount: 45000,
          paymentDate: new Date("2026-12-23T10:00:00Z"),
          referenceNo: "435891002211",
          invoice: { invoiceNumber: "INV-001", customerName: "Ananya" },
        },
        {
          id: "pay-2a",
          method: "BANK_TRANSFER",
          amount: 25000,
          paymentDate: new Date("2026-12-23T11:00:00Z"),
          referenceNo: null,
          invoice: { invoiceNumber: "INV-002A", customerName: "Rohit" },
        },
        {
          id: "pay-2b",
          method: "BANK_TRANSFER",
          amount: 25000,
          paymentDate: new Date("2026-12-23T12:00:00Z"),
          referenceNo: null,
          invoice: { invoiceNumber: "INV-002B", customerName: "Meena" },
        },
        {
          id: "pay-card-1",
          method: "CARD",
          amount: 100000,
          paymentDate: new Date("2026-12-23T13:00:00Z"),
          referenceNo: "POS9901",
          invoice: { invoiceNumber: "INV-003", customerName: "Kavita" },
        },
      ],
    });

    const imp1 = await importBankStatementCsvInTx(tx, {
      businessId: "biz-1",
      accountCode: "1020",
      csvText: csv,
      importedById: "user-acc-1",
    });
    assert.equal(imp1.insertedCount, 3);
    assert.equal(imp1.skippedDuplicateCount, 0);
    assert.equal(imp1.autoMatchSummary.matchedCount, 1);
    assert.equal(imp1.autoMatchSummary.ambiguousCount, 1);

    // Re-importing same CSV skips all 3 duplicates idempotently!
    const imp2 = await importBankStatementCsvInTx(tx, {
      businessId: "biz-1",
      accountCode: "1020",
      csvText: csv,
    });
    assert.equal(imp2.insertedCount, 0);
    assert.equal(imp2.skippedDuplicateCount, 3);

    // Partial match (₹90,000 + ₹8,000 -> MATCHED)
    const cardLine = tx.__inspect().statementLines.find((l: any) => l.referenceNumber === "SETTLE9901");
    const p1 = await confirmReconciliationMatchInTx(tx, {
      businessId: "biz-1",
      statementLineId: cardLine.id,
      targetType: "INVOICE_PAYMENT",
      targetId: "pay-card-1",
      matchedAmount: 90000,
      matchedById: "user-acc-1",
    });
    assert.equal(p1.line.status, "PARTIAL");

    // Unauthorized SALESPERSON cannot dispute or post fee adjustment
    await assert.rejects(
      () =>
        recordBankFeeOrDisputeInTx(tx, {
          businessId: "biz-1",
          statementLineId: cardLine.id,
          action: "bank_fee_adjustment",
          feeAmount: 8000,
          actorRole: "SALESPERSON",
          notes: "Unauthorized fee",
        }),
      /Forbidden/i
    );

    const feeDone = await recordBankFeeOrDisputeInTx(tx, {
      businessId: "biz-1",
      statementLineId: cardLine.id,
      action: "bank_fee_adjustment",
      feeAmount: 8000,
      actorId: "user-acc-1",
      actorRole: "ACCOUNTANT",
      notes: "MDR Settlement Fee",
    });
    assert.equal(feeDone.status, "MATCHED");
    assert.equal(tx.__inspect().journals.length, 1);
  });
});

describe("Phase 6B & 6C: Configurable Approval Workflows & Owner Exceptions", () => {
  it("enforces threshold policies, separation of duties, unauthorized rejection, and single atomic execution under duplicate approvals", async () => {
    const tx = createPhase6MockTx();

    // Non-owner cannot change approval thresholds
    await assert.rejects(
      () =>
        upsertApprovalPolicyInTx(tx, {
          businessId: "biz-1",
          actorRole: "MANAGER",
          actionType: "LARGE_DISCOUNT",
          isEnabled: true,
          thresholdValue: 2000,
        }),
      /Owner\/Admin required/i
    );

    await upsertApprovalPolicyInTx(tx, {
      businessId: "biz-1",
      actorRole: "OWNER",
      actionType: "LARGE_DISCOUNT",
      isEnabled: true,
      thresholdValue: 3000,
      requireDualApproval: false,
      approverRoles: ["OWNER", "MANAGER"],
    });

    const checkBelow = await evaluateApprovalRequirementInTx(tx, {
      businessId: "biz-1",
      actionType: "LARGE_DISCOUNT",
      value: 2000,
      actorRole: "SALESPERSON",
    });
    assert.equal(checkBelow.requiresApproval, false);

    const checkAbove = await evaluateApprovalRequirementInTx(tx, {
      businessId: "biz-1",
      actionType: "LARGE_DISCOUNT",
      value: 5500,
      actorRole: "SALESPERSON",
    });
    assert.equal(checkAbove.requiresApproval, true);

    const { request } = await createApprovalRequestInTx(tx, {
      businessId: "biz-1",
      actionType: "LARGE_DISCOUNT",
      requestedById: "user-sales-1",
      requestedByName: "Ravi",
      requestedByRole: "SALESPERSON",
      entityType: "INVOICE",
      summary: "Bridal Necklace Discount ₹5,500",
      reason: "VIP family discount",
      requestedValue: 5500,
      payloadJson: { discount: 5500 },
      idempotencyKey: "req-vip-1",
    });

    // Idempotent duplicate request returns same request
    const dup = await createApprovalRequestInTx(tx, {
      businessId: "biz-1",
      actionType: "LARGE_DISCOUNT",
      requestedById: "user-sales-1",
      entityType: "INVOICE",
      summary: "Bridal Necklace Discount ₹5,500",
      reason: "VIP family discount",
      requestedValue: 5500,
      payloadJson: { discount: 5500 },
      idempotencyKey: "req-vip-1",
    });
    assert.equal(dup.deduplicated, true);
    assert.equal(dup.request.id, request.id);

    // Self-approval blocked for requester (even if role were MANAGER)
    await assert.rejects(
      () =>
        decideApprovalRequestInTx(tx, {
          businessId: "biz-1",
          requestId: request.id,
          decision: "APPROVE",
          reviewerId: "user-sales-1",
          reviewerRole: "MANAGER",
        }),
      /Separation of Duties/i
    );

    // Unauthorized SALESPERSON cannot approve
    await assert.rejects(
      () =>
        decideApprovalRequestInTx(tx, {
          businessId: "biz-1",
          requestId: request.id,
          decision: "APPROVE",
          reviewerId: "user-sales-2",
          reviewerRole: "SALESPERSON",
        }),
      /Forbidden/i
    );

    // Manager approves -> single atomic execution
    let executions = 0;
    const executed = await decideApprovalRequestInTx(tx, {
      businessId: "biz-1",
      requestId: request.id,
      decision: "APPROVE",
      reviewerId: "user-mgr-1",
      reviewerRole: "MANAGER",
      reviewNote: "Approved for VIP bridal set",
      executeApprovedAction: async () => {
        executions++;
        return { applied: true };
      },
    });
    assert.equal(executed.status, "EXECUTED");
    assert.equal(executions, 1);

    // Second concurrent approval attempt rejected cleanly (status !== PENDING)
    await assert.rejects(
      () =>
        decideApprovalRequestInTx(tx, {
          businessId: "biz-1",
          requestId: request.id,
          decision: "APPROVE",
          reviewerId: "user-owner-1",
          reviewerRole: "OWNER",
          executeApprovedAction: async () => {
            executions++;
            return { applied: true };
          },
        }),
      /already 'EXECUTED'/i
    );
    assert.equal(executions, 1);
  });

  it("computes structured owner exception dashboard items across modules", async () => {
    const tx: any = {
      invoice: {
        findMany: async ({ where }: any) =>
          where.balanceDue
            ? [{ id: "inv-1", invoiceNumber: "INV-1", customerName: "Asha", balanceDue: 120000 }]
            : [{ id: "inv-1", grandTotal: 250000, invoiceDate: new Date() }],
      },
      dailyCashClosing: {
        findMany: async () => [
          { id: "cc-1", closingDate: new Date(), shiftLabel: "MORNING", discrepancy: -1500 },
        ],
      },
      bankStatementLine: {
        findMany: async () => [{ id: "b-1", amount: 5000, matchedAmount: 0, status: "DISPUTED" }],
      },
      offlineOutboxMutation: { findMany: async () => [{ id: "o-1", status: "CONFLICT" }] },
      stockAuditSession: {
        findMany: async () => [
          { id: "a-1", auditNumber: "AUD-1", status: "PENDING_REVIEW", trayLocation: "Tray #1", missingCount: 1, unexpectedCount: 0, netVarianceGrams: -10 },
        ],
      },
      karigar: { findMany: async () => [] },
      jobCard: { findMany: async () => [] },
      girviLoan: { findMany: async () => [{ id: "g-1", loanNumber: "GL-1", principalAmount: 50000 }] },
      supplier: { findMany: async () => [] },
      repairJob: { count: async () => 2 },
      customBookingOrder: { count: async () => 1 },
      platformOutboxEvent: { count: async () => 1 },
      approvalRequest: { findMany: async () => [{ id: "ap-1" }] },
    };

    const summary = await computeOwnerExceptionsInTx(tx, "biz-1");
    assert.ok(summary.counts.critical >= 2);
    assert.equal(summary.kpis.cashVarianceCount, 1);
    assert.equal(summary.kpis.overdueGirviCount, 1);
    assert.equal(summary.kpis.overdueRepairsAndBookingsCount, 3);
    assert.equal(summary.kpis.pendingApprovalCount, 1);
  });
});
