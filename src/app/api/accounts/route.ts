import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import { mapDbExpense, mapDbClosing } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import {
  computeServerCashWindowSummary,
  recordDailyCashClosing,
  reverseDailyCashClosing,
} from "@/lib/accounting/cashClosingService";

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS");
    const tenantId = session.businessId;
    const { searchParams } = new URL(request.url);
    const previewClosing = searchParams.get("previewClosing") === "1";

    if (previewClosing) {
      const branchId = searchParams.get("branchId");
      const shiftLabel = searchParams.get("shiftLabel") || "FULL_DAY";
      const summary = await prisma.$transaction((tx) =>
        computeServerCashWindowSummary(tx, tenantId, { branchId, shiftLabel })
      );
      return NextResponse.json({
        success: true,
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
      });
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
        take: 50,
      }),
      prisma.dailyCashClosing.findMany({
        where: { businessId: tenantId },
        orderBy: { closingSequence: "desc" } as any,
        take: 30,
      }),
    ]);

    return NextResponse.json({
      success: true,
      accounts,
      recentVouchers,
      closings: closings.map(mapDbClosing),
    });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Failed to fetch accounts ledger from database.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }

    const {
      action,
      voucherNumber,
      description,
      lines = [],
      payload = {},
      idempotencyKey,
    } = body;

    const accAccess = await checkFeatureAccess(businessId, "module.accounts");
    if (!accAccess.allowed) {
      return NextResponse.json(
        { error: accAccess.reason || "Accounts module blocked." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);

    if (action === "record_expense") {
      const rawAmount = new Decimal(String(payload.amount ?? 0)).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
      );
      if (!rawAmount.isFinite() || rawAmount.lte(0)) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Expense amount must be greater than ₹0.00." },
          { status: 400 }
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

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber: vch,
          description: `Shop Expense (${payload.category || "Misc"}) paid to ${payload.paidTo || "Vendor"} via ${payMode}`,
          date: payload.date ? new Date(payload.date) : new Date(),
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
            category: payload.category || "Misc",
            amount: new Prisma.Decimal(rawAmount.toFixed(2)),
            paymentMode: payMode,
            paidTo: payload.paidTo || "Vendor",
            voucherNumber: vch,
            date: payload.date ? new Date(payload.date) : new Date(),
            notes: payload.notes || undefined,
            recordedBy: payload.recordedBy || session.fullName || "Staff",
            idempotencyKey: expIdemKey ? String(expIdemKey) : undefined,
            createdById: session.id,
          } as any,
        });
      });
      return NextResponse.json({ success: true, expense: mapDbExpense(expense) }, { status: 201 });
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
      return NextResponse.json({ success: true, closing: mapDbClosing(closing) }, { status: 201 });
    }

    if (action === "reverse_closing") {
      if (!payload.closingId) {
        return NextResponse.json({ error: "closingId is required to reverse a closing." }, { status: 400 });
      }
      const reversed = await prisma.$transaction((tx) =>
        reverseDailyCashClosing(tx, businessId, {
          closingId: String(payload.closingId),
          reversedById: session.id || session.fullName || "OWNER",
          reason: payload.reason || "Supervisor cash closing reopening",
        })
      );
      return NextResponse.json({ success: true, closing: mapDbClosing(reversed) });
    }

    if (!description || !Array.isArray(lines) || lines.length < 2) {
      return NextResponse.json(
        {
          error:
            "A valid journal voucher requires description and at least 2 balanced monetary lines.",
        },
        { status: 400 }
      );
    }

    for (const line of lines) {
      if (!line?.accountId && !line?.accountCode) {
        return NextResponse.json(
          { error: "Each journal line must specify a valid accountId or accountCode." },
          { status: 400 }
        );
      }
    }

    const entry = await prisma.$transaction((tx) =>
      postBalancedJournalEntry(tx, businessId, {
        voucherNumber: voucherNumber || undefined,
        voucherPrefix: "JV",
        description,
        date: body.date ? new Date(body.date) : new Date(),
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
        createdById: session.id,
        lines: lines.map((l: any) => ({
          accountId: l.accountId,
          accountCode: l.accountCode,
          debit: l.debitAmount ?? l.debit ?? 0,
          credit: l.creditAmount ?? l.credit ?? 0,
        })),
      })
    );

    return NextResponse.json({ success: true, entry }, { status: 201 });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    const msg = String(error?.message || error);
    if (
      msg.includes("VALIDATION_ERROR:") ||
      msg.includes("DISCREPANCY_APPROVAL_REQUIRED:")
    ) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (msg.includes("Double-Entry Accounting Violation:")) {
      return NextResponse.json({ error: msg }, { status: 422 });
    }
    if (msg.includes("CONFLICT_CLOSING:") || msg.includes("DUPLICATE_SUBMISSION:") || msg.includes("REVERSAL_CONFLICT:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.includes("NOT_FOUND:")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Failed to record accounts operation.", details: String(error) },
      { status: 500 }
    );
  }
}
