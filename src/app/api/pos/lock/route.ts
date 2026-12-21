import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  requireMerchantSession,
  requireBranchScope,
  authErrorResponse,
} from "@/lib/authSessionHelper";
import {
  acquireItemCartLock,
  releaseItemCartLock,
  getItemLockStatus,
} from "@/lib/locking/lockService";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const session = await requireMerchantSession(req, body);
    const businessId = session.businessId;
    const branchId = await requireBranchScope(req, session, body);
    const { action, barcode, counterId, staffName, ttlSeconds } = body;

    if (!barcode) {
      return NextResponse.json({ error: "Barcode is required" }, { status: 400 });
    }

    if (branchId) {
      const stockItem = await prisma.stockItem.findUnique({
        where: { businessId_barcode: { businessId, barcode: String(barcode).trim() } },
        select: { branchId: true },
      });
      if (stockItem?.branchId && stockItem.branchId !== branchId) {
        return NextResponse.json(
          { error: `Security Exception: Cross-branch cart lock denied for branch '${stockItem.branchId}'.` },
          { status: 403 }
        );
      }
    }

    if (action === "status") {
      const status = getItemLockStatus(businessId, barcode);
      return NextResponse.json(status);
    }

    if (action === "release") {
      if (!counterId) {
        return NextResponse.json({ error: "counterId is required to release lock" }, { status: 400 });
      }
      const result = await releaseItemCartLock(businessId, barcode, counterId);
      return NextResponse.json(result);
    }

    // Default action: acquire lock
    if (!counterId) {
      return NextResponse.json({ error: "counterId is required to acquire lock" }, { status: 400 });
    }

    const result = await acquireItemCartLock(businessId, barcode, counterId, {
      staffName,
      ttlSeconds,
    });

    return NextResponse.json(result, { status: result.success ? 200 : 409 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error.message === "UNAUTHORIZED_NO_SESSION" || error.message?.includes("Merchant session required")) {
      return NextResponse.json({ error: "Unauthorized merchant session" }, { status: 401 });
    }
    return NextResponse.json(
      { error: error.message || "Lock operation failed" },
      { status: 500 }
    );
  }
}
