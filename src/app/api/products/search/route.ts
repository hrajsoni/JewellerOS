import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  parseFacetedSearchParams,
  executeFacetedStockSearch,
} from "@/lib/search/facetedSearch";
import {
  requireMerchantSession,
  getSessionPermissions,
  requireBranchScope,
  authErrorResponse,
} from "@/lib/authSessionHelper";

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const businessId = session.businessId;
    const perms = getSessionPermissions(session);
    const branchId = await requireBranchScope(request, session);

    const params = parseFacetedSearchParams(request.url);
    const result = await executeFacetedStockSearch(prisma, {
      businessId,
      branchId,
      params,
      perms,
    });

    return NextResponse.json(result, {
      headers: {
        "X-Query-Time-Ms": String(result.timingMs),
      },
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
