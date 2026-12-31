import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { requirePermission } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import { evaluateCashOutflowThreshold } from "@/lib/compliance/indianTaxRules";
import { mapDbExpense, mapDbClosing } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  postBalancedJournalEntry,
  reverseJournalEntry,
  resolveCashBankAccountCode,
  resolveBranchScopeKey,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import {
  computeServerCashWindowSummary,
  recordDailyCashClosing,
  reverseDailyCashClosing,
  assertNotInLockedCashWindow,
  recordInterBranchCashTransfer,
  getBranchCashReconciliationReport,
} from "@/lib/accounting/cashClosingService";
import {
  AccountsMutationSchema,
  AccountsQuerySchema,
  ApiContractError,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  parseQueryParams,
  validateWithSchema,
} from "@/lib/api/contracts";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const query = parseQueryParams(request, AccountsQuerySchema);
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS");
    const tenantId = session.businessId;
    const previewClosing = query.previewClosing === "1";
    const reconcileBranch = query.reconcileBranch === "1";

    if (reconcileBranch) {
      const branchId = query.branchId || null;
      const report = await prisma.$transaction((tx) =>
        getBranchCashReconciliationReport(tx, tenantId, branchId)
      );
      return apiSuccessResponse({ reconciliation: report }, { requestId });
    }

    if (previewClosing) {
      const branchId = query.branchId || null;
      const shiftLabel = query.shiftLabel || "FULL_DAY";
      const summary = await prisma.$transaction((tx) =>
        computeServerCashWindowSummary(tx, tenantId, { branchId, shiftLabel })
      );
      return apiSuccessResponse(
        {
          preview: {
            branchScopeKey: summary.branchScopeKey,
            istDate: summary.istDate,
            shiftLabel: summary.shiftLabel,
            effectiveStartAt: summary.effectiveStartAt.toISOString(),
            effectiveEndAt: summary.effectiveEndAt.toISOString(),
            openingCash: Number(summary.openingCash.toFixed(2)),
            cashSales: Number(summary.cashSales.toFixed(2)),
            cashAdvances: Number(summary.cashAdvances.toFixed(2)),
            supplierCashPaid: Number(summary.supplierCashPaid.toFixed(2)),
            karigarCashPaid: Number(summary.karigarCashPaid.toFixed(2)),
            cashExpenses: Number(summary.cashExpenses.toFixed(2)),
            expectedCash: Number(summary.expectedCash.toFixed(2)),
          },
        },
        { requestId }
      );
    }

    const [accounts, recentVouchers, closings] = await Promise.all([
      prisma.account.findMany({
        where: { businessId: tenantId },
        include: {
          journalLines: {
            orderBy: { journalEntry: { date: "desc" } },
            take: 10,
            include: {
              journalEntry: true,
            },
          },
        },
        orderBy: { code: "asc" },
      }),
      prisma.journalEntry.findMany({
        where: { businessId: tenantId },
        include: {
          lines: {
            include: {
              account: true,
            },
          },
        },
        orderBy: { date: "desc" },
        take: query.limit ?? 50,
      }),
      prisma.dailyCashClosing.findMany({
        where: { businessId: tenantId },
        orderBy: { closingSequence: "desc" } as any,
        take: 30,
      }),
    ]);

    return apiSuccessResponse(
      {
        accounts,
        recentVouchers,
        closings: closings.map(mapDbClosing),
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/accounts",
      fallbackMessage: "Failed to fetch accounts ledger from database.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS", rawBody);
    const businessId = session.businessId;
    if (rawBody?.businessId && rawBody.businessId !== businessId) {
      throw new ApiContractError(
        "FORBIDDEN",
        "Cross-tenant businessId mismatch is strictly forbidden."
      );
    }

    if (
      rawBody?.action === "reverse_expense" ||
      rawBody?.action === "reverse_journal" ||
      rawBody?.action === "branch_cash_transfer"
    ) {
      await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    }

    const accAccess = await checkFeatureAccess(businessId, "module.accounts");
    if (!accAccess.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        accAccess.reason || "Accounts module blocked."
      );
    }

    const body = validateWithSchema(AccountsMutationSchema, rawBody);
    const {
      action,
      voucherNumber,
      description,
      lines = [],
      idempotencyKey,
    } = body;
    const payload = (body.payload || {}) as Record<string, any>;

    await ensureBusinessRecord(businessId);

    if (action === "record_expense") {
      const rawAmount = new Decimal(String(payload.amount ?? 0)).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
      );
      if (!rawAmount.isFinite() || rawAmount.lte(0)) {
        throw new ApiContractError(
          "VALIDATION_ERROR",
          "VALIDATION_ERROR: Expense amount must be greater than ₹0.00."
        );
      }

      const expIdemKey = payload.idempotencyKey || idempotencyKey || undefined;
      const expense = await prisma.$transaction(async (tx) => {
        if (expIdemKey) {
          const dup = await tx.shopExpense.findFirst({
            where: { businessId, idempotencyKey: String(expIdemKey) } as any,
          });
          if (dup) {
            throw new Error("DUPLICATE_SUBMISSION: This expense idempotencyKey was already recorded.");
          }
        }

        const vch =
          payload.voucherNumber ||
          (await allocateFySequenceNumber(tx, businessId, "EXP", new Date()));
        const payMode = payload.paymentMode || "Cash";
        const cashBankCode = resolveCashBankAccountCode(payMode);
        const expBranchId = payload.branchId || session.branchId || null;
        const expDate = payload.date ? new Date(payload.date) : new Date();
        if (cashBankCode === "1010") {
          await assertNotInLockedCashWindow(tx, businessId, expBranchId, expDate);
        }

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber: vch,
          description: `Shop Expense (${payload.category || "Misc"}) paid to ${payload.paidTo || "Vendor"} via ${payMode}`,
          date: expDate,
          branchId: expBranchId,
          transactionType: "EXPENSE",
          idempotencyKey: expIdemKey ? `exp-jv:${expIdemKey}` : undefined,
          createdById: session.id,
          lines: [
            { accountCode: "4010", debit: rawAmount, credit: 0 },
            { accountCode: cashBankCode, debit: 0, credit: rawAmount },
          ],
        });

        return tx.shopExpense.create({
          data: {
            businessId,
            branchId: expBranchId,
            branchScopeKey: resolveBranchScopeKey(expBranchId),
            category: payload.category || "Misc",
            amount: new Prisma.Decimal(rawAmount.toFixed(2)),
            paymentMode: payMode,
            paidTo: payload.paidTo || "Vendor",
            voucherNumber: vch,
            date: expDate,
            notes: payload.notes || undefined,
            recordedBy: payload.recordedBy || session.fullName || "Staff",
            idempotencyKey: expIdemKey ? String(expIdemKey) : undefined,
            createdById: session.id,
          } as any,
        });
      });
      const cashOutflowCheck = evaluateCashOutflowThreshold({
        paymentMode: payload.paymentMode || "Cash",
        amount: rawAmount.toNumber(),
      });
      return apiSuccessResponse(
        {
          expense: mapDbExpense(expense),
          ...(cashOutflowCheck.exceedsSection36_4
            ? {
                statutoryCompliance: {
                  section: "Section 36(4) / Income-tax Act 2025",
                  exceedsSection36_4: true,
                  exceedsPmla: cashOutflowCheck.exceedsPmla,
                  warning: cashOutflowCheck.warningMessage,
                },
              }
            : {}),
        },
        { status: 201, requestId }
      );
    }

    if (action === "reverse_expense") {
      const reversed = await prisma.$transaction(async (tx) => {
        const exp = await tx.shopExpense.findFirst({
          where: { id: String(payload.expenseId), businessId },
        });
        if (!exp) throw new Error("NOT_FOUND: Expense record not found.");
        if ((exp as any).status === "REVERSED") {
          throw new Error("REVERSAL_CONFLICT: Expense has already been reversed.");
        }
        const entry = exp.voucherNumber
          ? await tx.journalEntry.findFirst({
              where: { businessId, voucherNumber: exp.voucherNumber },
            })
          : null;
        if (entry) {
          await reverseJournalEntry(tx, businessId, entry.id, {
            reason: payload.reason || `Expense reversed (${exp.voucherNumber})`,
            createdById: session.id,
            idempotencyKey: `rev:exp:${exp.id}`,
            transactionType: "EXPENSE_REVERSAL",
          });
        }
        return tx.shopExpense.update({
          where: { id: exp.id },
          data: {
            status: "REVERSED",
            reversedById: session.id || null,
            reversedAt: new Date(),
          } as any,
        });
      });
      return apiSuccessResponse(
        { expense: mapDbExpense(reversed) },
        { requestId }
      );
    }

    if (action === "reverse_journal") {
      const reversal = await prisma.$transaction((tx) =>
        reverseJournalEntry(tx, businessId, String(payload.journalEntryId), {
          reason: payload.reason || "Authorized ledger reversal",
          createdById: session.id,
          idempotencyKey: payload.idempotencyKey || `rev:jv:${payload.journalEntryId}`,
          transactionType: payload.transactionType || "REVERSAL",
        })
      );
      return apiSuccessResponse({ reversal }, { status: 201, requestId });
    }

    if (action === "branch_cash_transfer") {
      const transfer = await prisma.$transaction((tx) =>
        recordInterBranchCashTransfer(tx, businessId, {
          fromBranchId: payload.fromBranchId ?? null,
          toBranchId: payload.toBranchId ?? null,
          amount: payload.amount ?? 0,
          notes: payload.notes,
          createdById: session.id,
          idempotencyKey: payload.idempotencyKey || idempotencyKey || undefined,
        })
      );
      return apiSuccessResponse({ transfer }, { status: 201, requestId });
    }

    if (action === "record_closing") {
      const closing = await prisma.$transaction((tx) =>
        recordDailyCashClosing(tx, businessId, {
          branchId: payload.branchId || session.branchId || null,
          shiftLabel: payload.shiftLabel || "FULL_DAY",
          targetEndAt: payload.targetEndAt || payload.closedAt,
          physicalCash: payload.physicalCash ?? 0,
          denominations: payload.denominations || {},
          closedBy: payload.closedBy || session.fullName || "Owner",
          approvedById: payload.approvedById || session.id,
          varianceReason: payload.varianceReason || payload.notes,
          notes: payload.notes,
        })
      );
      return apiSuccessResponse(
        { closing: mapDbClosing(closing) },
        { status: 201, requestId }
      );
    }

    if (action === "reverse_closing") {
      const reversed = await prisma.$transaction((tx) =>
        reverseDailyCashClosing(tx, businessId, {
          closingId: String(payload.closingId),
          reversedById: session.id || session.fullName || "OWNER",
          reason: payload.reason || "Supervisor cash closing reopening",
        })
      );
      return apiSuccessResponse({ closing: mapDbClosing(reversed) }, { requestId });
    }

    const entry = await prisma.$transaction((tx) =>
      postBalancedJournalEntry(tx, businessId, {
        voucherNumber: voucherNumber || undefined,
        voucherPrefix: "JV",
        description: description!,
        date: body.date ? new Date(body.date) : new Date(),
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
        createdById: session.id,
        lines: lines.map((l) => ({
          accountId: l.accountId || undefined,
          accountCode: l.accountCode || undefined,
          debit: l.debitAmount ?? l.debit ?? 0,
          credit: l.creditAmount ?? l.credit ?? 0,
        })),
      })
    );

    return apiSuccessResponse({ entry }, { status: 201, requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/accounts",
      fallbackMessage: "Failed to record accounts operation.",
    });
  }
}
