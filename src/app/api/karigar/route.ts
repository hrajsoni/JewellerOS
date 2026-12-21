import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { mapDbKarigar, mapDbKarigarTxn, mapDbJobCard } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "MANAGE_KARIGAR");
    const tenantId = session.businessId;

    const [karigars, transactions, jobCards] = await Promise.all([
      prisma.karigar.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
      prisma.karigarTransaction.findMany({
        where: { karigar: { businessId: tenantId } },
        include: { karigar: { select: { name: true } } },
        orderBy: { date: "desc" },
        take: 200,
      }),
      prisma.jobCard.findMany({ where: { businessId: tenantId }, orderBy: { createdAt: "desc" }, take: 200 }),
    ]);

    return NextResponse.json({
      success: true,
      karigars: karigars.map(mapDbKarigar),
      transactions: transactions.map(mapDbKarigarTxn),
      jobCards: jobCards.map(mapDbJobCard),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch Karigar records.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_KARIGAR", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }
    const { action, payload = {} } = body;

    const access = await checkFeatureAccess(businessId, "module.karigar");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Karigar workshop module requires Growth or Enterprise plan." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);

    const effectiveKarigarId = payload?.karigarId || body?.karigarId;
    if (
      action === "issue_metal" ||
      action === "receive_ornament" ||
      action === "pay_labour" ||
      action === "create_job_card"
    ) {
      if (!effectiveKarigarId) {
        return NextResponse.json({ error: "karigarId is required for this Karigar operation." }, { status: 400 });
      }
      const ownedKarigar = await prisma.karigar.findFirst({
        where: { id: String(effectiveKarigarId), businessId },
      });
      if (!ownedKarigar) {
        return NextResponse.json(
          { error: "Security Exception: Karigar record not found in your showroom." },
          { status: 403 }
        );
      }
      if (!payload.karigarId) {
        payload.karigarId = ownedKarigar.id;
      }
    }

    const idemKey = payload.idempotencyKey || body.idempotencyKey;

    if (action === "add_karigar") {
      const created = await prisma.karigar.create({
        data: {
          businessId,
          name: payload.name,
          phone: payload.phone || "",
          workshopCity: payload.workshopCity || "Jaipur",
          specialty: payload.specialty || "General Jewellery",
        },
      });
      return NextResponse.json({ success: true, karigar: mapDbKarigar(created) }, { status: 201 });
    }

    if (action === "issue_metal") {
      const metalType = String(payload.metal || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
      const fine = Number(payload.fineWeight || 0);
      if (!Number.isFinite(fine) || fine <= 0) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Issued fine weight must be greater than 0g." },
          { status: 400 }
        );
      }

      const res = await prisma.$transaction(async (tx) => {
        if (idemKey) {
          const dup = await tx.karigarTransaction.findFirst({
            where: { karigarId: payload.karigarId, idempotencyKey: String(idemKey) } as any,
          });
          if (dup) {
            throw new Error("DUPLICATE_SUBMISSION: This Karigar issue key was already processed.");
          }
        }

        await tx.$executeRaw`
          SELECT id FROM "karigars" WHERE id = ${String(payload.karigarId)} AND "businessId" = ${businessId} FOR UPDATE
        `;

        const ownedKarigar = await tx.karigar.findFirst({
          where: { id: payload.karigarId, businessId },
          select: { id: true },
        });
        if (!ownedKarigar) {
          throw new Error("Security Exception: Karigar does not belong to this showroom.");
        }
        const karigar = await tx.karigar.update({
          where: { id: ownedKarigar.id },
          data:
            metalType === "SILVER"
              ? { pureSilverBalance: { increment: new Prisma.Decimal(fine) } }
              : { pureGoldBalanceGrams: { increment: new Prisma.Decimal(fine) } },
        });

        const txn = await tx.karigarTransaction.create({
          data: {
            karigarId: karigar.id,
            type: "ISSUE_METAL",
            metal: metalType,
            grossWeight: new Prisma.Decimal(payload.grossWeight || fine),
            netWeight: new Prisma.Decimal(fine),
            fineWeightDelta: new Prisma.Decimal(fine),
            ornamentName: payload.ornamentOrderName || undefined,
            notes: payload.notes || undefined,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            createdById: session.id,
          } as any,
          include: { karigar: { select: { name: true } } },
        });

        return { karigar, txn };
      });

      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: mapDbKarigarTxn(res.txn),
      });
    }

    if (action === "receive_ornament") {
      if (payload.inwardToStock !== false && (payload.inwardToStock || payload.ornamentName)) {
        const stockQuota = await checkUsageLimit(businessId, "limit.stock_items", 1);
        if (!stockQuota.allowed) {
          return NextResponse.json(
            { error: stockQuota.reason || "Stock inventory allowance reached for your plan tier." },
            { status: 403 }
          );
        }
      }

      const metalType = String(payload.metal || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
      const grossWeight = Number(payload.grossWeight || payload.netWeight || 0);
      const stoneWeight = Math.max(0, Number(payload.stoneWeight || 0));
      const netWeight = Number(
        payload.netWeight !== undefined ? payload.netWeight : Math.max(0, grossWeight - stoneWeight)
      );

      if (grossWeight < netWeight + stoneWeight - 0.001 || netWeight < 0) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Ornament netWeight + stoneWeight cannot exceed grossWeight." },
          { status: 400 }
        );
      }

      let fineReturned = Number(payload.fineReturned || 0);
      if (fineReturned <= 0 && netWeight > 0) {
        const purityStr = String(payload.purity || "22K").toUpperCase();
        let purityPercent = 0.9167;
        if (purityStr.includes("24K") || purityStr.includes("999")) purityPercent = 1.0;
        else if (purityStr.includes("22K") || purityStr.includes("916")) purityPercent = 0.9167;
        else if (purityStr.includes("18K") || purityStr.includes("750")) purityPercent = 0.75;
        else if (purityStr.includes("14K") || purityStr.includes("585")) purityPercent = 0.5833;
        else if (purityStr.includes("925")) purityPercent = 0.925;
        else if (parseFloat(purityStr) > 0) {
          const num = parseFloat(purityStr);
          purityPercent = num > 1 ? num / 100 : num;
        }
        fineReturned = Math.round(netWeight * purityPercent * 1000) / 1000;
      }

      const labourDueDec = new Decimal(String(payload.labourCharges ?? 0)).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
      );
      if (labourDueDec.isNegative()) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Labour charges cannot be negative." },
          { status: 400 }
        );
      }

      const res = await prisma.$transaction(async (tx) => {
        if (idemKey) {
          const dup = await tx.karigarTransaction.findFirst({
            where: { karigarId: payload.karigarId, idempotencyKey: String(idemKey) } as any,
          });
          if (dup) {
            throw new Error("DUPLICATE_SUBMISSION: This Karigar receipt key was already processed.");
          }
        }

        await tx.$executeRaw`
          SELECT id FROM "karigars" WHERE id = ${String(payload.karigarId)} AND "businessId" = ${businessId} FOR UPDATE
        `;

        const ownedKarigar = await tx.karigar.findFirst({
          where: { id: payload.karigarId, businessId },
          select: { id: true, name: true },
        });
        if (!ownedKarigar) {
          throw new Error("Security Exception: Karigar does not belong to this showroom.");
        }

        const karigar = await tx.karigar.update({
          where: { id: ownedKarigar.id },
          data: {
            ...(metalType === "SILVER"
              ? { pureSilverBalance: { decrement: new Prisma.Decimal(fineReturned) } }
              : { pureGoldBalanceGrams: { decrement: new Prisma.Decimal(fineReturned) } }),
            labourBalanceDue: { increment: new Prisma.Decimal(labourDueDec.toFixed(2)) },
          },
        });

        let voucherNumber: string | undefined;
        if (labourDueDec.gt(0)) {
          voucherNumber = await allocateFySequenceNumber(tx, businessId, "KGR");
          const debitAccount = payload.inwardToStock !== false ? "1040" : "4060";
          await postBalancedJournalEntry(tx, businessId, {
            voucherNumber,
            description: `Karigar Ornament Received from ${ownedKarigar.name}: ${payload.ornamentName || "Finished Ornament"}`,
            date: new Date(),
            idempotencyKey: idemKey ? `kgr-jv:${idemKey}` : undefined,
            createdById: session.id,
            lines: [
              { accountCode: debitAccount, debit: labourDueDec, credit: 0 },
              { accountCode: "2020", debit: 0, credit: labourDueDec },
            ],
          });
        }

        const txn = await tx.karigarTransaction.create({
          data: {
            karigarId: karigar.id,
            type: "RECEIVE_ORNAMENT",
            metal: metalType,
            grossWeight: new Prisma.Decimal(grossWeight || fineReturned),
            netWeight: new Prisma.Decimal(netWeight || fineReturned),
            fineWeightDelta: new Prisma.Decimal(-fineReturned),
            ornamentName: payload.ornamentName || "Finished Ornament",
            labourAmount: new Prisma.Decimal(labourDueDec.toFixed(2)),
            voucherNumber,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            createdById: session.id,
            notes: payload.notes || undefined,
          } as any,
          include: { karigar: { select: { name: true } } },
        });

        if (payload.inwardToStock !== false) {
          let product = await tx.product.findFirst({
            where: { businessId, name: payload.ornamentName || "Karigar Finished Ornament" },
          });
          if (!product) {
            product = await tx.product.create({
              data: {
                businessId,
                name: payload.ornamentName || "Karigar Finished Ornament",
                category: payload.category || "Rings",
                metal: metalType,
                defaultPurity: payload.purity || "22K",
                hsnCode: "7113",
              },
            });
          }

          const barcode = payload.barcode || `KAR-${Date.now()}-${Math.floor(Math.random() * 900)}`;
          await tx.stockItem.create({
            data: {
              businessId,
              branchId: session.branchId || undefined,
              productId: product.id,
              barcode,
              sku: payload.sku || barcode,
              title: payload.ornamentName || "Karigar Finished Ornament",
              metal: metalType,
              purityKey: payload.purity || "22K",
              grossWeight: new Prisma.Decimal(grossWeight || fineReturned),
              stoneWeight: new Prisma.Decimal(stoneWeight),
              otherDeductions: new Prisma.Decimal(0),
              netWeight: new Prisma.Decimal(netWeight || fineReturned),
              fineGoldEq: new Prisma.Decimal(fineReturned),
              makingValue: new Prisma.Decimal(15),
              acquisitionCost: new Prisma.Decimal(labourDueDec.toFixed(2)),
              trayLocation: "Showcase Tray #1",
              status: "IN_SHOWCASE",
              huid: payload.huid || undefined,
            },
          });
        }

        return { karigar, txn };
      });

      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: mapDbKarigarTxn(res.txn),
      });
    }

    if (action === "pay_labour") {
      const amtDec = new Decimal(String(payload.amount ?? 0)).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
      );
      if (!amtDec.isFinite() || amtDec.lte(0)) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Karigar labour payment amount must be positive." },
          { status: 400 }
        );
      }

      const paymentMode = payload.paymentMode || "Cash";
      const res = await prisma.$transaction(async (tx) => {
        if (idemKey) {
          const dup = await tx.karigarTransaction.findFirst({
            where: { karigarId: payload.karigarId, idempotencyKey: String(idemKey) } as any,
          });
          if (dup) {
            throw new Error("DUPLICATE_SUBMISSION: This Karigar labour payment key was already processed.");
          }
        }

        await tx.$executeRaw`
          SELECT id FROM "karigars" WHERE id = ${String(payload.karigarId)} AND "businessId" = ${businessId} FOR UPDATE
        `;

        const ownedKarigar = await tx.karigar.findFirst({
          where: { id: payload.karigarId, businessId },
          select: { id: true, name: true },
        });
        if (!ownedKarigar) {
          throw new Error("Security Exception: Karigar does not belong to this showroom.");
        }

        const voucherNumber = await allocateFySequenceNumber(tx, businessId, "KGR");
        const cashAcct = resolveCashBankAccountCode(paymentMode);

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Karigar Labour Settlement for ${ownedKarigar.name} via ${paymentMode}`,
          date: new Date(),
          idempotencyKey: idemKey ? `kgr-jv:${idemKey}` : undefined,
          createdById: session.id,
          lines: [
            { accountCode: "2020", debit: amtDec, credit: 0 },
            { accountCode: cashAcct, debit: 0, credit: amtDec },
          ],
        });

        const karigar = await tx.karigar.update({
          where: { id: ownedKarigar.id },
          data: { labourBalanceDue: { decrement: new Prisma.Decimal(amtDec.toFixed(2)) } },
        });

        const txn = await tx.karigarTransaction.create({
          data: {
            karigarId: karigar.id,
            type: "PAY_LABOUR",
            metal: "GOLD",
            fineWeightDelta: new Prisma.Decimal(0),
            paymentAmount: new Prisma.Decimal(amtDec.toFixed(2)),
            paymentMode,
            voucherNumber,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            createdById: session.id,
            notes: payload.notes || undefined,
          } as any,
          include: { karigar: { select: { name: true } } },
        });

        return { karigar, txn };
      });

      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: mapDbKarigarTxn(res.txn),
      });
    }

    if (action === "create_job_card") {
      const jcNum = payload.jobCardNumber || `JC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const created = await prisma.jobCard.create({
        data: {
          businessId,
          karigarId: payload.karigarId,
          jobCardNumber: jcNum,
          karigarName: payload.karigarName || "Artisan",
          customerName: payload.customerName || undefined,
          customerPhone: payload.customerPhone || undefined,
          category: payload.category || "Rings",
          title: payload.title || "Custom Karigar Piece",
          description: payload.description || "",
          metal: String(payload.metal || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
          targetGrossWeight: new Prisma.Decimal(payload.targetGrossWeight || 0),
          targetNetWeight: new Prisma.Decimal(payload.targetNetWeight || 0),
          purity: payload.purity || "22K (916)",
          issuedFineWeightGrams: new Prisma.Decimal(payload.issuedFineWeightGrams || 0),
          expectedDeliveryDate: new Date(payload.expectedDeliveryDate || Date.now() + 7 * 86400000),
          labourRate: new Prisma.Decimal(payload.labourRate || 450),
          labourType: payload.labourType || "per_gram",
          allowedWastagePercent: new Prisma.Decimal(payload.allowedWastagePercent || 1.2),
        },
      });
      return NextResponse.json({ success: true, jobCard: mapDbJobCard(created) }, { status: 201 });
    }

    return NextResponse.json({ error: "Unsupported Karigar action" }, { status: 400 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("VALIDATION_ERROR:")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (msg.includes("DUPLICATE_SUBMISSION:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.includes("allowance reached")) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Failed to persist Karigar action.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_KARIGAR", body);
    const businessId = session.businessId;

    const access = await checkFeatureAccess(businessId, "module.karigar");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Karigar workshop module requires Growth or Enterprise plan." },
        { status: 403 }
      );
    }

    const { jobCardId, status, huid } = body;
    if (!jobCardId || !status) {
      return NextResponse.json({ error: "jobCardId and status required" }, { status: 400 });
    }
    const existing = await prisma.jobCard.findFirst({
      where: { id: jobCardId, businessId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Job card not found." }, { status: 404 });
    }
    const updated = await prisma.jobCard.update({
      where: { id: existing.id },
      data: {
        status,
        ...(huid ? { huid } : {}),
        ...(status === "completed" || status === "delivered" ? { completedAt: new Date() } : {}),
      },
    });
    return NextResponse.json({ success: true, jobCard: mapDbJobCard(updated) });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to update Job Card status.", details: String(error) },
      { status: 500 }
    );
  }
}
