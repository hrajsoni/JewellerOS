import prisma from "@/lib/prisma";
import { requireMerchantBusinessId, requirePermission } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import {
  ApiContractError,
  BranchCreateSchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  validateWithSchema,
} from "@/lib/api/contracts";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const businessId = await requireMerchantBusinessId(request);
    const branches = await prisma.branch.findMany({
      where: { businessId },
      orderBy: { createdAt: "asc" },
    });
    return apiSuccessResponse({ branches }, { requestId });
  } catch (error: any) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/branches",
      fallbackMessage: "Failed to fetch showroom branches.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    const businessId = session.businessId;

    const access = await checkFeatureAccess(businessId, "module.multi_branch");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Multi-branch management requires Growth or Enterprise plan."
      );
    }

    const body = validateWithSchema(BranchCreateSchema, rawBody);
    const { name, code, phone, address, isMainVault = false } = body;

    const branch = await prisma.$transaction(async (tx) => {
      // 1. Concurrency Lock: Serializes concurrent branch creation requests
      await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

      // 2. Transactional Quota Check
      const branchQuota = await checkUsageLimit(businessId, "limit.branches", 1, tx);
      if (!branchQuota.allowed) {
        throw new Error(branchQuota.reason || "Branch allowance reached for your plan tier.");
      }

      return await tx.branch.create({
        data: {
          businessId,
          name: String(name).trim(),
          code: String(code).trim().toUpperCase(),
          phone: phone ? String(phone).trim() : "",
          address: address ? String(address).trim() : "",
          isMainVault: Boolean(isMainVault),
        },
      });
    });

    return apiSuccessResponse({ branch }, { status: 201, requestId });
  } catch (error: any) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/branches",
      fallbackMessage: "Failed to create branch.",
    });
  }
}
