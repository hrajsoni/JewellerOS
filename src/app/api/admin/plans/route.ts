import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAdminSession } from "@/lib/adminAuth";
import { Prisma } from "@prisma/client";

export async function GET(request: Request) {
  const auth = await requireAdminSession(request);
  if ("error" in auth) return auth.error;

  try {
    const plans = await prisma.plan.findMany({
      orderBy: { sortOrder: "asc" },
      include: {
        entitlements: true,
        versions: { orderBy: { version: "desc" }, take: 5 },
        _count: {
          select: { subscriptions: true },
        },
      },
    });

    return NextResponse.json({ plans });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch plans.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminSession(request, ["SUPER_ADMIN", "BILLING_OPS"]);
  if ("error" in auth) return auth.error;

  try {
    const body = await request.json();
    const { name, slug, description, badge, monthlyPrice, yearlyPrice, trialDays = 14, entitlements, isPublished } = body;

    if (!name || !slug || monthlyPrice === undefined) {
      return NextResponse.json(
        { error: "Name, slug, and monthly price are required." },
        { status: 400 }
      );
    }

    const plan = await prisma.$transaction(async (tx) => {
      const created = await tx.plan.create({
        data: {
          name: String(name).trim(),
          slug: String(slug).trim().toLowerCase(),
          description: description ? String(description).trim() : null,
          badge: badge ? String(badge).trim() : null,
          monthlyPrice: new Prisma.Decimal(monthlyPrice),
          yearlyPrice: yearlyPrice ? new Prisma.Decimal(yearlyPrice) : null,
          trialDays: Number(trialDays) || 14,
          isPublished: Boolean(isPublished),
          entitlements: entitlements && Array.isArray(entitlements)
            ? {
                create: entitlements.map((e: any) => ({
                  featureKey: e.featureKey,
                  enabled: Boolean(e.enabled),
                  limitValue: e.limitValue !== undefined ? Number(e.limitValue) : null,
                  unit: e.unit || null,
                })),
              }
            : undefined,
        },
        include: { entitlements: true },
      });

      try {
        await (tx as any).planVersion.create({
          data: {
            planId: created.id,
            version: 1,
            name: created.name,
            monthlyPrice: created.monthlyPrice,
            quarterlyPrice: created.quarterlyPrice,
            yearlyPrice: created.yearlyPrice,
            entitlementsJson: created.entitlements,
            createdById: auth.session.id,
          },
        });
      } catch {}

      await tx.platformAuditLog.create({
        data: {
          adminId: auth.session.id,
          action: "PLAN_CREATED",
          targetType: "Plan",
          targetId: created.id,
          details: { name: created.name, slug: created.slug, monthlyPrice: Number(monthlyPrice) },
        },
      });

      return created;
    });

    return NextResponse.json({ success: true, plan });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to create plan.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminSession(request, ["SUPER_ADMIN", "BILLING_OPS"]);
  if ("error" in auth) return auth.error;

  try {
    const body = await request.json();
    const { id, name, description, badge, monthlyPrice, quarterlyPrice, yearlyPrice, trialDays, isPublished, isArchived, entitlements } = body;

    if (!id) {
      return NextResponse.json({ error: "Plan id is required." }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.plan.findUnique({
        where: { id: String(id) },
        include: { entitlements: true },
      });
      if (!existing) throw new Error("Plan not found.");

      const saved = await tx.plan.update({
        where: { id: existing.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(description !== undefined ? { description: description ? String(description).trim() : null } : {}),
          ...(badge !== undefined ? { badge: badge ? String(badge).trim() : null } : {}),
          ...(monthlyPrice !== undefined ? { monthlyPrice: new Prisma.Decimal(monthlyPrice) } : {}),
          ...(quarterlyPrice !== undefined ? { quarterlyPrice: quarterlyPrice !== null ? new Prisma.Decimal(quarterlyPrice) : null } : {}),
          ...(yearlyPrice !== undefined ? { yearlyPrice: yearlyPrice !== null ? new Prisma.Decimal(yearlyPrice) : null } : {}),
          ...(trialDays !== undefined ? { trialDays: Number(trialDays) } : {}),
          ...(typeof isPublished === "boolean" ? { isPublished } : {}),
          ...(typeof isArchived === "boolean" ? { isArchived } : {}),
        },
      });

      if (Array.isArray(entitlements)) {
        for (const e of entitlements) {
          await tx.planEntitlement.upsert({
            where: { planId_featureKey: { planId: saved.id, featureKey: String(e.featureKey) } },
            update: {
              enabled: Boolean(e.enabled),
              limitValue: e.limitValue !== undefined && e.limitValue !== null ? Number(e.limitValue) : null,
              unit: e.unit || null,
            },
            create: {
              planId: saved.id,
              featureKey: String(e.featureKey),
              enabled: Boolean(e.enabled),
              limitValue: e.limitValue !== undefined && e.limitValue !== null ? Number(e.limitValue) : null,
              unit: e.unit || null,
            },
          });
        }
      }

      const fresh = await tx.plan.findUnique({
        where: { id: saved.id },
        include: { entitlements: true },
      });

      try {
        const latestVer = await (tx as any).planVersion.findFirst({
          where: { planId: saved.id },
          orderBy: { version: "desc" },
        });
        await (tx as any).planVersion.create({
          data: {
            planId: saved.id,
            version: (latestVer?.version || 0) + 1,
            name: fresh!.name,
            monthlyPrice: fresh!.monthlyPrice,
            quarterlyPrice: fresh!.quarterlyPrice,
            yearlyPrice: fresh!.yearlyPrice,
            entitlementsJson: fresh!.entitlements,
            createdById: auth.session.id,
          },
        });
      } catch {}

      await tx.platformAuditLog.create({
        data: {
          adminId: auth.session.id,
          action: "PLAN_UPDATED",
          targetType: "Plan",
          targetId: saved.id,
          details: {
            previousMonthly: Number(existing.monthlyPrice),
            newMonthly: Number(fresh!.monthlyPrice),
            isArchived: fresh!.isArchived,
          },
        },
      });

      return fresh;
    });

    return NextResponse.json({ success: true, plan: updated });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to update plan." },
      { status: 400 }
    );
  }
}
