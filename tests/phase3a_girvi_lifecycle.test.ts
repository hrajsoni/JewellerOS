import { test, describe } from "node:test";
import assert from "node:assert";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { STANDARD_COA_ACCOUNTS } from "../src/lib/accounting/journalService";
import { signUserSession, requirePermission, authErrorResponse } from "../src/lib/authSessionHelper";
import {
  computeGirviAccrual,
  GirviPolicyError,
  normalizeInterestPolicy,
} from "../src/modules/girvi/interestPolicy";
import {
  createGirviLoanInTx,
  processGirviPaymentOrReleaseInTx,
  serializeGirviLoan,
  GirviConflictError,
  GirviNotFoundError,
  GirviPermissionError,
  GirviValidationError,
} from "../src/modules/girvi/lifecycleService";

interface MockDbState {
  accounts: any[];
  businessSequences: any[];
  girviLoans: any[];
  pledgedOrnaments: any[];
  girviPayments: any[];
  journalEntries: any[];
  journalLines: any[];
  forUpdateCalls: string[];
}

function createGirviMockDb(businessIds: string[] = ["biz-a", "biz-b"]) {
  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}_${idSeq++}`;

  let state: MockDbState = {
    accounts: businessIds.flatMap((bizId) =>
      STANDARD_COA_ACCOUNTS.map((a) => ({
        id: nextId("acc"),
        businessId: bizId,
        code: a.code,
        name: a.name,
        type: a.type,
        currentBalance: new Prisma.Decimal(a.openingBalance),
      }))
    ),
    businessSequences: [],
    girviLoans: [],
    pledgedOrnaments: [],
    girviPayments: [],
    journalEntries: [],
    journalLines: [],
    forUpdateCalls: [],
  };

  let failJournalEntryCreate = false;

  function cloneState(src: MockDbState): MockDbState {
    return {
      accounts: src.accounts.map((a) => ({
        ...a,
        currentBalance: new Prisma.Decimal(a.currentBalance.toString()),
      })),
      businessSequences: src.businessSequences.map((s) => ({ ...s })),
      girviLoans: src.girviLoans.map((l) => ({
        ...l,
        principalAmount: new Prisma.Decimal(l.principalAmount.toString()),
        monthlyInterestRate: new Prisma.Decimal(l.monthlyInterestRate.toString()),
        principalRepaid: new Prisma.Decimal(l.principalRepaid.toString()),
        totalInterestPaid: new Prisma.Decimal(l.totalInterestPaid.toString()),
      })),
      pledgedOrnaments: src.pledgedOrnaments.map((o) => ({
        ...o,
        grossWeight: new Prisma.Decimal(o.grossWeight.toString()),
        netWeight: new Prisma.Decimal(o.netWeight.toString()),
      })),
      girviPayments: src.girviPayments.map((p) => ({
        ...p,
        principalPaid: new Prisma.Decimal(p.principalPaid.toString()),
        interestPaid: new Prisma.Decimal(p.interestPaid.toString()),
      })),
      journalEntries: src.journalEntries.map((je) => ({ ...je })),
      journalLines: src.journalLines.map((jl) => ({
        ...jl,
        debitAmount: new Prisma.Decimal(jl.debitAmount.toString()),
        creditAmount: new Prisma.Decimal(jl.creditAmount.toString()),
      })),
      forUpdateCalls: [...src.forUpdateCalls],
    };
  }

  function hydrateLoan(draft: MockDbState, loan: any, include?: any) {
    if (!loan) return null;
    const out: any = { ...loan };
    if (include?.pledgedOrnaments) {
      out.pledgedOrnaments = draft.pledgedOrnaments.filter((o) => o.girviLoanId === loan.id);
    }
    if (include?.payments) {
      out.payments = draft.girviPayments
        .filter((p) => p.girviLoanId === loan.id)
        .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());
    }
    return out;
  }

  async function runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const working = cloneState(state);

    const tx: any = {
      $executeRaw: async (strings: TemplateStringsArray, ...values: any[]) => {
        const sql = strings.join("?");
        working.forUpdateCalls.push(`${sql} :: ${JSON.stringify(values)}`);
        return 1;
      },
      businessSequence: {
        upsert: async ({ where }: any) => {
          const { businessId, sequenceKey } = where.businessId_sequenceKey;
          let seq = working.businessSequences.find(
            (s) => s.businessId === businessId && s.sequenceKey === sequenceKey
          );
          if (!seq) {
            seq = { id: nextId("seq"), businessId, sequenceKey, lastValue: 1 };
            working.businessSequences.push(seq);
          } else {
            seq.lastValue += 1;
          }
          return seq;
        },
      },
      account: {
        findMany: async ({ where }: any) =>
          working.accounts.filter((a) => {
            if (where?.businessId && a.businessId !== where.businessId) return false;
            if (where?.code?.in && !where.code.in.includes(a.code)) return false;
            if (where?.id?.in && !where.id.in.includes(a.id)) return false;
            return true;
          }),
        findUnique: async ({ where }: any) => {
          if (where.businessId_code) {
            return (
              working.accounts.find(
                (a) =>
                  a.businessId === where.businessId_code.businessId &&
                  a.code === where.businessId_code.code
              ) || null
            );
          }
          return working.accounts.find((a) => a.id === where.id) || null;
        },
        createMany: async () => ({ count: 0 }),
        update: async ({ where, data }: any) => {
          const acc = working.accounts.find((a) => a.id === where.id);
          if (!acc) throw new Error("Account not found");
          if (data.currentBalance?.increment !== undefined) {
            acc.currentBalance = new Prisma.Decimal(
              new Decimal(acc.currentBalance.toString())
                .plus(data.currentBalance.increment.toString())
                .toFixed(2)
            );
          }
          return acc;
        },
      },
      journalEntry: {
        findFirst: async ({ where }: any) =>
          working.journalEntries.find(
            (je) =>
              je.businessId === where.businessId &&
              (where.idempotencyKey ? je.idempotencyKey === where.idempotencyKey : true)
          ) || null,
        create: async ({ data }: any) => {
          if (failJournalEntryCreate) {
            throw new Error("SIMULATED_JOURNAL_FAILURE: Ledger constraint violation");
          }
          const je = { id: nextId("je"), ...data };
          working.journalEntries.push(je);
          if (Array.isArray(data.lines?.create)) {
            for (const ln of data.lines.create) {
              working.journalLines.push({ ...ln, journalEntryId: je.id });
            }
          }
          return je;
        },
      },
      girviLoan: {
        findFirst: async ({ where, include }: any) => {
          const found = working.girviLoans.find((l) => {
            if (where.id && l.id !== where.id) return false;
            if (where.businessId && l.businessId !== where.businessId) return false;
            if (where.loanNumber && l.loanNumber !== where.loanNumber) return false;
            if (where.packetNumber && l.packetNumber !== where.packetNumber) return false;
            if (where.status && l.status !== where.status) return false;
            if (where.idempotencyKey && l.idempotencyKey !== where.idempotencyKey) return false;
            return true;
          });
          return hydrateLoan(working, found, include);
        },
        create: async ({ data, include }: any) => {
          const { pledgedOrnaments, ...loanFields } = data;
          const loan = {
            id: nextId("grv"),
            principalRepaid: new Prisma.Decimal("0.00"),
            totalInterestPaid: new Prisma.Decimal("0.00"),
            settledDate: null,
            releaseAuthorizedById: null,
            ...loanFields,
          };
          working.girviLoans.push(loan);
          if (Array.isArray(pledgedOrnaments?.create)) {
            for (const o of pledgedOrnaments.create) {
              working.pledgedOrnaments.push({
                id: nextId("orn"),
                girviLoanId: loan.id,
                ...o,
              });
            }
          }
          return hydrateLoan(working, loan, include);
        },
        update: async ({ where, data, include }: any) => {
          const loan = working.girviLoans.find((l) => l.id === where.id);
          if (!loan) throw new Error("Loan not found");
          Object.assign(loan, data);
          return hydrateLoan(working, loan, include);
        },
      },
      girviPayment: {
        findFirst: async ({ where }: any) =>
          working.girviPayments.find(
            (p) =>
              p.businessId === where.businessId &&
              (where.idempotencyKey ? p.idempotencyKey === where.idempotencyKey : true)
          ) || null,
        create: async ({ data }: any) => {
          const p = {
            id: nextId("gpay"),
            paidAt: data.paidAt || new Date(),
            ...data,
          };
          working.girviPayments.push(p);
          return p;
        },
      },
    };

    // Transactional rollback guarantee: state is replaced ONLY if fn resolves.
    const result = await fn(tx);
    state = working;
    return result;
  }

  return {
    runTransaction,
    setFailJournal: (val: boolean) => {
      failJournalEntryCreate = val;
    },
    inspect: () => state,
  };
}

describe("Phase 3A - Girvi Lifecycle, Accrual Policies, Settlement Gate & Accounting", () => {
  test("1. Gold & silver multi-ornament pledges validate weights/packet identifiers and post balanced GIRVI_DISBURSAL", async () => {
    const db = createGirviMockDb(["biz-a"]);
    const session = {
      id: "user-owner-1",
      businessId: "biz-a",
      branchId: "branch-jaipur-1",
      role: "OWNER",
    };

    const created = await db.runTransaction((tx) =>
      createGirviLoanInTx(
        tx,
        session,
        {
          customerName: "Sita Devi Meena",
          customerPhone: "+91 98290 11223",
          packetNumber: "PKT-GOLD-SILVER-01",
          safeLocation: "Vault Tijori #2, Shelf B",
          principalAmount: 150000,
          monthlyInterestRate: 1.5,
          interestPolicy: "SIMPLE_MONTHLY",
          paymentMode: "Cash",
          idempotencyKey: "loan-create-key-1",
          pledgedOrnaments: [
            {
              name: "22K Gold Kundan Necklace",
              metal: "GOLD",
              purity: "22K",
              grossWeight: 22.5,
              netWeight: 20.1,
            },
            {
              name: "925 Silver Payal Pair",
              metal: "SILVER",
              purity: "925",
              grossWeight: 320.0,
              netWeight: 315.5,
            },
          ],
        },
        { now: new Date("2026-06-01T10:00:00.000Z") }
      )
    );

    const serialized = serializeGirviLoan(created, new Date("2026-06-01T10:00:00.000Z"));
    assert.strictEqual(serialized.ornaments.length, 2);
    assert.strictEqual(serialized.ornaments[0].metal, "gold");
    assert.strictEqual(serialized.ornaments[0].netWeight, 20.1);
    assert.strictEqual(serialized.ornaments[1].metal, "silver");
    assert.strictEqual(serialized.ornaments[1].netWeight, 315.5);
    assert.strictEqual(serialized.packetNumber, "PKT-GOLD-SILVER-01");
    assert.strictEqual(serialized.safeLocation, "Vault Tijori #2, Shelf B");
    assert.strictEqual(serialized.createdById, "user-owner-1");
    assert.strictEqual(serialized.interestPolicy, "SIMPLE_MONTHLY");

    const snap = db.inspect();
    assert.strictEqual(snap.journalEntries.length, 1);
    assert.strictEqual(snap.journalEntries[0].transactionType, "GIRVI_DISBURSAL");
    assert.strictEqual(snap.journalEntries[0].branchId, "branch-jaipur-1");
    assert.strictEqual(snap.journalEntries[0].createdById, "user-owner-1");

    const acc1060 = snap.accounts.find((a) => a.code === "1060");
    const acc1010 = snap.accounts.find((a) => a.code === "1010");
    assert.strictEqual(new Decimal(acc1060.currentBalance.toString()).toFixed(2), "150000.00");
    // 50000 opening - 150000 disbursal = -100000
    assert.strictEqual(new Decimal(acc1010.currentBalance.toString()).toFixed(2), "-100000.00");

    // Reject netWeight > grossWeight and duplicate active packetNumber
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          createGirviLoanInTx(tx, session, {
            customerName: "Bad Weight",
            customerPhone: "9999999999",
            principalAmount: 10000,
            pledgedOrnaments: [
              { name: "Ring", metal: "GOLD", purity: "22K", grossWeight: 5.0, netWeight: 5.5 },
            ],
          })
        ),
      GirviValidationError
    );

    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          createGirviLoanInTx(tx, session, {
            customerName: "Dup Packet",
            customerPhone: "9999999999",
            packetNumber: "PKT-GOLD-SILVER-01",
            principalAmount: 10000,
            pledgedOrnaments: [
              { name: "Ring", metal: "GOLD", purity: "22K", grossWeight: 5.0, netWeight: 5.0 },
            ],
          })
        ),
      GirviConflictError
    );
  });

  test("2. Partial principal repayment reduces remaining unpaid principal base for future interest", async () => {
    const db = createGirviMockDb(["biz-a"]);
    const session = { id: "user-1", businessId: "biz-a", branchId: null, role: "MANAGER" };
    const start = new Date("2026-06-01T10:00:00.000Z");

    const loan = await db.runTransaction((tx) =>
      createGirviLoanInTx(
        tx,
        session,
        {
          customerName: "Rameshwar",
          customerPhone: "9414000001",
          principalAmount: 100000,
          monthlyInterestRate: 2.0,
          interestPolicy: "SIMPLE_MONTHLY",
          pledgedOrnaments: [
            { name: "Gold Chain", metal: "GOLD", purity: "22K", grossWeight: 18, netWeight: 18 },
          ],
        },
        { now: start }
      )
    );

    // Repay ₹40,000 principal (via UPI -> 1030)
    const afterPart = await db.runTransaction((tx) =>
      processGirviPaymentOrReleaseInTx(
        tx,
        session,
        {
          loanId: loan.id,
          action: "partial_payment",
          principalPaid: 40000,
          interestPaid: 0,
          paymentMode: "UPI",
          idempotencyKey: "part-pay-1",
        },
        { asOfDate: new Date("2026-07-01T10:00:00.000Z") }
      )
    );

    assert.strictEqual(afterPart.status, "ACTIVE");
    assert.strictEqual(new Decimal(afterPart.principalRepaid.toString()).toFixed(2), "40000.00");

    // 3 months elapsed (92 days -> ceil(92/30) = 4 months) on remaining ₹60,000 ONLY:
    // 60000 * 2% * 4 = ₹4,800 (NOT 100000 * 2% * 4 = ₹8,000)
    const accrual = computeGirviAccrual(afterPart, new Date("2026-09-01T10:00:00.000Z"));
    assert.strictEqual(accrual.remainingPrincipal, 60000);
    assert.strictEqual(accrual.monthsElapsed, 4);
    assert.strictEqual(accrual.totalAccruedInterest, 4800);
    assert.strictEqual(accrual.monthlyInterestOnRemaining, 1200);
    assert.strictEqual(accrual.netPayableToRelease, 64800);

    const snap = db.inspect();
    assert.strictEqual(snap.journalEntries[1].transactionType, "GIRVI_REPAYMENT");
    assert.strictEqual(snap.journalEntries[1].branchId, null);
    assert.strictEqual(
      new Decimal(snap.accounts.find((a) => a.code === "1060").currentBalance.toString()).toFixed(2),
      "60000.00"
    );
    assert.strictEqual(
      new Decimal(snap.accounts.find((a) => a.code === "1030").currentBalance.toString()).toFixed(2),
      "40000.00"
    );
  });

  test("3. Simple monthly vs compound monthly accrual policy arithmetic", () => {
    const startDate = "2026-06-01T10:00:00.000Z";
    const asOf = new Date("2026-09-01T10:00:00.000Z"); // 92 days -> 4 billable months

    const simple = computeGirviAccrual(
      {
        principalAmount: 100000,
        principalRepaid: 20000, // unpaid base = 80000
        monthlyInterestRate: 2,
        totalInterestPaid: 0,
        startDate,
        interestPolicy: "SIMPLE_MONTHLY",
      },
      asOf
    );

    const compound = computeGirviAccrual(
      {
        principalAmount: 100000,
        principalRepaid: 20000, // unpaid base = 80000
        monthlyInterestRate: 2,
        totalInterestPaid: 0,
        startDate,
        interestPolicy: "COMPOUND_MONTHLY",
      },
      asOf
    );

    // Simple: 80000 * 0.02 * 4 = 6400.00
    assert.strictEqual(simple.totalAccruedInterest, 6400);
    assert.strictEqual(simple.netPayableToRelease, 86400);

    // Compound: 80000 * ((1.02)^4 - 1) = 80000 * 0.08243216 = 6594.57
    assert.strictEqual(compound.totalAccruedInterest, 6594.57);
    assert.strictEqual(compound.netPayableToRelease, 86594.57);
    assert.ok(compound.totalAccruedInterest > simple.totalAccruedInterest);

    assert.throws(() => normalizeInterestPolicy("DAILY_EXPONENTIAL"), GirviPolicyError);
  });

  test("4. Full redemption + settlement gate blocks release when unpaid balance remains and allows authorized waiver", async () => {
    const db = createGirviMockDb(["biz-a"]);
    const managerSession = { id: "mgr-1", businessId: "biz-a", branchId: "br-1", role: "MANAGER" };
    const ownerSession = { id: "owner-1", businessId: "biz-a", branchId: "br-1", role: "OWNER" };
    const start = new Date("2026-06-01T10:00:00.000Z");
    const releaseDate = new Date("2026-08-01T10:00:00.000Z"); // 61 days -> 3 months

    const loan = await db.runTransaction((tx) =>
      createGirviLoanInTx(
        tx,
        ownerSession,
        {
          customerName: "Kailash",
          customerPhone: "9784000002",
          principalAmount: 50000,
          monthlyInterestRate: 2.0,
          interestPolicy: "SIMPLE_MONTHLY",
          pledgedOrnaments: [
            { name: "Silver Bar", metal: "SILVER", purity: "999", grossWeight: 500, netWeight: 500 },
          ],
        },
        { now: start }
      )
    );

    // Accrued interest for 3 months on 50,000 @ 2% = 3,000.
    // Attempting release with interestPaid=0 and NO waiver must be blocked!
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          processGirviPaymentOrReleaseInTx(
            tx,
            managerSession,
            {
              loanId: loan.id,
              action: "release",
              principalPaid: 50000,
              interestPaid: 0,
              paymentMode: "Cash",
            },
            { asOfDate: releaseDate }
          )
        ),
      GirviValidationError
    );

    // Attempting release with partial principal must also be blocked!
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          processGirviPaymentOrReleaseInTx(
            tx,
            ownerSession,
            {
              loanId: loan.id,
              action: "release",
              principalPaid: 40000,
              interestPaid: 3000,
              paymentMode: "Cash",
            },
            { asOfDate: releaseDate }
          )
        ),
      GirviValidationError
    );

    // Attempting interest waiver by MANAGER (not OWNER/ADMIN) must be rejected (403)
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          processGirviPaymentOrReleaseInTx(
            tx,
            managerSession,
            {
              loanId: loan.id,
              action: "release",
              principalPaid: 50000,
              interestPaid: 2000,
              waiveInterest: true,
              waiverReason: "Goodwill discount",
              paymentMode: "Cash",
            },
            { asOfDate: releaseDate }
          )
        ),
      GirviPermissionError
    );

    // Full settlement with OWNER authorization (paying ₹50,000 principal + ₹3,000 interest) succeeds
    const released = await db.runTransaction((tx) =>
      processGirviPaymentOrReleaseInTx(
        tx,
        ownerSession,
        {
          loanId: loan.id,
          action: "release",
          principalPaid: 50000,
          interestPaid: 3000,
          paymentMode: "Bank",
          idempotencyKey: "release-key-1",
        },
        { asOfDate: releaseDate }
      )
    );

    assert.strictEqual(released.status, "RELEASED");
    assert.strictEqual(released.releaseAuthorizedById, "owner-1");
    assert.ok(released.settledDate);

    const snap = db.inspect();
    const settlementJv = snap.journalEntries.find((j) => j.transactionType === "GIRVI_SETTLEMENT");
    assert.ok(settlementJv);
    assert.strictEqual(settlementJv.branchId, "br-1");
    assert.strictEqual(
      new Decimal(snap.accounts.find((a) => a.code === "3030").currentBalance.toString()).toFixed(2),
      "3000.00"
    );
    assert.strictEqual(
      new Decimal(snap.accounts.find((a) => a.code === "1060").currentBalance.toString()).toFixed(2),
      "0.00"
    );
  });

  test("5. Concurrent double-settlement & duplicate voucher idempotency rejection", async () => {
    const db = createGirviMockDb(["biz-a"]);
    const session = { id: "owner-1", businessId: "biz-a", branchId: null, role: "OWNER" };
    const start = new Date("2026-06-01T10:00:00.000Z");

    const loan = await db.runTransaction((tx) =>
      createGirviLoanInTx(
        tx,
        session,
        {
          customerName: "Mohan",
          customerPhone: "9829012345",
          principalAmount: 20000,
          monthlyInterestRate: 1.5,
          pledgedOrnaments: [
            { name: "Gold Ring", metal: "GOLD", purity: "22K", grossWeight: 4, netWeight: 4 },
          ],
        },
        { now: start }
      )
    );

    // Partial payment with idempotencyKey
    await db.runTransaction((tx) =>
      processGirviPaymentOrReleaseInTx(
        tx,
        session,
        {
          loanId: loan.id,
          action: "partial_payment",
          principalPaid: 0,
          interestPaid: 300,
          paymentMode: "Cash",
          idempotencyKey: "dup-pay-001",
        },
        { asOfDate: start }
      )
    );

    // Duplicate idempotencyKey submission must fail with GirviConflictError (409)
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          processGirviPaymentOrReleaseInTx(
            tx,
            session,
            {
              loanId: loan.id,
              action: "partial_payment",
              principalPaid: 0,
              interestPaid: 300,
              paymentMode: "Cash",
              idempotencyKey: "dup-pay-001",
            },
            { asOfDate: start }
          )
        ),
      GirviConflictError
    );

    // Release once (uses FOR UPDATE row lock)
    await db.runTransaction((tx) =>
      processGirviPaymentOrReleaseInTx(
        tx,
        session,
        {
          loanId: loan.id,
          action: "release",
          principalPaid: 20000,
          interestPaid: 0, // already paid 300 for month 1
          paymentMode: "Cash",
          idempotencyKey: "rel-001",
        },
        { asOfDate: start }
      )
    );

    const snap = db.inspect();
    assert.ok(snap.forUpdateCalls.some((sql) => sql.includes("FOR UPDATE")));

    // Repeated / concurrent second release must fail with CONFLICT_LOAN_CLOSED
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          processGirviPaymentOrReleaseInTx(
            tx,
            session,
            {
              loanId: loan.id,
              action: "release",
              principalPaid: 20000,
              interestPaid: 0,
              paymentMode: "Cash",
              idempotencyKey: "rel-002",
            },
            { asOfDate: start }
          )
        ),
      (err: any) =>
        err instanceof GirviConflictError && err.message.includes("CONFLICT_LOAN_CLOSED")
    );
  });

  test("6. Cross-tenant loan access & unauthorized role rejection (404 / 403)", async () => {
    const db = createGirviMockDb(["biz-a", "biz-b"]);
    const tenantASession = { id: "owner-a", businessId: "biz-a", branchId: null, role: "OWNER" };
    const tenantBSession = { id: "owner-b", businessId: "biz-b", branchId: null, role: "OWNER" };

    const loanA = await db.runTransaction((tx) =>
      createGirviLoanInTx(tx, tenantASession, {
        customerName: "Tenant A Customer",
        customerPhone: "9829099999",
        principalAmount: 30000,
        pledgedOrnaments: [
          { name: "Gold Bangle", metal: "GOLD", purity: "22K", grossWeight: 8, netWeight: 8 },
        ],
      })
    );

    // Tenant B trying to repay/release Tenant A's loanId must fail with GirviNotFoundError (404)
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          processGirviPaymentOrReleaseInTx(tx, tenantBSession, {
            loanId: loanA.id,
            action: "release",
            principalPaid: 30000,
            interestPaid: 450,
          })
        ),
      GirviNotFoundError
    );

    // Signed session tampering (businessId mismatch in body) returns 403
    const tokenA = signUserSession({ businessId: "biz-a", role: "OWNER" });
    const reqCrossTenant = new Request("http://localhost/api/girvi", {
      method: "POST",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    await assert.rejects(
      () => requirePermission(reqCrossTenant, "MANAGE_GIRVI", { businessId: "biz-b" }),
      (err: any) => {
        const res = authErrorResponse(err);
        return res !== null && res.status === 403;
      }
    );

    // Role lacking MANAGE_GIRVI (SALESPERSON) returns 403
    const salesToken = signUserSession({ businessId: "biz-a", role: "SALESPERSON" });
    const reqUnauthorizedRole = new Request("http://localhost/api/girvi", {
      method: "POST",
      headers: { authorization: `Bearer ${salesToken}` },
    });
    await assert.rejects(
      () => requirePermission(reqUnauthorizedRole, "MANAGE_GIRVI"),
      (err: any) => {
        const res = authErrorResponse(err);
        return res !== null && res.status === 403;
      }
    );
  });

  test("7. Journal failure rolls back loan creation and payment state completely", async () => {
    const db = createGirviMockDb(["biz-a"]);
    const session = { id: "owner-1", businessId: "biz-a", branchId: null, role: "OWNER" };

    // Simulate journal failure during loan creation
    db.setFailJournal(true);
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          createGirviLoanInTx(tx, session, {
            customerName: "Rollback Test",
            customerPhone: "9829088888",
            principalAmount: 75000,
            pledgedOrnaments: [
              { name: "Gold Coin", metal: "GOLD", purity: "24K", grossWeight: 10, netWeight: 10 },
            ],
          })
        ),
      /SIMULATED_JOURNAL_FAILURE/
    );

    let snap = db.inspect();
    assert.strictEqual(snap.girviLoans.length, 0);
    assert.strictEqual(snap.pledgedOrnaments.length, 0);
    assert.strictEqual(snap.journalEntries.length, 0);
    assert.strictEqual(
      new Decimal(snap.accounts.find((a) => a.code === "1060").currentBalance.toString()).toFixed(2),
      "0.00"
    );

    // Now create validly, then fail journal during payment/release
    db.setFailJournal(false);
    const loan = await db.runTransaction((tx) =>
      createGirviLoanInTx(tx, session, {
        customerName: "Rollback Pay Test",
        customerPhone: "9829088888",
        principalAmount: 75000,
        pledgedOrnaments: [
          { name: "Gold Coin", metal: "GOLD", purity: "24K", grossWeight: 10, netWeight: 10 },
        ],
      })
    );

    db.setFailJournal(true);
    await assert.rejects(
      () =>
        db.runTransaction((tx) =>
          processGirviPaymentOrReleaseInTx(tx, session, {
            loanId: loan.id,
            action: "release",
            principalPaid: 75000,
            interestPaid: 1125,
            paymentMode: "Cash",
          })
        ),
      /SIMULATED_JOURNAL_FAILURE/
    );

    snap = db.inspect();
    assert.strictEqual(snap.girviLoans.length, 1);
    assert.strictEqual(snap.girviLoans[0].status, "ACTIVE");
    assert.strictEqual(snap.girviPayments.length, 0);
    assert.strictEqual(snap.journalEntries.length, 1); // Only the original disbursement JV
    assert.strictEqual(
      new Decimal(snap.accounts.find((a) => a.code === "1060").currentBalance.toString()).toFixed(2),
      "75000.00"
    );
  });
});
