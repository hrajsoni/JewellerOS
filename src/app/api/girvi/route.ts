import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  requirePermission,
  requireAnyPermission,
  authErrorResponse,
} from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import { assertLaunchModuleEnabled } from "@/lib/featureFlags";
import { GirviPolicyError } from "@/modules/girvi/interestPolicy";
import {
  createGirviLoanInTx,
  GirviConflictError,
  GirviNotFoundError,
  GirviPermissionError,
  GirviValidationError,
  processGirviPaymentOrReleaseInTx,
  serializeGirviLoan,
} from "@/modules/girvi/lifecycleService";

function handleGirviError(error: unknown, fallbackMessage: string) {
  const authErr = authErrorResponse(error);
  if (authErr) return authErr;

  if (error instanceof GirviPermissionError) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof GirviNotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }
  if (error instanceof GirviValidationError || error instanceof GirviPolicyError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof GirviConflictError) {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }

  const msg = String((error as any)?.message || error);
  if (msg.includes("VALIDATION_ERROR:")) {
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  if (msg.includes("LOAN_NOT_FOUND:")) {
    return NextResponse.json({ error: msg }, { status: 404 });
  }
  if (
    msg.includes("DUPLICATE_SUBMISSION:") ||
    msg.includes("CONFLICT_LOAN_CLOSED:") ||
    msg.includes("CONFLICT_PACKET_IN_USE:") ||
    (error as any)?.code === "P2002"
  ) {
    return NextResponse.json({ error: msg }, { status: 409 });
  }

  return NextResponse.json(
    { error: fallbackMessage, details: String(error) },
    { status: 500 }
  );
}

export async function GET(request: Request) {
  try {
    const session = await requireAnyPermission(request, ["MANAGE_GIRVI", "VIEW_OWNER_REPORTS"]);
    const flagGate = assertLaunchModuleEnabled("girvi");
    if (!flagGate.allowed) {
      return NextResponse.json(
        { error: flagGate.reason, code: "MODULE_DISABLED_BY_LAUNCH_FLAG" },
        { status: 403 }
      );
    }
    const tenantId = session.businessId;
    const url = new URL(request.url);
    const loanId = url.searchParams.get("loanId")?.trim();
    const loanNumber = url.searchParams.get("loanNumber")?.trim();

    if (loanId || loanNumber) {
      const loan = await prisma.girviLoan.findFirst({
        where: {
          businessId: tenantId,
          ...(loanId ? { id: loanId } : { loanNumber }),
        },
        include: {
          pledgedOrnaments: true,
          payments: { orderBy: { paidAt: "desc" } },
        } as any,
      });

      if (!loan) {
        return NextResponse.json(
          { error: "LOAN_NOT_FOUND: Girvi loan not found in your showroom." },
          { status: 404 }
        );
      }

      const serialized = serializeGirviLoan(loan);
      return NextResponse.json({
        success: true,
        loan: serialized,
        loans: [serialized],
      });
    }

    const loans = await prisma.girviLoan.findMany({
      where: { businessId: tenantId },
      include: {
        pledgedOrnaments: true,
        payments: { orderBy: { paidAt: "desc" } },
      } as any,
      orderBy: { startDate: "desc" },
      take: 200,
    });

    return NextResponse.json({
      success: true,
      loans: loans.map((l) => serializeGirviLoan(l)),
    });
  } catch (error) {
    return handleGirviError(error, "Failed to fetch Girvi loans.");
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

    const access = await checkFeatureAccess(businessId, "module.girvi");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Girvi module requires Growth or Enterprise plan." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);

    const created = await prisma.$transaction(async (tx) => {
      return createGirviLoanInTx(tx, session, body);
    });

    return NextResponse.json(
      { success: true, loan: serializeGirviLoan(created) },
      { status: 201 }
    );
  } catch (error) {
    return handleGirviError(error, "Failed to create Girvi loan.");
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

    const access = await checkFeatureAccess(businessId, "module.girvi");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Girvi module requires Growth or Enterprise plan." },
        { status: 403 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      return processGirviPaymentOrReleaseInTx(tx, session, body);
    });

    return NextResponse.json({
      success: true,
      loan: serializeGirviLoan(updated),
    });
  } catch (error) {
    return handleGirviError(error, "Failed to update Girvi loan.");
  }
}
