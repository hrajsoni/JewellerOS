import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  parseFacetedSearchParams,
  buildFacetedSearchWhereClause,
  buildFacets,
} from "@/lib/search/facetedSearch";
import {
  requireMerchantSession,
  getSessionPermissions,
  requireBranchScope,
  authErrorResponse,
} from "@/lib/authSessionHelper";
import { redactRawStockForPermissions } from "@/lib/prismaMappers";

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const businessId = session.businessId;
    const perms = getSessionPermissions(session);
    const branchId = await requireBranchScope(request, session);

    const params = parseFacetedSearchParams(request.url);

    const where = buildFacetedSearchWhereClause({
      businessId,
      branchId,
      params,
    });

    const page = params.page || 1;
    const limit = params.limit || 50;
    const skip = (page - 1) * limit;

    const [items, totalCount, allTenantStock] = await Promise.all([
      prisma.stockItem.findMany({
        where,
        include: {
          product: true,
          variant: true,
          movements: {
            orderBy: { timestamp: "desc" },
            take: 3,
          },
        },
        orderBy: { dateAcquired: "desc" },
        skip,
        take: limit,
      }),
      prisma.stockItem.count({ where }),
      prisma.stockItem.findMany({
        where: { businessId, ...(branchId ? { branchId } : {}) },
        select: {
          metal: true,
          purityKey: true,
          status: true,
          product: {
            select: {
              category: true,
            },
          },
        },
      }),
    ]);

    const facets = buildFacets(allTenantStock);
    const sanitizedItems = items.map((row) => redactRawStockForPermissions(row, perms));

    return NextResponse.json({
      items: sanitizedItems,
      totalCount,
      facets,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      {
        error: "Failed to perform faceted product search.",
        details: String(error),
      },
      { status: 500 }
    );
  }
}
