import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { resolveRequestBusinessId, requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);

    const rates = await prisma.metalRate.findMany({
      where: { businessId: tenantId },
      orderBy: { effectiveAt: "desc" },
      take: 20,
    });

    return NextResponse.json({ success: true, rates });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch metal rates from database.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_METAL_RATES", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }
    const {
      rates = [],
      updatedById,
      source = "MANUAL",
      notes,
    } = body;

    const access = await checkFeatureAccess(businessId, "module.metal_rates");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Metal rates module disabled for current subscription status." },
        { status: 403 }
      );
    }

    if (!Array.isArray(rates) || rates.length === 0) {
      return NextResponse.json(
        { error: "Rates array must contain at least one metal rate entry." },
        { status: 400 }
      );
    }

    const createdRates = await prisma.$transaction(async (tx) => {
      const records = [];
      for (const r of rates) {
        const created = await tx.metalRate.create({
          data: {
            businessId,
            metal: r.metal || "GOLD",
            purityKey: r.purityKey || r.purity || "24K",
            purityPercent: new Prisma.Decimal(r.purityPercent || 1.0),
            sellingRate: new Prisma.Decimal(r.sellingRate || r.rate),
            purchaseRate: new Prisma.Decimal(r.purchaseRate || (r.sellingRate || r.rate) * 0.97),
            updatedById: updatedById || undefined,
            source,
            notes: notes || undefined,
          },
        });
        records.push(created);
      }

      // Record audit log
      await tx.auditLog.create({
        data: {
          userId: updatedById || undefined,
          action: "UPDATE_METAL_RATES",
          entityType: "METAL_RATE",
          entityId: businessId,
          newData: { ratesCount: rates.length, source, notes },
        },
      });

      return records;
    });

    return NextResponse.json({ success: true, count: createdRates.length, rates: createdRates }, { status: 201 });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to persist metal rates.", details: String(error) },
      { status: 500 }
    );
  }
}
