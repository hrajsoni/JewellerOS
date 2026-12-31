import { z } from "zod";
import prisma from "@/lib/prisma";
import {
  requireMerchantSession,
  requirePermission,
  requireBranchScope,
  getSessionPermissions,
} from "@/lib/authSessionHelper";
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
  createApprovalRequestInTx,
  decideApprovalRequestInTx,
  evaluateApprovalRequirementInTx,
  getEffectivePoliciesInTx,
  upsertApprovalPolicyInTx,
} from "@/lib/approvals/approvalService";

const ACTION_TYPE_ENUM = z.enum([
  "LARGE_DISCOUNT",
  "INVOICE_REFUND",
  "STOCK_ADJUSTMENT",
  "EXCESS_WASTAGE",
  "CASH_VARIANCE",
  "RATE_OVERRIDE",
  "PAYROLL_CORRECTION",
]);

const ApprovalsPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("evaluate"),
    actionType: ACTION_TYPE_ENUM,
    value: z.coerce.number(),
  }),
  z.object({
    action: z.literal("create_request"),
    actionType: ACTION_TYPE_ENUM,
    entityType: z.string().min(1).max(50),
    entityId: z.string().max(100).optional(),
    summary: z.string().min(3).max(250),
    reason: z.string().min(3).max(500),
    requestedValue: z.coerce.number(),
    payloadJson: z.record(z.string(), z.any()).default({}),
    idempotencyKey: z.string().max(100).optional(),
    branchId: z.string().optional(),
  }),
  z.object({
    action: z.literal("decide"),
    requestId: z.string().min(1),
    decision: z.enum(["APPROVE", "REJECT"]),
    reviewNote: z.string().max(500).optional(),
  }),
  z.object({
    action: z.literal("update_policy"),
    actionType: ACTION_TYPE_ENUM,
    isEnabled: z.boolean(),
    thresholdValue: z.coerce.number().min(0),
    requireDualApproval: z.boolean().default(false),
    approverRoles: z.array(z.string()).optional(),
  }),
]);

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requireMerchantSession(request);
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session);
    const perms = getSessionPermissions(session);
    const canReviewAll = Boolean(perms.MANAGE_EMPLOYEES || perms.VIEW_OWNER_REPORTS);

    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get("status")?.toUpperCase();

    const [policies, requests] = await prisma.$transaction(async (tx) => {
      const pol = await getEffectivePoliciesInTx(tx, businessId);
      const where: any = { businessId };
      if (scopedBranchId) where.branchId = scopedBranchId;
      if (statusFilter) where.status = statusFilter;
      if (!canReviewAll && session.id) {
        where.requestedById = session.id;
      }

      const reqs = await (tx as any).approvalRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      return [pol, reqs] as const;
    });

    return apiSuccessResponse(
      {
        policies,
        requests,
        pendingCount: requests.filter((r: any) => r.status === "PENDING").length,
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/approvals",
      fallbackMessage: "Failed to load approval inbox and policies.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requireMerchantSession(request, rawBody);
    const businessId = session.businessId;
    const access = await checkFeatureAccess(businessId, "module.pos");
    if (!access.allowed) {
      throw new ApiContractError("ENTITLEMENT_RESTRICTED", access.reason || "Approval workflow restricted by subscription.");
    }
    const scopedBranchId = await requireBranchScope(request, session, rawBody);

    const parsed = validateWithSchema(ApprovalsPostSchema, rawBody);

    if (parsed.action === "update_policy") {
      await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    } else if (parsed.action === "decide") {
      await requirePermission(request, "VIEW_OWNER_REPORTS", rawBody);
    }

    const result = await prisma.$transaction(async (tx) => {
      if (parsed.action === "evaluate") {
        return evaluateApprovalRequirementInTx(tx, {
          businessId,
          actionType: parsed.actionType,
          value: parsed.value,
          actorRole: session.role || null,
        });
      }

      if (parsed.action === "create_request") {
        return createApprovalRequestInTx(tx, {
          businessId,
          branchId: scopedBranchId || parsed.branchId || null,
          actionType: parsed.actionType,
          requestedById: session.id || "merchant-user",
          requestedByName: session.fullName || "Staff",
          requestedByRole: session.role || "SALESPERSON",
          entityType: parsed.entityType,
          entityId: parsed.entityId || null,
          summary: parsed.summary,
          reason: parsed.reason,
          requestedValue: parsed.requestedValue,
          payloadJson: parsed.payloadJson,
          idempotencyKey: parsed.idempotencyKey || null,
        });
      }

      if (parsed.action === "update_policy") {
        const policy = await upsertApprovalPolicyInTx(tx, {
          businessId,
          actorRole: session.role || "OWNER",
          actionType: parsed.actionType,
          isEnabled: parsed.isEnabled,
          thresholdValue: parsed.thresholdValue,
          requireDualApproval: parsed.requireDualApproval,
          approverRoles: parsed.approverRoles,
        });
        return { policy };
      }

      const decided = await decideApprovalRequestInTx(tx, {
        businessId,
        requestId: parsed.requestId,
        decision: parsed.decision,
        reviewerId: session.id || "owner",
        reviewerName: session.fullName || "Owner",
        reviewerRole: session.role || "OWNER",
        reviewNote: parsed.reviewNote,
        executeApprovedAction: async (innerTx, reqRow) => {
          return {
            authorizedBy: session.id || "owner",
            actionType: reqRow.actionType,
            entityId: reqRow.entityId || null,
            authorizedAt: new Date().toISOString(),
            recordedInAudit: Boolean(innerTx.auditLog),
          };
        },
      });
      return { request: decided };
    });

    return apiSuccessResponse(result, {
      status: parsed.action === "create_request" ? 201 : 200,
      requestId,
    });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/approvals",
      fallbackMessage: "Failed to process approval action.",
    });
  }
}
