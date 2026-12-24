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
  computeCustodyBalances,
  exportCustodyLedgerCsv,
  reconcileCustodyFromSourcesInTx,
  recordMetalMovementInTx,
  recordMetalTransferPairInTx,
  reverseMetalMovementInTx,
  type CustodyLocation,
} from "@/lib/metal/custodyService";

const CUSTODY_LOCATION_ENUM = z.enum([
  "VAULT",
  "SHOWCASE",
  "KARIGAR",
  "GIRVI_CUSTODY",
  "REPAIR_BENCH",
  "WHOLESALE_MEMO",
  "MELTING_SCRAP",
  "EXTERNAL_SOLD",
  "SUPPLIER_RETURNED",
]);

const MetalLedgerPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("transfer"),
    fromLocation: CUSTODY_LOCATION_ENUM,
    toLocation: CUSTODY_LOCATION_ENUM,
    metal: z.enum(["GOLD", "SILVER"]),
    purityKey: z.string().min(1).max(20).optional(),
    grossWeight: z.coerce.number().positive(),
    netWeight: z.coerce.number().positive(),
    fineWeight: z.coerce.number().positive().optional(),
    stockItemId: z.string().optional(),
    notes: z.string().max(500).optional(),
    branchId: z.string().optional(),
  }),
  z.object({
    action: z.literal("assay_adjustment"),
    custodyLocation: CUSTODY_LOCATION_ENUM.default("VAULT"),
    ownershipType: z.enum(["BUSINESS_OWNED", "CUSTOMER_OWNED"]).default("BUSINESS_OWNED"),
    metal: z.enum(["GOLD", "SILVER"]),
    purityKey: z.string().min(1).max(20).optional(),
    grossWeightDelta: z.coerce.number(),
    netWeightDelta: z.coerce.number(),
    fineWeightDelta: z.coerce.number().optional(),
    notes: z.string().min(3).max(500),
    branchId: z.string().optional(),
  }),
  z.object({
    action: z.literal("reverse"),
    movementId: z.string().min(1),
    reason: z.string().min(3).max(500),
  }),
]);

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requirePermission(request, "MANAGE_INVENTORY");
    const businessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session);

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Inventory module disabled for your current subscription plan."
      );
    }

    const { searchParams } = new URL(request.url);
    const metalFilter = searchParams.get("metal")?.toUpperCase();
    const locationFilter = searchParams.get("location")?.toUpperCase();
    const ownershipFilter = searchParams.get("ownership")?.toUpperCase();
    const format = searchParams.get("format")?.toLowerCase();
    const take = Math.min(200, Math.max(20, Number(searchParams.get("limit") || 100)));

    const where: any = { businessId };
    if (scopedBranchId) where.branchId = scopedBranchId;
    if (metalFilter === "GOLD" || metalFilter === "SILVER") where.metal = metalFilter;
    if (locationFilter) where.custodyLocation = locationFilter as CustodyLocation;
    if (ownershipFilter === "BUSINESS_OWNED" || ownershipFilter === "CUSTOMER_OWNED") {
      where.ownershipType = ownershipFilter;
    }

    const [allMovementsForBalance, recentMovements, reconciliation] = await prisma.$transaction(
      async (tx) => {
        const balanceWhere: any = { businessId };
        if (scopedBranchId) balanceWhere.branchId = scopedBranchId;

        const balRows = await (tx as any).metalCustodyMovement.findMany({
          where: balanceWhere,
          select: {
            ownershipType: true,
            custodyLocation: true,
            metal: true,
            grossWeightDelta: true,
            netWeightDelta: true,
            fineWeightDelta: true,
          },
        });

        const recent = await (tx as any).metalCustodyMovement.findMany({
          where,
          orderBy: { occurredAt: "desc" },
          take,
        });

        const recon = await reconcileCustodyFromSourcesInTx(tx, businessId, scopedBranchId);
        return [balRows, recent, recon] as const;
      }
    );

    if (format === "csv") {
      const csv = exportCustodyLedgerCsv(recentMovements);
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="metal-custody-ledger-${new Date()
            .toISOString()
            .slice(0, 10)}.csv"`,
          "x-request-id": requestId,
        },
      });
    }

    const summary = computeCustodyBalances(allMovementsForBalance);

    return apiSuccessResponse(
      {
        summary,
        reconciliation,
        movements: recentMovements,
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/metal-ledger",
      fallbackMessage: "Failed to load precious-metal custody ledger.",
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

    const parsed = validateWithSchema(MetalLedgerPostSchema, rawBody);

    if (parsed.action === "assay_adjustment" || parsed.action === "reverse") {
      await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    }

    const result = await prisma.$transaction(async (tx) => {
      if (parsed.action === "transfer") {
        if (parsed.fromLocation === parsed.toLocation) {
          throw new ApiContractError(
            "VALIDATION_ERROR",
            "Source and destination custody locations must differ."
          );
        }

        if (parsed.stockItemId) {
          const ownedStock = await tx.stockItem.findFirst({
            where: { id: parsed.stockItemId, businessId },
          });
          if (!ownedStock) {
            throw new ApiContractError("NOT_FOUND", "Referenced stock item not found.");
          }
          if (parsed.toLocation === "VAULT" || parsed.toLocation === "SHOWCASE") {
            const nextStatus = parsed.toLocation === "VAULT" ? "IN_VAULT" : "IN_SHOWCASE";
            await tx.stockItem.update({
              where: { id: ownedStock.id },
              data: { status: nextStatus },
            });
            await tx.stockMovement.create({
              data: {
                stockItemId: ownedStock.id,
                fromStatus: ownedStock.status,
                toStatus: nextStatus,
                fromLocation: parsed.fromLocation,
                toLocation: parsed.toLocation,
                reason: parsed.notes || `Custody transfer ${parsed.fromLocation} -> ${parsed.toLocation}`,
                referenceType: "METAL_CUSTODY_TRANSFER",
                performedById: session.id || null,
              },
            });
          }
        }

        return recordMetalTransferPairInTx(tx, {
          businessId,
          branchId: scopedBranchId || parsed.branchId || null,
          fromLocation: parsed.fromLocation,
          toLocation: parsed.toLocation,
          metal: parsed.metal,
          purityKey: parsed.purityKey,
          grossWeight: parsed.grossWeight,
          netWeight: parsed.netWeight,
          fineWeight: parsed.fineWeight,
          movementKind: "TRANSFER",
          stockItemId: parsed.stockItemId || null,
          sourceType: "STOCK_TRANSFER",
          sourceId: parsed.stockItemId || `xfer-${Date.now()}`,
          actorId: session.id || null,
          notes: parsed.notes || `Internal custody move ${parsed.fromLocation} -> ${parsed.toLocation}`,
        });
      }

      if (parsed.action === "assay_adjustment") {
        return recordMetalMovementInTx(tx, {
          businessId,
          branchId: scopedBranchId || parsed.branchId || null,
          custodyLocation: parsed.custodyLocation,
          ownershipType: parsed.ownershipType,
          metal: parsed.metal,
          purityKey: parsed.purityKey,
          grossWeightDelta: parsed.grossWeightDelta,
          netWeightDelta: parsed.netWeightDelta,
          fineWeightDelta: parsed.fineWeightDelta,
          movementKind: "ASSAY_ADJUSTMENT",
          sourceType: "MANUAL_ADJUSTMENT",
          sourceId: `adj-${Date.now()}`,
          actorId: session.id || null,
          notes: parsed.notes,
        });
      }

      return reverseMetalMovementInTx(tx, {
        businessId,
        movementId: parsed.movementId,
        actorId: session.id || null,
        reason: parsed.reason,
      });
    });

    return apiSuccessResponse({ result }, { status: 201, requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/metal-ledger",
      fallbackMessage: "Failed to record metal custody movement.",
    });
  }
}
