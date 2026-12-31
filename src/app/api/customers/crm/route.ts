import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireMerchantSession, requirePermission } from "@/lib/authSessionHelper";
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
  adjustLoyaltyPointsInTx,
  findDuplicateCustomersInTx,
  getCustomerTimelineInTx,
  getUpcomingOccasionsInTx,
  mergeDuplicateCustomersInTx,
} from "@/lib/crm/customerCrmService";

const CrmPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_preferences"),
    customerId: z.string().min(1),
    birthDate: z.string().nullable().optional(),
    anniversaryDate: z.string().nullable().optional(),
    marketingConsent: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("create_followup"),
    customerId: z.string().min(1),
    title: z.string().min(2).max(150),
    notes: z.string().max(500).optional(),
    dueDate: z.string().min(4),
  }),
  z.object({
    action: z.literal("complete_followup"),
    followUpId: z.string().min(1),
  }),
  z.object({
    action: z.literal("loyalty_adjust"),
    customerId: z.string().min(1),
    deltaPoints: z.coerce.number().int(),
    txnType: z.enum(["EARN", "REDEEM", "REVERSAL", "ADJUSTMENT"]),
    notes: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal("merge_customers"),
    primaryCustomerId: z.string().min(1),
    duplicateCustomerId: z.string().min(1),
  }),
]);

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requireMerchantSession(request);
    const businessId = session.businessId;
    const { searchParams } = new URL(request.url);
    const customerId = searchParams.get("customerId");
    const mode = searchParams.get("mode");

    if (customerId) {
      const timeline = await prisma.$transaction((tx) =>
        getCustomerTimelineInTx(tx, businessId, customerId)
      );
      return apiSuccessResponse(timeline, { requestId });
    }

    if (mode === "duplicates") {
      await requirePermission(request, "MANAGE_EMPLOYEES");
      const duplicates = await prisma.$transaction((tx) =>
        findDuplicateCustomersInTx(tx, businessId)
      );
      return apiSuccessResponse({ duplicates }, { requestId });
    }

    const daysAhead = Number(searchParams.get("daysAhead") || 30);
    const [occasions, pendingFollowUps] = await prisma.$transaction(async (tx) => {
      const occ = await getUpcomingOccasionsInTx(tx, businessId, { daysAhead });
      const fus = await (tx as any).customerFollowUp.findMany({
        where: { businessId, status: "PENDING" },
        include: { customer: { select: { name: true, phone: true } } },
        orderBy: { dueDate: "asc" },
        take: 50,
      });
      return [occ, fus] as const;
    });

    return apiSuccessResponse({ occasions, pendingFollowUps }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/customers/crm",
      fallbackMessage: "Failed to load customer CRM timeline or occasions.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requireMerchantSession(request, rawBody);
    const businessId = session.businessId;
    const access = await checkFeatureAccess(businessId, "module.customers");
    if (!access.allowed) {
      throw new ApiContractError("ENTITLEMENT_RESTRICTED", access.reason || "CRM workflow restricted by subscription.");
    }
    const parsed = validateWithSchema(CrmPostSchema, rawBody);

    if (parsed.action === "merge_customers") {
      await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    }

    const result = await prisma.$transaction(async (tx) => {
      if (parsed.action === "update_preferences") {
        const existing = await tx.customer.findFirst({
          where: { id: parsed.customerId, businessId, isMerged: false },
        });
        if (!existing) throw new Error("NOT_FOUND: Customer not found.");

        const updated = await tx.customer.update({
          where: { id: existing.id },
          data: {
            ...(parsed.birthDate !== undefined
              ? { birthDate: parsed.birthDate ? new Date(parsed.birthDate) : null }
              : {}),
            ...(parsed.anniversaryDate !== undefined
              ? { anniversaryDate: parsed.anniversaryDate ? new Date(parsed.anniversaryDate) : null }
              : {}),
            ...(parsed.marketingConsent !== undefined
              ? { marketingConsent: parsed.marketingConsent, consentUpdatedAt: new Date() }
              : {}),
          },
        });
        return { customer: updated };
      }

      if (parsed.action === "create_followup") {
        const existing = await tx.customer.findFirst({
          where: { id: parsed.customerId, businessId, isMerged: false },
        });
        if (!existing) throw new Error("NOT_FOUND: Customer not found.");

        const followUp = await (tx as any).customerFollowUp.create({
          data: {
            businessId,
            customerId: existing.id,
            title: parsed.title,
            notes: parsed.notes || null,
            dueDate: new Date(parsed.dueDate),
            assignedToId: session.id || null,
          },
        });
        return { followUp };
      }

      if (parsed.action === "complete_followup") {
        const existing = await (tx as any).customerFollowUp.findFirst({
          where: { id: parsed.followUpId, businessId },
        });
        if (!existing) throw new Error("NOT_FOUND: Follow-up task not found.");
        const updated = await (tx as any).customerFollowUp.update({
          where: { id: existing.id },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
        return { followUp: updated };
      }

      if (parsed.action === "loyalty_adjust") {
        return adjustLoyaltyPointsInTx(tx, {
          businessId,
          customerId: parsed.customerId,
          deltaPoints: parsed.deltaPoints,
          txnType: parsed.txnType,
          notes: parsed.notes,
          actorId: session.id || null,
        });
      }

      const merged = await mergeDuplicateCustomersInTx(tx, {
        businessId,
        primaryCustomerId: parsed.primaryCustomerId,
        duplicateCustomerId: parsed.duplicateCustomerId,
        actorId: session.id || null,
        actorRole: session.role || null,
      });
      return { customer: merged };
    });

    return apiSuccessResponse(result, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/customers/crm",
      fallbackMessage: "Failed to save customer CRM update.",
    });
  }
}
