import { z } from "zod";
import prisma from "@/lib/prisma";
import { requirePermission } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  ApiContractError,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  validateWithSchema,
} from "@/lib/api/contracts";
import {
  createShareableCatalogueInTx,
  revokeShareableCatalogueInTx,
} from "@/lib/catalogue/shareService";

const SharePostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    title: z.string().min(2).max(150),
    description: z.string().max(500).optional(),
    itemIds: z.array(z.string().min(1)).min(1).max(100),
    showPrices: z.boolean().default(true),
    showAvailability: z.boolean().default(true),
    expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
  }),
  z.object({
    action: z.literal("revoke"),
    catalogueId: z.string().min(1),
  }),
]);

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requirePermission(request, "MANAGE_INVENTORY");
    const businessId = session.businessId;

    const [catalogues, enquiries] = await prisma.$transaction(async (tx) => {
      const cats = await (tx as any).shareableCatalogue.findMany({
        where: { businessId },
        orderBy: { createdAt: "desc" },
        take: 30,
      });
      const enqs = await (tx as any).catalogueEnquiry.findMany({
        where: { businessId },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return [cats, enqs] as const;
    });

    return apiSuccessResponse({ catalogues, enquiries }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/catalogue/share",
      fallbackMessage: "Failed to load shared catalogues.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_INVENTORY", rawBody);
    const businessId = session.businessId;
    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      throw new ApiContractError("ENTITLEMENT_RESTRICTED", access.reason || "Digital catalogue share restricted by subscription.");
    }
    const parsed = validateWithSchema(SharePostSchema, rawBody);

    const result = await prisma.$transaction(async (tx) => {
      if (parsed.action === "revoke") {
        const catalogue = await revokeShareableCatalogueInTx(tx, {
          businessId,
          catalogueId: parsed.catalogueId,
        });
        return { catalogue };
      }

      return createShareableCatalogueInTx(tx, {
        businessId,
        title: parsed.title,
        description: parsed.description,
        itemIds: parsed.itemIds,
        showPrices: parsed.showPrices,
        showAvailability: parsed.showAvailability,
        expiresInDays: parsed.expiresInDays,
        createdById: session.id || null,
      });
    });

    return apiSuccessResponse(result, {
      status: parsed.action === "create" ? 201 : 200,
      requestId,
    });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/catalogue/share",
      fallbackMessage: "Failed to manage catalogue share link.",
    });
  }
}
