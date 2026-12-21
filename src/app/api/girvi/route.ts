import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { mapDbGirviLoan } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { requirePermission, requireAnyPermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";

export async function GET(request: Request) {
  try {
    const session = await requireAnyPermission(request, ["MANAGE_GIRVI", "VIEW_OWNER_REPORTS"]);
    const tenantId = session.businessId;

    const loans = await prisma.girviLoan.findMany({
      where: { businessId: tenantId },
      include: { pledgedOrnaments: true },
      orderBy: { startDate: "desc" },
      take: 200,
    });

    return NextResponse.json({
      success: true,
      loans: loans.map(mapDbGirviLoan),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch Girvi loans.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_GIRVI", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }
    const {
      loanNumber,
      packetNumber,
      safeLocation = "Vault Tijori #1",
      customerName,
      customerPhone,
      customerCity = "Jaipur",
      customerAddress = "",
      ornamentName,
      metal = "gold",
      purity = "22K",
      grossWeight,
      netWeight,
      principalAmount,
      monthlyInterestRate = 1.5,
      durationMonths = 6,
      paymentMode = "Cash",
      notes,
      idempotencyKey,
    } = body;

    const access = await checkFeatureAccess(businessId, "module.girvi");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Girvi module requires Growth or Enterprise plan." },
        { status: 403 }
      );
    }

    if (!customerName || !customerPhone || !ornamentName || !principalAmount) {
      return NextResponse.json(
        { error: "customerName, customerPhone, ornamentName, and principalAmount are required." },
        { status: 400 }
      );
    }

    const principalDec = new Decimal(String(principalAmount)).toDecimalPlaces(
      2,
      Decimal.ROUND_HALF_UP
    );
    if (!principalDec.isFinite() || principalDec.lte(0)) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR: principalAmount must be greater than ₹0.00." },
        { status: 400 }
      );
    }

    await ensureBusinessRecord(businessId);

    const startDate = new Date();
    const dueDate = new Date(startDate);
    dueDate.setMonth(dueDate.getMonth() + Number(durationMonths || 6));

    const created = await prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const dup = await tx.girviLoan.findFirst({
          where: { businessId, idempotencyKey: String(idempotencyKey) } as any,
        });
        if (dup) {
          throw new Error("DUPLICATE_SUBMISSION: This Girvi loan disbursement key was already processed.");
        }
      }

      const generatedLoanNo =
        loanNumber || (await allocateFySequenceNumber(tx, businessId, "GL", startDate));
      const generatedPacketNo = packetNumber || `PKT-${Math.floor(100 + Math.random() * 900)}`;
      const voucherNumber = await allocateFySequenceNumber(tx, businessId, "GRV", startDate);
      const cashAcct = resolveCashBankAccountCode(paymentMode);

      await postBalancedJournalEntry(tx, businessId, {
        voucherNumber,
        description: `Girvi Loan Disbursement (${generatedLoanNo}) to ${customerName} via ${paymentMode}`,
        date: startDate,
        idempotencyKey: idempotencyKey ? `grv-jv:${idempotencyKey}` : undefined,
        createdById: session.id,
        lines: [
          { accountCode: "1060", debit: principalDec, credit: 0 },
          { accountCode: cashAcct, debit: 0, credit: principalDec },
        ],
      });

      return tx.girviLoan.create({
        data: {
          businessId,
          loanNumber: generatedLoanNo,
          packetNumber: generatedPacketNo,
          safeLocation,
          customerName,
          customerPhone,
          customerCity,
          customerAddress,
          startDate,
          dueDate,
          principalAmount: new Prisma.Decimal(principalDec.toFixed(2)),
          monthlyInterestRate: new Prisma.Decimal(monthlyInterestRate),
          durationMonths: Number(durationMonths || 6),
          status: "ACTIVE",
          notes: notes || undefined,
          idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
          voucherNumber,
          createdById: session.id,
          pledgedOrnaments: {
            create: [
              {
                name: ornamentName,
                metal: String(metal).toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
                purity,
                grossWeight: new Prisma.Decimal(grossWeight || 0),
                netWeight: new Prisma.Decimal(netWeight || grossWeight || 0),
              },
            ],
          },
        } as any,
        include: { pledgedOrnaments: true },
      });
    });

    return NextResponse.json({ success: true, loan: mapDbGirviLoan(created) }, { status: 201 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("DUPLICATE_SUBMISSION:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    return NextResponse.json(
      { error: "Failed to create Girvi loan.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_GIRVI", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }

    const {
      loanId,
      loanNumber,
      action = "release",
      interestPaid = 0,
      principalPaid = 0,
      paymentMode = "Cash",
      notes,
      idempotencyKey,
    } = body;

    if (!loanId && !loanNumber) {
      return NextResponse.json({ error: "loanId or loanNumber is required." }, { status: 400 });
    }

    const access = await checkFeatureAccess(businessId, "module.girvi");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Girvi module requires Growth or Enterprise plan." },
        { status: 403 }
      );
    }

    const intDec = new Decimal(String(interestPaid ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const prinDec = new Decimal(String(principalPaid ?? 0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (!intDec.isFinite() || intDec.isNegative() || !prinDec.isFinite() || prinDec.isNegative()) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR: principalPaid and interestPaid cannot be negative." },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const anyTx = tx as any;

      if (idempotencyKey) {
        const dup = await anyTx.girviPayment.findFirst({
          where: { businessId, idempotencyKey: String(idempotencyKey) },
        });
        if (dup) {
          throw new Error("DUPLICATE_SUBMISSION: This Girvi repayment idempotencyKey was already processed.");
        }
      }

      const targetLookup = loanId
        ? await tx.girviLoan.findFirst({ where: { id: String(loanId), businessId } })
        : await tx.girviLoan.findFirst({ where: { businessId, loanNumber: String(loanNumber) } });

      if (!targetLookup) {
        throw new Error("Security Exception: Girvi loan not found in your showroom.");
      }

      await tx.$executeRaw`
        SELECT id FROM "girvi_loans" WHERE id = ${targetLookup.id} AND "businessId" = ${businessId} FOR UPDATE
      `;

      const existing = await tx.girviLoan.findFirst({
        where: { id: targetLookup.id, businessId },
      });
      if (!existing) {
        throw new Error("Security Exception: Girvi loan not found in your showroom.");
      }
      if (existing.status !== "ACTIVE") {
        throw new Error(
          `CONFLICT_LOAN_CLOSED: Girvi loan ${existing.loanNumber} is already '${existing.status}'.`
        );
      }

      const remainingPrincipal = new Decimal(existing.principalAmount.toString())
        .minus(new Decimal(existing.principalRepaid.toString()))
        .toDecimalPlaces(2);

      const effectivePrincipalPaid = action === "release" ? remainingPrincipal : prinDec;
      if (effectivePrincipalPaid.gt(remainingPrincipal)) {
        throw new Error(
          `VALIDATION_ERROR: Principal repayment ₹${effectivePrincipalPaid.toFixed(2)} exceeds remaining principal ₹${remainingPrincipal.toFixed(2)}.`
        );
      }

      const totalCollected = effectivePrincipalPaid.plus(intDec).toDecimalPlaces(2);
      if (action !== "release" && totalCollected.lte(0)) {
        throw new Error(
          "VALIDATION_ERROR: Repay action requires positive principalPaid or interestPaid."
        );
      }

      const voucherNumber =
        totalCollected.gt(0) ? await allocateFySequenceNumber(tx, businessId, "GRV") : undefined;
      const cashAcct = resolveCashBankAccountCode(paymentMode);

      if (totalCollected.gt(0)) {
        const jvLines: JournalLineInput[] = [{ accountCode: cashAcct, debit: totalCollected, credit: 0 }];
        if (effectivePrincipalPaid.gt(0)) {
          jvLines.push({ accountCode: "1060", debit: 0, credit: effectivePrincipalPaid });
        }
        if (intDec.gt(0)) {
          jvLines.push({ accountCode: "3030", debit: 0, credit: intDec });
        }

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Girvi ${action === "release" ? "Full Release" : "Repayment"} (${existing.loanNumber}) from ${existing.customerName}`,
          date: new Date(),
          idempotencyKey: idempotencyKey ? `grv-pay-jv:${idempotencyKey}` : undefined,
          createdById: session.id,
          lines: jvLines,
        });
      }

      await anyTx.girviPayment.create({
        data: {
          businessId,
          girviLoanId: existing.id,
          action: action === "release" ? "release" : "repay",
          principalPaid: new Prisma.Decimal(effectivePrincipalPaid.toFixed(2)),
          interestPaid: new Prisma.Decimal(intDec.toFixed(2)),
          paymentMode,
          voucherNumber,
          idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
          notes: notes || undefined,
          createdById: session.id,
        },
      });

      const isFullyPaid =
        action === "release" || effectivePrincipalPaid.equals(remainingPrincipal);

      return tx.girviLoan.update({
        where: { id: existing.id },
        data: isFullyPaid
          ? {
              status: "RELEASED",
              settledDate: new Date(),
              principalRepaid: existing.principalAmount,
              totalInterestPaid: { increment: new Prisma.Decimal(intDec.toFixed(2)) },
            }
          : {
              principalRepaid: { increment: new Prisma.Decimal(effectivePrincipalPaid.toFixed(2)) },
              totalInterestPaid: { increment: new Prisma.Decimal(intDec.toFixed(2)) },
            },
        include: { pledgedOrnaments: true },
      });
    });

    return NextResponse.json({ success: true, loan: mapDbGirviLoan(updated) });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("VALIDATION_ERROR:")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (msg.includes("DUPLICATE_SUBMISSION:") || msg.includes("CONFLICT_LOAN_CLOSED:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    return NextResponse.json(
      { error: "Failed to update Girvi loan.", details: String(error) },
      { status: 500 }
    );
  }
}
