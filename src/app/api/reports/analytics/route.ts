import prisma from "@/lib/prisma";
import { requirePermission, requireBranchScope } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  ApiContractError,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
} from "@/lib/api/contracts";
import {
  computeDemandAnalyticsInTx,
  exportDemandAnalyticsCsv,
} from "@/lib/reports/demandAnalyticsService";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requirePermission(request, "VIEW_OWNER_REPORTS");
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session);

    const access = await checkFeatureAccess(businessId, "module.advanced_reports");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Advanced analytics require Growth or Enterprise plan."
      );
    }

    const format = new URL(request.url).searchParams.get("format")?.toLowerCase();
    const report = await prisma.$transaction((tx) =>
      computeDemandAnalyticsInTx(tx, businessId, { branchId: scopedBranchId })
    );

    if (format === "csv") {
      const csv = exportDemandAnalyticsCsv(report);
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="demand-analytics-${new Date()
            .toISOString()
            .slice(0, 10)}.csv"`,
          "x-request-id": requestId,
        },
      });
    }

    return apiSuccessResponse({ report }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/reports/analytics",
      fallbackMessage: "Failed to compute demand and purchasing analytics.",
    });
  }
}
