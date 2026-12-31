import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  authErrorResponse,
  requireAnyPermission,
  requirePermission,
} from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import { assertLaunchModuleEnabled } from "@/lib/featureFlags";
import {
  createBookingInTransaction,
  createRepairInTransaction,
  DuplicateRedemptionError,
  DuplicateSubmissionError,
  enrichBookingResponse,
  enrichRepairResponse,
  RecordNotFoundError,
  RepairBookingValidationError,
  StateTransitionError,
  TenantSecurityError,
  updateBookingInTransaction,
  updateRepairInTransaction,
} from "./service";

export interface RepairsRouteDeps {
  db?: any;
  ensureBusinessRecord?: (businessId: string) => Promise<any>;
  checkFeatureAccess?: (businessId: string, featureKey: string) => Promise<{ allowed: boolean; reason?: string }>;
}

function mapDomainErrorResponse(error: unknown): NextResponse | null {
  const authErr = authErrorResponse(error);
  if (authErr) return authErr;

  if (error instanceof TenantSecurityError) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof RecordNotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }
  if (
    error instanceof DuplicateSubmissionError ||
    error instanceof DuplicateRedemptionError ||
    error instanceof StateTransitionError
  ) {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }
  if (error instanceof RepairBookingValidationError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const msg = error instanceof Error ? error.message : String(error || "");
  if (msg.includes("DUPLICATE_SUBMISSION:") || msg.includes("DUPLICATE_REDEMPTION:") || msg.includes("INVALID_STATE_TRANSITION:")) {
    return NextResponse.json({ error: msg }, { status: 409 });
  }
  if (msg.includes("NOT_FOUND:")) {
    return NextResponse.json({ error: msg }, { status: 404 });
  }
  if (msg.includes("VALIDATION_ERROR:")) {
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  return null;
}

export function createRepairsRouteHandlers(deps: RepairsRouteDeps = {}) {
  const db = deps.db ?? prisma;
  const ensureBiz = deps.ensureBusinessRecord ?? ensureBusinessRecord;
  const checkAccess = deps.checkFeatureAccess ?? checkFeatureAccess;

  async function GET(request: Request) {
    try {
      const session = await requireAnyPermission(request, [
        "MANAGE_REPAIRS",
        "FINALIZE_RETAIL_BILL",
        "MANAGE_INVENTORY",
      ]);
      const flagGate = assertLaunchModuleEnabled("repairs");
      if (!flagGate.allowed) {
        return NextResponse.json(
          { error: flagGate.reason, code: "MODULE_DISABLED_BY_LAUNCH_FLAG" },
          { status: 403 }
        );
      }
      const tenantId = session.businessId;

      const [repairs, bookings] = await Promise.all([
        db.repairJob.findMany({
          where: { businessId: tenantId },
          include: {
            customer: { select: { id: true, email: true } },
            payments: { orderBy: { paidAt: "desc" } },
          },
          orderBy: { intakeDate: "desc" },
        }),
        db.customBookingOrder.findMany({
          where: { businessId: tenantId },
          include: {
            customer: { select: { id: true, email: true } },
            payments: { orderBy: { paidAt: "desc" } },
          },
          orderBy: { createdAt: "desc" },
        }),
      ]);

      return NextResponse.json({
        success: true,
        repairs: repairs.map((r: any) => enrichRepairResponse(r)),
        bookings: bookings.map((b: any) => enrichBookingResponse(b)),
      });
    } catch (error) {
      const mapped = mapDomainErrorResponse(error);
      if (mapped) return mapped;
      return NextResponse.json(
        { error: "Failed to fetch repairs & bookings.", details: String(error) },
        { status: 500 }
      );
    }
  }

  async function POST(request: Request) {
    try {
      const body = await request.json();
      const session = await requireAnyPermission(
        request,
        ["MANAGE_REPAIRS", "FINALIZE_RETAIL_BILL"],
        body
      );
      const resolvedBusinessId = session.businessId;
      const payloadBusinessId = body?.payload?.businessId || body?.payload?.tenantId;
      if (
        (body?.businessId && body.businessId !== resolvedBusinessId) ||
        (payloadBusinessId && payloadBusinessId !== resolvedBusinessId)
      ) {
        return NextResponse.json(
          { error: "Cross-tenant businessId mismatch is strictly forbidden." },
          { status: 403 }
        );
      }

      const access = await checkAccess(resolvedBusinessId, "module.pos");
      if (!access.allowed) {
        return NextResponse.json(
          { error: access.reason || "Repairs & custom orders disabled for your current plan." },
          { status: 403 }
        );
      }

      await ensureBiz(resolvedBusinessId);
      const { action = "create_repair", payload = {} } = body;
      const mergedPayload = {
        ...payload,
        ...(body.idempotencyKey && !payload.idempotencyKey
          ? { idempotencyKey: body.idempotencyKey }
          : {}),
      };

      const ctx = {
        businessId: resolvedBusinessId,
        branchId: session.branchId ?? null,
        userId: session.id,
      };

      if (action === "create_booking") {
        const created = await db.$transaction((tx: any) =>
          createBookingInTransaction(tx, ctx, mergedPayload)
        );
        return NextResponse.json(
          { success: true, booking: enrichBookingResponse(created) },
          { status: 201 }
        );
      }

      if (action !== "create_repair") {
        return NextResponse.json(
          { error: `VALIDATION_ERROR: Unsupported POST action '${action}'.` },
          { status: 400 }
        );
      }

      const created = await db.$transaction((tx: any) =>
        createRepairInTransaction(tx, ctx, mergedPayload)
      );
      return NextResponse.json(
        { success: true, repair: enrichRepairResponse(created) },
        { status: 201 }
      );
    } catch (error) {
      const mapped = mapDomainErrorResponse(error);
      if (mapped) return mapped;
      return NextResponse.json(
        { error: "Failed to save repair/booking record.", details: String(error) },
        { status: 500 }
      );
    }
  }

  async function PATCH(request: Request) {
    try {
      const body = await request.json();
      const session = await requirePermission(request, "MANAGE_REPAIRS", body);
      const businessId = session.businessId;
      if (body?.businessId && body.businessId !== businessId) {
        return NextResponse.json(
          { error: "Cross-tenant businessId mismatch is strictly forbidden." },
          { status: 403 }
        );
      }

      const access = await checkAccess(businessId, "module.pos");
      if (!access.allowed) {
        return NextResponse.json(
          { error: access.reason || "Repairs & custom orders disabled for your current plan." },
          { status: 403 }
        );
      }

      const action = String(body.action || "update_repair");
      const ctx = {
        businessId,
        branchId: session.branchId ?? null,
        userId: session.id,
      };

      if (
        action === "update_booking" ||
        action === "cancel_booking" ||
        action === "record_booking_deposit" ||
        action === "adjust_booking" ||
        action === "redeem_booking"
      ) {
        const updated = await db.$transaction((tx: any) =>
          updateBookingInTransaction(tx, ctx, { ...body, action })
        );
        return NextResponse.json({
          success: true,
          booking: enrichBookingResponse(updated),
        });
      }

      if (
        action === "update_repair" ||
        action === "cancel_repair" ||
        action === "record_repair_deposit" ||
        action === "adjust_repair" ||
        action === "settle_repair"
      ) {
        const result = await db.$transaction((tx: any) =>
          updateRepairInTransaction(tx, ctx, { ...body, action })
        );
        return NextResponse.json({
          success: true,
          repair: enrichRepairResponse(result.repair, {
            cancelReason: (result as any).cancelReason,
          }),
        });
      }

      return NextResponse.json(
        { error: `VALIDATION_ERROR: Unsupported PATCH action '${action}'.` },
        { status: 400 }
      );
    } catch (error) {
      const mapped = mapDomainErrorResponse(error);
      if (mapped) return mapped;
      return NextResponse.json(
        { error: "Failed to update repair/booking status.", details: String(error) },
        { status: 500 }
      );
    }
  }

  return { GET, POST, PATCH };
}
