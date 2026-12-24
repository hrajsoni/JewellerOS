import prisma from "@/lib/prisma";
import { requirePermission, requireBranchScope } from "@/lib/authSessionHelper";
import {
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
} from "@/lib/api/contracts";
import { computeOwnerExceptionsInTx } from "@/lib/reports/ownerExceptionsService";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS");
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session);

    const summary = await prisma.$transaction((tx) =>
      computeOwnerExceptionsInTx(tx, businessId, scopedBranchId)
    );

    return apiSuccessResponse({ ...summary }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/owner-exceptions",
      fallbackMessage: "Failed to compute owner exception dashboard metrics.",
    });
  }
}
