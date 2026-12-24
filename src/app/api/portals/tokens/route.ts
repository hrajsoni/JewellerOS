import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireMerchantSession, requirePermission } from "@/lib/authSessionHelper";
import {
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  validateWithSchema,
} from "@/lib/api/contracts";
import {
  issueKarigarPortalTokenInTx,
  issueRepairTrackingTokenInTx,
} from "@/lib/portals/externalPortalService";

const TokenIssueSchema = z.discriminatedUnion("portalType", [
  z.object({
    portalType: z.literal("REPAIR_TRACKING"),
    repairJobId: z.string().min(1),
    publicNotes: z.string().max(400).optional(),
  }),
  z.object({
    portalType: z.literal("KARIGAR_PORTAL"),
    karigarId: z.string().min(1),
    label: z.string().max(100).optional(),
    expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
  }),
]);

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requireMerchantSession(request, rawBody);
    const businessId = session.businessId;
    const parsed = validateWithSchema(TokenIssueSchema, rawBody);

    if (parsed.portalType === "KARIGAR_PORTAL") {
      await requirePermission(request, "MANAGE_KARIGAR", rawBody);
    }

    const result = await prisma.$transaction(async (tx) => {
      if (parsed.portalType === "REPAIR_TRACKING") {
        return issueRepairTrackingTokenInTx(tx, {
          businessId,
          repairJobId: parsed.repairJobId,
          publicNotes: parsed.publicNotes,
        });
      }
      return issueKarigarPortalTokenInTx(tx, {
        businessId,
        karigarId: parsed.karigarId,
        label: parsed.label,
        expiresInDays: parsed.expiresInDays,
        createdById: session.id || null,
      });
    });

    return apiSuccessResponse(result, { status: 201, requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/portals/tokens",
      fallbackMessage: "Failed to issue external portal link.",
    });
  }
}
