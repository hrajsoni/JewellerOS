import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { resolveRequestBusinessId, requirePermission } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  ApiContractError,
  PaginationQuerySchema,
  RateUpdateSchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  parseQueryParams,
  validateWithSchema,
} from "@/lib/api/contracts";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const query = parseQueryParams(request, PaginationQuerySchema);
    const tenantId = await resolveRequestBusinessId(request);

    const rates = await prisma.metalRate.findMany({
      where: { businessId: tenantId },
      orderBy: { effectiveAt: "desc" },
      take: query.limit ?? 20,
      ...(query.offset !== undefined
        ? { skip: query.offset }
        : query.page !== undefined
          ? { skip: (query.page - 1) * (query.limit ?? 20) }
          : {}),
    });

    return apiSuccessResponse({ rates }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/rates",
      fallbackMessage: "Failed to fetch metal rates from database.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_METAL_RATES", rawBody);
    const businessId = session.businessId;
    if (rawBody?.businessId && rawBody.businessId !== businessId) {
      throw new ApiContractError(
        "FORBIDDEN",
        "Cross-tenant businessId mismatch is strictly forbidden."
      );
    }

    const access = await checkFeatureAccess(businessId, "module.metal_rates");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Metal rates module disabled for current subscription status."
      );
    }

    const body = validateWithSchema(RateUpdateSchema, rawBody);
    const {
      rates,
      updatedById,
      source = "MANUAL",
      notes,
    } = body;

    const createdRates = await prisma.$transaction(async (tx) => {
      const records = [];
      for (const r of rates) {
        const selling = r.sellingRate ?? r.rate!;
        const purchase = r.purchaseRate ?? selling * 0.97;
        const created = await tx.metalRate.create({
          data: {
            businessId,
            metal: (r.metal || "GOLD") as any,
            purityKey: r.purityKey || r.purity || "24K",
            purityPercent: new Prisma.Decimal(r.purityPercent || 1.0),
            sellingRate: new Prisma.Decimal(selling),
            purchaseRate: new Prisma.Decimal(purchase),
            updatedById: updatedById || undefined,
            source: source || "MANUAL",
            notes: notes || undefined,
          },
        });
        records.push(created);
      }

      await tx.auditLog.create({
        data: {
          userId: updatedById || undefined,
          action: "UPDATE_METAL_RATES",
          entityType: "METAL_RATE",
          entityId: businessId,
          newData: { ratesCount: rates.length, source: source || "MANUAL", notes },
        },
      });

      return records;
    });

    return apiSuccessResponse(
      { count: createdRates.length, rates: createdRates },
      { status: 201, requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/rates",
      fallbackMessage: "Failed to persist metal rates.",
    });
  }
}
