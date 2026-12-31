import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { mapDbKarigar, mapDbKarigarTxn, mapDbJobCard } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import { assertLaunchModuleEnabled } from "@/lib/featureFlags";
import { buildAllKarigarReconciliations } from "@/modules/karigar/reconciliation";
import {
  BulkLotConflictError,
  adjustWastageInTransaction,
  createJobCardInTransaction,
  issueMetalInTransaction,
  payLabourInTransaction,
  receiveOrnamentInTransaction,
  returnScrapInTransaction,
  type KarigarServiceContext,
} from "@/modules/karigar/service";
import type { JobCard, KarigarTransaction, KarigarTransactionType } from "@/modules/karigar/types";

const TXN_TYPE_MAP: Record<string, KarigarTransactionType> = {
  ISSUE_METAL: "issue_metal",
  RECEIVE_ORNAMENT: "receive_ornament",
  PAY_LABOUR: "labour_payment",
  RETURN_SCRAP: "return_scrap",
  WASTAGE_ADJUSTMENT: "wastage_adjustment",
};

function serializeKarigarTxn(t: any): KarigarTransaction {
  const base = mapDbKarigarTxn(t);
  return {
    ...base,
    type: TXN_TYPE_MAP[String(t.type || "").toUpperCase()] || base.type,
    jobCardId: t.jobCardId || undefined,
    wastageGrams: t.wastageGrams != null ? Number(t.wastageGrams) : undefined,
    wastageApprovedById: t.wastageApprovedById || undefined,
    huid: t.huid || undefined,
    voucherNumber: t.voucherNumber || undefined,
    paymentMode: t.paymentMode || undefined,
  };
}

function serializeJobCard(j: any): JobCard {
  const base = mapDbJobCard(j);
  return {
    ...base,
    returnedFineWeightGrams:
      j.returnedFineWeightGrams != null ? Number(j.returnedFineWeightGrams) : 0,
  };
}

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "MANAGE_KARIGAR");
    const flagGate = assertLaunchModuleEnabled("karigar");
    if (!flagGate.allowed) {
      return NextResponse.json(
        { error: flagGate.reason, code: "MODULE_DISABLED_BY_LAUNCH_FLAG" },
        { status: 403 }
      );
    }
    const tenantId = session.businessId;

    const [karigarsRaw, transactionsRaw, jobCardsRaw] = await Promise.all([
      prisma.karigar.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
      prisma.karigarTransaction.findMany({
        where: { karigar: { businessId: tenantId } },
        include: { karigar: { select: { name: true } } },
        orderBy: { date: "desc" },
        take: 300,
      }),
      prisma.jobCard.findMany({
        where: { businessId: tenantId },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
    ]);

    const karigars = karigarsRaw.map(mapDbKarigar);
    const transactions = transactionsRaw.map(serializeKarigarTxn);
    const jobCards = jobCardsRaw.map(serializeJobCard);
    const reconciliations = buildAllKarigarReconciliations(karigars, transactions, jobCards);

    return NextResponse.json({
      success: true,
      karigars,
      transactions,
      jobCards,
      reconciliations,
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
    const karigarScopedActions = new Set([
      "issue_metal",
      "receive_ornament",
      "return_scrap",
      "wastage_adjustment",
      "pay_labour",
      "create_job_card",
    ]);

    if (karigarScopedActions.has(action)) {
      if (!effectiveKarigarId) {
        return NextResponse.json(
          { error: "karigarId is required for this Karigar operation." },
          { status: 400 }
        );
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
    if (idemKey && !payload.idempotencyKey) {
      payload.idempotencyKey = idemKey;
    }

    const ctx: KarigarServiceContext = {
      businessId,
      userId: session.id,
      branchId: session.branchId ?? null,
      role: session.role,
      permissions: session.permissions,
    };

    if (action === "add_karigar") {
      if (!payload.name || !String(payload.name).trim()) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Karigar name is required." },
          { status: 400 }
        );
      }
      const created = await prisma.karigar.create({
        data: {
          businessId,
          name: String(payload.name).trim(),
          phone: payload.phone || "",
          workshopCity: payload.workshopCity || "Jaipur",
          specialty: payload.specialty || "General Jewellery",
        },
      });
      return NextResponse.json({ success: true, karigar: mapDbKarigar(created) }, { status: 201 });
    }

    if (action === "issue_metal") {
      const res = await prisma.$transaction((tx) => issueMetalInTransaction(tx, ctx, payload));
      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: serializeKarigarTxn(res.txn),
        jobCard: res.jobCard ? serializeJobCard(res.jobCard) : undefined,
      });
    }

    if (action === "receive_ornament") {
      const res = await prisma.$transaction(async (tx) => {
        if (payload.inwardToStock !== false && (payload.inwardToStock || payload.ornamentName)) {
          const stockQuota = await checkUsageLimit(businessId, "limit.stock_items", 1, tx);
          if (!stockQuota.allowed) {
            throw new Error(`QUOTA_BLOCKED:${stockQuota.reason || "Stock inventory allowance reached for your plan tier."}`);
          }
        }
        return receiveOrnamentInTransaction(tx, ctx, payload);
      });
      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: serializeKarigarTxn(res.txn),
        jobCard: res.jobCard ? serializeJobCard(res.jobCard) : undefined,
        stockItem: res.stockItem
          ? {
              id: res.stockItem.id,
              barcode: res.stockItem.barcode,
              sku: res.stockItem.sku,
              huid: res.stockItem.huid || undefined,
              status: res.stockItem.status,
            }
          : undefined,
      });
    }

    if (action === "return_scrap") {
      const res = await prisma.$transaction((tx) => returnScrapInTransaction(tx, ctx, payload));
      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: serializeKarigarTxn(res.txn),
        jobCard: res.jobCard ? serializeJobCard(res.jobCard) : undefined,
      });
    }

    if (action === "wastage_adjustment") {
      const res = await prisma.$transaction((tx) => adjustWastageInTransaction(tx, ctx, payload));
      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: serializeKarigarTxn(res.txn),
        jobCard: res.jobCard ? serializeJobCard(res.jobCard) : undefined,
      });
    }

    if (action === "pay_labour") {
      const res = await prisma.$transaction((tx) => payLabourInTransaction(tx, ctx, payload));
      return NextResponse.json({
        success: true,
        karigar: mapDbKarigar(res.karigar),
        transaction: serializeKarigarTxn(res.txn),
      });
    }

    if (action === "create_job_card") {
      const created = await prisma.$transaction((tx) =>
        createJobCardInTransaction(tx, ctx, payload)
      );
      return NextResponse.json(
        { success: true, jobCard: serializeJobCard(created) },
        { status: 201 }
      );
    }

    return NextResponse.json({ error: "Unsupported Karigar action" }, { status: 400 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("QUOTA_BLOCKED:")) {
      return NextResponse.json({ error: msg.replace("QUOTA_BLOCKED:", "").trim() }, { status: 403 });
    }
    if (msg.includes("VALIDATION_ERROR:")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (
      error instanceof BulkLotConflictError ||
      msg.includes("DUPLICATE_SUBMISSION:") ||
      msg.includes("CONFLICT_VAULT_CUSTODY:") ||
      msg.includes("CONFLICT_CUSTODY_BALANCE:")
    ) {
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
        ...(huid ? { huid: String(huid).trim().toUpperCase() } : {}),
        ...(status === "completed" || status === "delivered" ? { completedAt: new Date() } : {}),
      },
    });
    return NextResponse.json({ success: true, jobCard: serializeJobCard(updated) });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to update Job Card status.", details: String(error) },
      { status: 500 }
    );
  }
}
