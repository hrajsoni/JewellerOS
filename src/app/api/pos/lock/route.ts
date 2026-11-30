import { NextRequest, NextResponse } from "next/server";
import { requireMerchantBusinessId } from "@/lib/authSessionHelper";
import {
  acquireItemCartLock,
  releaseItemCartLock,
  getItemLockStatus,
} from "@/lib/locking/lockService";

export async function POST(req: NextRequest) {
  try {
    const businessId = await requireMerchantBusinessId(req);
    const body = await req.json();
    const { action, barcode, counterId, staffName, ttlSeconds } = body;

    if (!barcode) {
      return NextResponse.json({ error: "Barcode is required" }, { status: 400 });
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
    if (error.message === "UNAUTHORIZED_NO_SESSION" || error.message?.includes("Merchant session required")) {
      return NextResponse.json({ error: "Unauthorized merchant session" }, { status: 401 });
    }
    return NextResponse.json(
      { error: error.message || "Lock operation failed" },
      { status: 500 }
    );
  }
}
