import prisma from "@/lib/prisma";
import {
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
} from "@/lib/api/contracts";
import { getPublicRepairStatusInTx } from "@/lib/portals/externalPortalService";

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const requestId = getOrCreateRequestId(request);
  try {
    const { token } = await context.params;
    const status = await prisma.$transaction((tx) => getPublicRepairStatusInTx(tx, token));
    return apiSuccessResponse({ repair: status }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/public/repair/[token]",
      fallbackMessage: "Failed to load repair tracking status.",
    });
  }
}
