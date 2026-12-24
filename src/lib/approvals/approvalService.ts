import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";

export type ApprovalActionKey =
  | "LARGE_DISCOUNT"
  | "INVOICE_REFUND"
  | "STOCK_ADJUSTMENT"
  | "EXCESS_WASTAGE"
  | "CASH_VARIANCE"
  | "RATE_OVERRIDE"
  | "PAYROLL_CORRECTION";

export class ApprovalWorkflowError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "APPROVAL_ERROR") {
    super(message);
    this.name = "ApprovalWorkflowError";
    this.status = status;
    this.code = code;
  }
}

export const DEFAULT_APPROVAL_THRESHOLDS: Record<
  ApprovalActionKey,
  { thresholdValue: number; approverRoles: string[]; isEnabled: boolean }
> = {
  LARGE_DISCOUNT: { thresholdValue: 5000, approverRoles: ["OWNER", "ADMIN", "MANAGER"], isEnabled: true },
  INVOICE_REFUND: { thresholdValue: 10000, approverRoles: ["OWNER", "ADMIN", "MANAGER"], isEnabled: true },
  STOCK_ADJUSTMENT: { thresholdValue: 2, approverRoles: ["OWNER", "ADMIN", "MANAGER"], isEnabled: true },
  EXCESS_WASTAGE: { thresholdValue: 1, approverRoles: ["OWNER", "ADMIN", "MANAGER"], isEnabled: true },
  CASH_VARIANCE: { thresholdValue: 500, approverRoles: ["OWNER", "ADMIN", "MANAGER"], isEnabled: true },
  RATE_OVERRIDE: { thresholdValue: 2, approverRoles: ["OWNER", "ADMIN", "MANAGER"], isEnabled: true },
  PAYROLL_CORRECTION: { thresholdValue: 1000, approverRoles: ["OWNER", "ADMIN"], isEnabled: true },
};

export async function getEffectivePoliciesInTx(tx: any, businessId: string) {
  const saved = tx.approvalPolicy?.findMany
    ? await tx.approvalPolicy.findMany({ where: { businessId } })
    : [];
  const byType = new Map<string, any>();
  for (const row of saved) {
    byType.set(row.actionType, row);
  }

  return (Object.keys(DEFAULT_APPROVAL_THRESHOLDS) as ApprovalActionKey[]).map((actionType) => {
    const def = DEFAULT_APPROVAL_THRESHOLDS[actionType];
    const row = byType.get(actionType);
    return {
      actionType,
      isEnabled: row ? Boolean(row.isEnabled) : def.isEnabled,
      thresholdValue: row ? Number(row.thresholdValue) : def.thresholdValue,
      requireDualApproval: row ? Boolean(row.requireDualApproval) : false,
      approverRoles:
        row && Array.isArray(row.approverRoles) && row.approverRoles.length > 0
          ? row.approverRoles
          : def.approverRoles,
    };
  });
}

export async function upsertApprovalPolicyInTx(
  tx: any,
  input: {
    businessId: string;
    actorRole: string;
    actionType: ApprovalActionKey;
    isEnabled: boolean;
    thresholdValue: number;
    requireDualApproval?: boolean;
    approverRoles?: string[];
  }
) {
  const role = String(input.actorRole || "").toUpperCase();
  if (!["OWNER", "ADMIN"].includes(role)) {
    throw new ApprovalWorkflowError(
      `Forbidden: Role '${role}' cannot modify approval policies. Owner/Admin required.`,
      403,
      "FORBIDDEN"
    );
  }
  const threshold = new Decimal(input.thresholdValue ?? 0);
  if (!threshold.isFinite() || threshold.lt(0)) {
    throw new ApprovalWorkflowError("Threshold value cannot be negative.", 400, "VALIDATION_ERROR");
  }

  return tx.approvalPolicy.upsert({
    where: {
      businessId_actionType: { businessId: input.businessId, actionType: input.actionType },
    },
    update: {
      isEnabled: input.isEnabled,
      thresholdValue: new Prisma.Decimal(threshold.toFixed(2)),
      requireDualApproval: Boolean(input.requireDualApproval),
      ...(input.approverRoles && input.approverRoles.length > 0
        ? { approverRoles: input.approverRoles.map((r) => r.toUpperCase()) }
        : {}),
    },
    create: {
      businessId: input.businessId,
      actionType: input.actionType,
      isEnabled: input.isEnabled,
      thresholdValue: new Prisma.Decimal(threshold.toFixed(2)),
      requireDualApproval: Boolean(input.requireDualApproval),
      approverRoles:
        input.approverRoles && input.approverRoles.length > 0
          ? input.approverRoles.map((r) => r.toUpperCase())
          : DEFAULT_APPROVAL_THRESHOLDS[input.actionType].approverRoles,
    },
  });
}

export async function evaluateApprovalRequirementInTx(
  tx: any,
  input: {
    businessId: string;
    actionType: ApprovalActionKey;
    value: number;
    actorRole?: string | null;
  }
): Promise<{ requiresApproval: boolean; thresholdValue: number; approverRoles: string[] }> {
  const policies = await getEffectivePoliciesInTx(tx, input.businessId);
  const policy = policies.find((p) => p.actionType === input.actionType)!;
  if (!policy.isEnabled) {
    return {
      requiresApproval: false,
      thresholdValue: policy.thresholdValue,
      approverRoles: policy.approverRoles,
    };
  }
  const roleUpper = String(input.actorRole || "").toUpperCase();
  // Owners bypass queue unless requireDualApproval is enabled
  if ((roleUpper === "OWNER" || roleUpper === "ADMIN") && !policy.requireDualApproval) {
    return {
      requiresApproval: false,
      thresholdValue: policy.thresholdValue,
      approverRoles: policy.approverRoles,
    };
  }

  return {
    requiresApproval: Math.abs(Number(input.value || 0)) > policy.thresholdValue,
    thresholdValue: policy.thresholdValue,
    approverRoles: policy.approverRoles,
  };
}

export async function createApprovalRequestInTx(
  tx: any,
  input: {
    businessId: string;
    branchId?: string | null;
    actionType: ApprovalActionKey;
    requestedById: string;
    requestedByName?: string | null;
    requestedByRole?: string | null;
    entityType: string;
    entityId?: string | null;
    summary: string;
    reason: string;
    requestedValue: number;
    payloadJson: Record<string, any>;
    idempotencyKey?: string | null;
  }
) {
  if (input.idempotencyKey) {
    const existing = await tx.approvalRequest.findFirst({
      where: {
        businessId: input.businessId,
        idempotencyKey: input.idempotencyKey,
      },
    });
    if (existing) {
      return { request: existing, deduplicated: true };
    }
  }

  const reqVal = new Decimal(input.requestedValue ?? 0);
  if (!reqVal.isFinite()) {
    throw new ApprovalWorkflowError("Invalid requestedValue.", 400, "VALIDATION_ERROR");
  }

  const created = await tx.approvalRequest.create({
    data: {
      businessId: input.businessId,
      branchId: input.branchId || null,
      actionType: input.actionType,
      status: "PENDING",
      requestedById: input.requestedById,
      requestedByName: input.requestedByName || null,
      requestedByRole: input.requestedByRole || null,
      entityType: input.entityType,
      entityId: input.entityId || null,
      summary: String(input.summary).slice(0, 250),
      reason: String(input.reason || "Threshold exception requested"),
      requestedValue: new Prisma.Decimal(reqVal.toFixed(2)),
      payloadJson: input.payloadJson as Prisma.InputJsonValue,
      idempotencyKey: input.idempotencyKey || null,
    },
  });

  if (typeof tx.auditLog?.create === "function") {
    await tx.auditLog.create({
      data: {
        userId: input.requestedById,
        action: "APPROVAL_REQUEST_CREATED",
        entityType: "APPROVAL_REQUEST",
        entityId: created.id,
        newData: {
          actionType: input.actionType,
          summary: created.summary,
          requestedValue: reqVal.toNumber(),
        },
      },
    });
  }

  return { request: created, deduplicated: false };
}

export async function decideApprovalRequestInTx(
  tx: any,
  input: {
    businessId: string;
    requestId: string;
    decision: "APPROVE" | "REJECT";
    reviewerId: string;
    reviewerName?: string | null;
    reviewerRole: string;
    reviewNote?: string;
    executeApprovedAction?: (
      tx: any,
      requestRow: any
    ) => Promise<Record<string, any> | null | void>;
  }
) {
  const existing = await tx.approvalRequest.findFirst({
    where: { id: input.requestId, businessId: input.businessId },
  });
  if (!existing) {
    throw new ApprovalWorkflowError("Approval request not found.", 404, "NOT_FOUND");
  }

  const policies = await getEffectivePoliciesInTx(tx, input.businessId);
  const policy = policies.find((p) => p.actionType === existing.actionType);
  const allowedRoles = policy?.approverRoles || ["OWNER", "ADMIN", "MANAGER"];
  const reviewerRole = String(input.reviewerRole || "").toUpperCase();

  if (!allowedRoles.includes(reviewerRole)) {
    throw new ApprovalWorkflowError(
      `Forbidden: Role '${reviewerRole}' cannot decide '${existing.actionType}' requests (allowed: ${allowedRoles.join(", ")}).`,
      403,
      "FORBIDDEN"
    );
  }

  // Enforce separation of duties: requester cannot approve their own request
  if (
    input.decision === "APPROVE" &&
    existing.requestedById === input.reviewerId &&
    reviewerRole !== "OWNER"
  ) {
    throw new ApprovalWorkflowError(
      "Separation of Duties: Requester cannot approve their own exception request.",
      403,
      "FORBIDDEN"
    );
  }

  // Atomic conditional claim on PENDING status to guarantee single execution
  const targetStatus = input.decision === "REJECT" ? "REJECTED" : "APPROVED";
  const claimed = await tx.approvalRequest.updateMany({
    where: {
      id: existing.id,
      businessId: input.businessId,
      status: "PENDING",
    },
    data: {
      status: targetStatus,
      reviewedById: input.reviewerId,
      reviewedByName: input.reviewerName || null,
      reviewNote: input.reviewNote || null,
      reviewedAt: new Date(),
    },
  });

  if (!claimed || claimed.count === 0) {
    throw new ApprovalWorkflowError(
      `Conflict: Approval request '${existing.id}' is already '${existing.status}' and cannot be processed again.`,
      409,
      "CONFLICT"
    );
  }

  let executionResult: any = null;
  let finalStatus: "APPROVED" | "REJECTED" | "EXECUTED" = targetStatus;

  if (input.decision === "APPROVE" && input.executeApprovedAction) {
    executionResult = await input.executeApprovedAction(tx, existing);
    finalStatus = "EXECUTED";
    await tx.approvalRequest.update({
      where: { id: existing.id },
      data: {
        status: "EXECUTED",
        executedAt: new Date(),
        ...(executionResult ? { executionResultJson: executionResult as Prisma.InputJsonValue } : {}),
      },
    });
  }

  const finalRow = await tx.approvalRequest.findFirst({
    where: { id: existing.id, businessId: input.businessId },
  });

  if (typeof tx.auditLog?.create === "function") {
    await tx.auditLog.create({
      data: {
        userId: input.reviewerId,
        action: `APPROVAL_REQUEST_${finalStatus}`,
        entityType: "APPROVAL_REQUEST",
        entityId: existing.id,
        newData: {
          actionType: existing.actionType,
          decision: input.decision,
          reviewNote: input.reviewNote || null,
          executed: finalStatus === "EXECUTED",
        },
      },
    });
  }

  return finalRow;
}
