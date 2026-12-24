import { z } from "zod";
import prisma from "@/lib/prisma";
import { requirePermission, requireBranchScope } from "@/lib/authSessionHelper";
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
  approveAndReconcileAuditInTx,
  exportAuditDiscrepancyCsv,
  recordAuditScanInTx,
  startStockAuditSessionInTx,
  submitAuditForReviewInTx,
} from "@/lib/inventory/auditService";

const AuditPostSchema = z.object({
  action: z.enum(["start", "scan", "submit", "approve"]).default("start"),
  sessionId: z.string().optional(),
  trayLocation: z.string().max(120).optional(),
  category: z.string().max(50).optional(),
  barcode: z.string().max(100).optional(),
  measuredNetWeight: z.coerce.number().min(0).optional(),
  measuredPieces: z.coerce.number().int().min(0).optional(),
  missingAction: z.enum(["flag_missing", "keep_unchanged", "apply_resolutions"]).optional(),
  approvalNotes: z.string().max(500).optional(),
  valuationRatePerGram: z.coerce.number().min(0).optional(),
  resolutionNote: z.string().max(500).optional(),
  itemResolutions: z
    .array(
      z.object({
        scanItemId: z.string().min(1),
        decision: z.enum(["write_off_missing", "adjust_bulk_weight", "ignore", "relocate_unexpected"]),
        note: z.string().max(300).optional(),
      })
    )
    .optional(),
});

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requirePermission(request, "MANAGE_INVENTORY");
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session);

    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get("sessionId");
    const format = searchParams.get("format")?.toLowerCase();

    if (sessionId) {
      const auditSession = await (prisma as any).stockAuditSession.findFirst({
        where: { id: sessionId, businessId },
        include: { items: { orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }] } },
      });
      if (!auditSession) {
        throw new ApiContractError("NOT_FOUND", "Stock audit session not found.");
      }
      if (format === "csv") {
        const csv = exportAuditDiscrepancyCsv(auditSession);
        return new Response(csv, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="stock-audit-${auditSession.auditNumber}.csv"`,
            "x-request-id": requestId,
          },
        });
      }
      return apiSuccessResponse({ session: auditSession }, { requestId });
    }

    const where: any = { businessId };
    if (scopedBranchId) where.branchId = scopedBranchId;

    const sessions = await (prisma as any).stockAuditSession.findMany({
      where,
      orderBy: { startedAt: "desc" },
      take: 30,
      include: {
        items: {
          orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }],
        },
      },
    });

    return apiSuccessResponse({ sessions }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/stock/audit",
      fallbackMessage: "Failed to load stock audit sessions.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_INVENTORY", rawBody);
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session, rawBody);

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Inventory module disabled for your current subscription plan."
      );
    }

    const body = validateWithSchema(AuditPostSchema, rawBody);

    if (body.action === "approve") {
      await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    }

    const result = await prisma.$transaction(
      async (tx) => {
        if (body.action === "start") {
          const created = await startStockAuditSessionInTx(tx, {
            businessId,
            branchId: scopedBranchId || null,
            trayLocation: body.trayLocation || "ALL",
            category: body.category || "ALL",
            startedById: session.id || null,
            startedByName: session.fullName || "Floor Manager",
          });
          return { session: created };
        }

        if (!body.sessionId) {
          throw new ApiContractError("VALIDATION_ERROR", "sessionId is required.");
        }

        if (body.action === "scan") {
          return recordAuditScanInTx(tx, {
            businessId,
            sessionId: body.sessionId,
            barcode: body.barcode || "",
            measuredNetWeight: body.measuredNetWeight,
            measuredPieces: body.measuredPieces,
            resolutionNote: body.resolutionNote,
          });
        }

        if (body.action === "submit") {
          const submitted = await submitAuditForReviewInTx(tx, {
            businessId,
            sessionId: body.sessionId,
            submittedById: session.id || null,
          });
          return { session: submitted };
        }

        return approveAndReconcileAuditInTx(tx, {
          businessId,
          sessionId: body.sessionId,
          approverId: session.id || null,
          approverRole: session.role || null,
          missingAction: body.missingAction || "keep_unchanged",
          approvalNotes: body.approvalNotes,
          valuationRatePerGram: body.valuationRatePerGram,
          itemResolutions: body.itemResolutions,
        });
      },
      { maxWait: 15000, timeout: 60000 }
    );

    return apiSuccessResponse(result, {
      status: body.action === "start" ? 201 : 200,
      requestId,
    });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/stock/audit",
      fallbackMessage: "Failed to execute stock audit operation.",
    });
  }
}
