import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireMerchantSession, requirePermission, authErrorResponse } from "@/lib/authSessionHelper";

async function buildOnboardingChecklist(businessId: string) {
  const [biz, settings, branchesCount, ratesCount, stockCount, staffCount, accountsCount, invoicesCount] =
    await Promise.all([
      prisma.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          legalEntityName: true,
          gstin: true,
          city: true,
          address: true,
          onboardingChecklistJson: true,
        },
      }),
      prisma.showroomMasterSettings.findUnique({
        where: { businessId },
        select: { gstin: true, updatedAt: true },
      }),
      prisma.branch.count({ where: { businessId } }),
      prisma.metalRate.count({ where: { businessId } }),
      prisma.stockItem.count({ where: { businessId } }),
      prisma.staffMember.count({ where: { businessId } }),
      prisma.account.count({ where: { businessId } }),
      prisma.invoice.count({ where: { businessId } }),
    ]);

  const saved = ((biz?.onboardingChecklistJson as any) || {}) as {
    skippedSteps?: string[];
    completedManual?: string[];
  };
  const skipped = new Set(Array.isArray(saved.skippedSteps) ? saved.skippedSteps : []);
  const manual = new Set(Array.isArray(saved.completedManual) ? saved.completedManual : []);

  const steps = [
    {
      key: "profile",
      title: "Complete business profile",
      route: "/settings",
      completed: Boolean(biz?.name && biz?.address && biz.address !== "Showroom Vault") || manual.has("profile"),
      skipped: skipped.has("profile"),
    },
    {
      key: "gst",
      title: "Configure GST & invoice details",
      route: "/settings",
      completed: Boolean(biz?.gstin || settings?.gstin) || manual.has("gst"),
      skipped: skipped.has("gst"),
    },
    {
      key: "branch",
      title: "Confirm or add showroom branch",
      route: "/settings",
      completed: branchesCount >= 1 || manual.has("branch"),
      skipped: skipped.has("branch"),
    },
    {
      key: "rates",
      title: "Set gold and silver purities & rates",
      route: "/calculator",
      completed: ratesCount >= 2 || manual.has("rates"),
      skipped: skipped.has("rates"),
    },
    {
      key: "stock",
      title: "Add opening stock or import inventory",
      route: "/inventory",
      completed: stockCount >= 1 || manual.has("stock"),
      skipped: skipped.has("stock"),
    },
    {
      key: "staff",
      title: "Add employees and permissions",
      route: "/staff",
      completed: staffCount >= 1 || manual.has("staff"),
      skipped: skipped.has("staff"),
    },
    {
      key: "accounts",
      title: "Verify cash and bank accounts",
      route: "/accounts",
      completed: accountsCount >= 3 || manual.has("accounts"),
      skipped: skipped.has("accounts"),
    },
    {
      key: "first_bill",
      title: "Create your first product or bill",
      route: "/pos",
      completed: invoicesCount >= 1 || manual.has("first_bill"),
      skipped: skipped.has("first_bill"),
    },
  ];

  const completedCount = steps.filter((s) => s.completed || s.skipped).length;
  return {
    businessId,
    completedCount,
    totalCount: steps.length,
    progressPct: Math.round((completedCount / steps.length) * 100),
    steps,
  };
}

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const checklist = await buildOnboardingChecklist(session.businessId);
    return NextResponse.json({ success: true, checklist });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json({ error: "Failed to load onboarding checklist." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", body);
    const { stepKey, skipped, completed } = body;

    const biz = await prisma.business.findUnique({
      where: { id: session.businessId },
      select: { onboardingChecklistJson: true },
    });
    const prev = ((biz?.onboardingChecklistJson as any) || {}) as {
      skippedSteps?: string[];
      completedManual?: string[];
    };
    const skippedSet = new Set(Array.isArray(prev.skippedSteps) ? prev.skippedSteps : []);
    const manualSet = new Set(Array.isArray(prev.completedManual) ? prev.completedManual : []);

    if (stepKey) {
      if (typeof skipped === "boolean") {
        if (skipped) skippedSet.add(String(stepKey));
        else skippedSet.delete(String(stepKey));
      }
      if (typeof completed === "boolean") {
        if (completed) manualSet.add(String(stepKey));
        else manualSet.delete(String(stepKey));
      }
    }

    await prisma.business.update({
      where: { id: session.businessId },
      data: {
        onboardingChecklistJson: {
          skippedSteps: Array.from(skippedSet),
          completedManual: Array.from(manualSet),
        },
      },
    });

    const checklist = await buildOnboardingChecklist(session.businessId);
    return NextResponse.json({ success: true, checklist });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json({ error: "Failed to update onboarding checklist." }, { status: 500 });
  }
}
