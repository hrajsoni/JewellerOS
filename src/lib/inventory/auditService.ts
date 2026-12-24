import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";
import { postBalancedJournalEntry } from "@/lib/accounting/journalService";
import {
  inferCustodyLocationFromTray,
  recordMetalMovementInTx,
  dec3,
} from "@/lib/metal/custodyService";
import { ROLE_PERMISSIONS } from "@/modules/auth/permissions";
import type { RoleType } from "@/modules/auth/types";

export class StockAuditError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "STOCK_AUDIT_ERROR") {
    super(message);
    this.name = "StockAuditError";
    this.status = status;
    this.code = code;
  }
}

export const AUDIT_APPROVER_ROLES = new Set<string>(["OWNER", "ADMIN", "MANAGER"]);

export interface StartAuditInput {
  businessId: string;
  branchId?: string | null;
  trayLocation?: string;
  category?: string;
  startedById?: string | null;
  startedByName?: string | null;
}

export interface RecordAuditScanInput {
  businessId: string;
  sessionId: string;
  barcode: string;
  measuredNetWeight?: number | string | null;
  measuredPieces?: number | null;
  resolutionNote?: string | null;
}

export interface ApproveAuditInput {
  businessId: string;
  sessionId: string;
  approverId?: string | null;
  approverRole?: string | null;
  missingAction: "flag_missing" | "keep_unchanged" | "apply_resolutions";
  approvalNotes?: string | null;
  valuationRatePerGram?: number | null;
  itemResolutions?: Array<{
    scanItemId: string;
    decision: "write_off_missing" | "adjust_bulk_weight" | "ignore" | "relocate_unexpected";
    note?: string;
  }>;
}

function summarizeSessionItems(items: any[]) {
  const expectedItems = items.filter((i) => i.scanResult !== "UNEXPECTED");
  const unexpectedItems = items.filter((i) => i.scanResult === "UNEXPECTED");

  const foundCount = expectedItems.filter((i) =>
    ["FOUND", "DUPLICATE_SCAN", "BULK_VARIANCE", "SOLD_DURING_AUDIT", "TRANSFERRED_DURING_AUDIT"].includes(
      i.scanResult
    )
  ).length;

  const missingCount = expectedItems.filter(
    (i) => i.scanResult === "MISSING" || i.scanResult === "PENDING"
  ).length;

  const expectedTotalNetGrams = expectedItems
    .reduce((acc, it) => acc.plus(dec3(it.expectedNetWeight || 0)), new Decimal(0))
    .toDecimalPlaces(3)
    .toNumber();

  const measuredTotalNetGrams = items
    .reduce((acc, it) => {
      if (it.measuredNetWeight !== null && it.measuredNetWeight !== undefined) {
        return acc.plus(dec3(it.measuredNetWeight));
      }
      if (
        ["FOUND", "DUPLICATE_SCAN", "SOLD_DURING_AUDIT", "TRANSFERRED_DURING_AUDIT"].includes(
          it.scanResult
        )
      ) {
        return acc.plus(dec3(it.expectedNetWeight || 0));
      }
      return acc;
    }, new Decimal(0))
    .toDecimalPlaces(3)
    .toNumber();

  const netVarianceGrams = new Decimal(measuredTotalNetGrams)
    .minus(expectedTotalNetGrams)
    .toDecimalPlaces(3)
    .toNumber();

  return {
    expectedCount: expectedItems.length,
    scannedCount: foundCount,
    missingCount,
    unexpectedCount: unexpectedItems.length,
    expectedTotalNetGrams,
    measuredTotalNetGrams,
    netVarianceGrams,
  };
}

export async function startStockAuditSessionInTx(tx: any, input: StartAuditInput) {
  const trayFilter = input.trayLocation && input.trayLocation !== "ALL" ? input.trayLocation : "ALL";
  const categoryFilter = input.category && input.category !== "ALL" ? input.category : "ALL";

  const where: any = {
    businessId: input.businessId,
    status: { notIn: ["SOLD", "RETURNED_TO_SUPPLIER"] },
  };
  if (input.branchId) where.branchId = input.branchId;
  if (trayFilter !== "ALL") where.trayLocation = trayFilter;

  const stockRows = await tx.stockItem.findMany({
    where,
    include: { product: true, variant: true },
    orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }],
  });

  const filteredRows =
    categoryFilter === "ALL"
      ? stockRows
      : stockRows.filter(
          (row: any) =>
            String(row.product?.category || "").toLowerCase() === categoryFilter.toLowerCase()
        );

  const auditNumber =
    typeof tx.$queryRaw === "function" || typeof tx.businessSequence?.upsert === "function"
      ? await allocateFySequenceNumber(tx, input.businessId, "AUD")
      : `AUD-${Date.now()}`;

  const snapshot = filteredRows.map((row: any) => {
    const attrs =
      row.variant?.attributes && typeof row.variant.attributes === "object"
        ? (row.variant.attributes as Record<string, any>)
        : {};
    const isBulkLot =
      row.variant?.isSerialized === false || attrs.stockMode === "bulk_weight";
    return {
      stockItemId: row.id,
      barcode: row.barcode,
      sku: row.sku,
      title: row.title,
      category: row.product?.category || "Other",
      metal: row.metal,
      purityKey: row.purityKey,
      trayLocation: row.trayLocation || "Showcase Tray #1",
      isBulkLot,
      expectedStatus: row.status,
      expectedNetWeight: dec3(row.netWeight || 0).toNumber(),
      expectedPieces: Number(attrs.pieceCount ?? 1),
    };
  });

  const expectedTotalNetGrams = snapshot
    .reduce((acc: Decimal, s: any) => acc.plus(dec3(s.expectedNetWeight)), new Decimal(0))
    .toDecimalPlaces(3)
    .toNumber();

  const session = await tx.stockAuditSession.create({
    data: {
      businessId: input.businessId,
      branchId: input.branchId || null,
      auditNumber,
      trayLocation: trayFilter,
      category: categoryFilter,
      status: "IN_PROGRESS",
      expectedCount: snapshot.length,
      scannedCount: 0,
      missingCount: snapshot.length,
      unexpectedCount: 0,
      expectedTotalNetGrams: new Prisma.Decimal(expectedTotalNetGrams.toFixed(3)),
      measuredTotalNetGrams: new Prisma.Decimal(0),
      netVarianceGrams: new Prisma.Decimal((-expectedTotalNetGrams).toFixed(3)),
      expectedSnapshotJson: snapshot,
      startedById: input.startedById || null,
      startedByName: input.startedByName || "Floor Manager",
      items: {
        create: snapshot.map((s: any) => ({
          businessId: input.businessId,
          stockItemId: s.stockItemId,
          barcode: s.barcode,
          sku: s.sku,
          title: s.title,
          category: s.category,
          metal: s.metal,
          purityKey: s.purityKey,
          trayLocation: s.trayLocation,
          isBulkLot: s.isBulkLot,
          expectedStatus: s.expectedStatus,
          expectedNetWeight: new Prisma.Decimal(s.expectedNetWeight.toFixed(3)),
          expectedPieces: s.expectedPieces,
          scanCount: 0,
          scanResult: "PENDING",
        })),
      },
    },
    include: { items: true },
  });

  return session;
}

export async function recordAuditScanInTx(tx: any, input: RecordAuditScanInput) {
  const session = await tx.stockAuditSession.findFirst({
    where: { id: input.sessionId, businessId: input.businessId },
    include: { items: true },
  });
  if (!session) {
    throw new StockAuditError("Audit session not found.", 404, "NOT_FOUND");
  }
  if (session.status !== "IN_PROGRESS") {
    throw new StockAuditError(
      `Audit session is '${session.status}' and can no longer be scanned.`,
      409,
      "CONFLICT"
    );
  }

  const rawCode = String(input.barcode || "").trim();
  if (!rawCode) {
    throw new StockAuditError("Barcode or SKU is required for scan.", 400, "VALIDATION_ERROR");
  }

  const existingItem = session.items.find(
    (it: any) =>
      it.barcode.toLowerCase() === rawCode.toLowerCase() ||
      (it.sku && it.sku.toLowerCase() === rawCode.toLowerCase())
  );

  const now = new Date();
  let outcomeTag:
    | "FOUND"
    | "DUPLICATE_SCAN"
    | "BULK_VARIANCE"
    | "UNEXPECTED"
    | "SOLD_DURING_AUDIT"
    | "TRANSFERRED_DURING_AUDIT" = "FOUND";
  let updatedScanRow: any = null;

  if (existingItem) {
    // Check live stock state for concurrent sale/transfer during an active audit
    if (existingItem.stockItemId && existingItem.scanResult !== "UNEXPECTED") {
      const liveStock = await tx.stockItem.findFirst({
        where: { id: existingItem.stockItemId, businessId: input.businessId },
        select: { status: true, trayLocation: true },
      });
      if (liveStock && liveStock.status === "SOLD" && existingItem.expectedStatus !== "SOLD") {
        outcomeTag = "SOLD_DURING_AUDIT";
        updatedScanRow = await tx.stockAuditScanItem.update({
          where: { id: existingItem.id },
          data: {
            scanCount: { increment: 1 },
            scanResult: "SOLD_DURING_AUDIT",
            measuredNetWeight: existingItem.expectedNetWeight,
            measuredPieces: existingItem.expectedPieces,
            weightVariance: new Prisma.Decimal(0),
            resolutionNote:
              input.resolutionNote || "Sold on POS counter after audit session started.",
            lastScannedAt: now,
          },
        });
      } else if (
        liveStock &&
        liveStock.status !== existingItem.expectedStatus &&
        liveStock.status !== "SOLD"
      ) {
        outcomeTag = "TRANSFERRED_DURING_AUDIT";
        updatedScanRow = await tx.stockAuditScanItem.update({
          where: { id: existingItem.id },
          data: {
            scanCount: { increment: 1 },
            scanResult: "TRANSFERRED_DURING_AUDIT",
            measuredNetWeight: existingItem.expectedNetWeight,
            measuredPieces: existingItem.expectedPieces,
            weightVariance: new Prisma.Decimal(0),
            resolutionNote:
              input.resolutionNote ||
              `Status changed to ${liveStock.status} (${liveStock.trayLocation || "Vault"}) during audit.`,
            lastScannedAt: now,
          },
        });
      }
    }

    if (!updatedScanRow) {
      if (existingItem.isBulkLot) {
        const expNet = dec3(existingItem.expectedNetWeight || 0);
        const measNet =
          input.measuredNetWeight !== undefined && input.measuredNetWeight !== null
            ? dec3(input.measuredNetWeight)
            : expNet;
        if (measNet.lt(0)) {
          throw new StockAuditError("Measured weight cannot be negative.", 400, "VALIDATION_ERROR");
        }
        const measPieces =
          input.measuredPieces !== undefined && input.measuredPieces !== null
            ? Math.max(0, Math.floor(Number(input.measuredPieces)))
            : existingItem.expectedPieces;
        const variance = measNet.minus(expNet).toDecimalPlaces(3);
        const hasVariance =
          variance.abs().gt("0.005") || measPieces !== existingItem.expectedPieces;
        outcomeTag = hasVariance ? "BULK_VARIANCE" : "FOUND";
        updatedScanRow = await tx.stockAuditScanItem.update({
          where: { id: existingItem.id },
          data: {
            scanCount: { increment: 1 },
            measuredNetWeight: new Prisma.Decimal(measNet.toFixed(3)),
            measuredPieces: measPieces,
            weightVariance: new Prisma.Decimal(variance.toFixed(3)),
            scanResult: outcomeTag,
            ...(input.resolutionNote ? { resolutionNote: input.resolutionNote } : {}),
            lastScannedAt: now,
          },
        });
      } else if (existingItem.scanCount >= 1 && existingItem.scanResult !== "UNEXPECTED") {
        outcomeTag = "DUPLICATE_SCAN";
        updatedScanRow = await tx.stockAuditScanItem.update({
          where: { id: existingItem.id },
          data: {
            scanCount: { increment: 1 },
            scanResult: "DUPLICATE_SCAN",
            lastScannedAt: now,
          },
        });
      } else {
        const expNet = dec3(existingItem.expectedNetWeight || 0);
        const measNet =
          input.measuredNetWeight !== undefined && input.measuredNetWeight !== null
            ? dec3(input.measuredNetWeight)
            : expNet;
        const variance = measNet.minus(expNet).toDecimalPlaces(3);
        outcomeTag =
          existingItem.scanResult === "UNEXPECTED"
            ? "UNEXPECTED"
            : variance.abs().gt("0.01")
            ? "BULK_VARIANCE"
            : "FOUND";
        updatedScanRow = await tx.stockAuditScanItem.update({
          where: { id: existingItem.id },
          data: {
            scanCount: { increment: 1 },
            measuredNetWeight: new Prisma.Decimal(measNet.toFixed(3)),
            measuredPieces: existingItem.expectedPieces,
            weightVariance: new Prisma.Decimal(variance.toFixed(3)),
            scanResult: outcomeTag,
            ...(input.resolutionNote ? { resolutionNote: input.resolutionNote } : {}),
            lastScannedAt: now,
          },
        });
      }
    }
  } else {
    // Unexpected item — check if it exists in another tray/vault in this business
    outcomeTag = "UNEXPECTED";
    const matchInBiz = await tx.stockItem.findFirst({
      where: {
        businessId: input.businessId,
        OR: [{ barcode: rawCode }, { sku: rawCode }],
      },
      include: { product: true },
    });

    const measNet = matchInBiz
      ? dec3(input.measuredNetWeight ?? matchInBiz.netWeight ?? 0)
      : dec3(input.measuredNetWeight ?? 0);

    updatedScanRow = await tx.stockAuditScanItem.create({
      data: {
        sessionId: session.id,
        businessId: input.businessId,
        stockItemId: matchInBiz?.id || null,
        barcode: rawCode,
        sku: matchInBiz?.sku || null,
        title: matchInBiz
          ? `${matchInBiz.title} (From: ${matchInBiz.trayLocation || matchInBiz.status})`
          : `Unlisted Barcode ${rawCode}`,
        category: matchInBiz?.product?.category || null,
        metal: matchInBiz?.metal || null,
        purityKey: matchInBiz?.purityKey || null,
        trayLocation: matchInBiz?.trayLocation || "UNKNOWN",
        isBulkLot: false,
        expectedStatus: matchInBiz?.status || null,
        expectedNetWeight: new Prisma.Decimal(0),
        expectedPieces: 0,
        measuredNetWeight: new Prisma.Decimal(measNet.toFixed(3)),
        measuredPieces: 1,
        weightVariance: new Prisma.Decimal(measNet.toFixed(3)),
        scanCount: 1,
        scanResult: "UNEXPECTED",
        resolutionNote: matchInBiz
          ? `Found outside scoped tray/status (expected at ${matchInBiz.trayLocation || matchInBiz.status}).`
          : "Barcode does not match any active record in showroom inventory.",
        lastScannedAt: now,
      },
    });
  }

  const allItems = await tx.stockAuditScanItem.findMany({
    where: { sessionId: session.id },
    orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }],
  });
  const stats = summarizeSessionItems(allItems);

  const updatedSession = await tx.stockAuditSession.update({
    where: { id: session.id },
    data: {
      expectedCount: stats.expectedCount,
      scannedCount: stats.scannedCount,
      missingCount: stats.missingCount,
      unexpectedCount: stats.unexpectedCount,
      expectedTotalNetGrams: new Prisma.Decimal(stats.expectedTotalNetGrams.toFixed(3)),
      measuredTotalNetGrams: new Prisma.Decimal(stats.measuredTotalNetGrams.toFixed(3)),
      netVarianceGrams: new Prisma.Decimal(stats.netVarianceGrams.toFixed(3)),
    },
    include: { items: { orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }] } },
  });

  return {
    session: updatedSession,
    scanItem: updatedScanRow,
    outcomeTag,
    isDuplicate: outcomeTag === "DUPLICATE_SCAN",
    isUnexpected: outcomeTag === "UNEXPECTED",
  };
}

export async function submitAuditForReviewInTx(
  tx: any,
  input: { businessId: string; sessionId: string; submittedById?: string | null }
) {
  const session = await tx.stockAuditSession.findFirst({
    where: { id: input.sessionId, businessId: input.businessId },
    include: { items: true },
  });
  if (!session) {
    throw new StockAuditError("Audit session not found.", 404, "NOT_FOUND");
  }
  if (session.status !== "IN_PROGRESS") {
    throw new StockAuditError(
      `Only IN_PROGRESS audits can be submitted for review (current: ${session.status}).`,
      409,
      "CONFLICT"
    );
  }

  // Reconcile any PENDING items that were legitimately sold or transferred while audit was open
  const pendingItems = session.items.filter((i: any) => i.scanResult === "PENDING");
  for (const item of pendingItems) {
    if (item.stockItemId) {
      const liveStock = await tx.stockItem.findFirst({
        where: { id: item.stockItemId, businessId: input.businessId },
        select: { status: true, trayLocation: true },
      });
      if (liveStock && liveStock.status === "SOLD" && item.expectedStatus !== "SOLD") {
        await tx.stockAuditScanItem.update({
          where: { id: item.id },
          data: {
            scanResult: "SOLD_DURING_AUDIT",
            measuredNetWeight: item.expectedNetWeight,
            measuredPieces: item.expectedPieces,
            weightVariance: new Prisma.Decimal(0),
            resolutionNote: "Auto-reconciled: item was sold while audit was in progress.",
          },
        });
        continue;
      }
      if (
        liveStock &&
        liveStock.status !== item.expectedStatus &&
        liveStock.status !== "SOLD"
      ) {
        await tx.stockAuditScanItem.update({
          where: { id: item.id },
          data: {
            scanResult: "TRANSFERRED_DURING_AUDIT",
            measuredNetWeight: item.expectedNetWeight,
            measuredPieces: item.expectedPieces,
            weightVariance: new Prisma.Decimal(0),
            resolutionNote: `Auto-reconciled: status moved to ${liveStock.status} during audit.`,
          },
        });
        continue;
      }
    }

    await tx.stockAuditScanItem.update({
      where: { id: item.id },
      data: {
        scanResult: "MISSING",
        weightVariance: new Prisma.Decimal(dec3(item.expectedNetWeight || 0).negated().toFixed(3)),
      },
    });
  }

  const allItems = await tx.stockAuditScanItem.findMany({
    where: { sessionId: session.id },
    orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }],
  });
  const stats = summarizeSessionItems(allItems);

  return tx.stockAuditSession.update({
    where: { id: session.id },
    data: {
      status: "PENDING_REVIEW",
      submittedById: input.submittedById || null,
      submittedAt: new Date(),
      expectedCount: stats.expectedCount,
      scannedCount: stats.scannedCount,
      missingCount: stats.missingCount,
      unexpectedCount: stats.unexpectedCount,
      expectedTotalNetGrams: new Prisma.Decimal(stats.expectedTotalNetGrams.toFixed(3)),
      measuredTotalNetGrams: new Prisma.Decimal(stats.measuredTotalNetGrams.toFixed(3)),
      netVarianceGrams: new Prisma.Decimal(stats.netVarianceGrams.toFixed(3)),
    },
    include: { items: { orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }] } },
  });
}

export async function approveAndReconcileAuditInTx(tx: any, input: ApproveAuditInput) {
  const roleKey = String(input.approverRole || "").toUpperCase();
  if (
    roleKey &&
    !AUDIT_APPROVER_ROLES.has(roleKey) &&
    !ROLE_PERMISSIONS[roleKey as RoleType]?.MANAGE_EMPLOYEES
  ) {
    throw new StockAuditError(
      `Security Exception: Role '${roleKey}' is not authorized to approve stock audit adjustments.`,
      403,
      "FORBIDDEN"
    );
  }

  const session = await tx.stockAuditSession.findFirst({
    where: { id: input.sessionId, businessId: input.businessId },
    include: { items: true },
  });
  if (!session) {
    throw new StockAuditError("Audit session not found.", 404, "NOT_FOUND");
  }
  if (session.status === "APPROVED") {
    throw new StockAuditError("Audit session was already approved and reconciled.", 409, "CONFLICT");
  }
  if (session.status === "CANCELLED") {
    throw new StockAuditError("Cancelled audit session cannot be approved.", 409, "CONFLICT");
  }

  // Non-OWNER staff cannot self-approve their own physical count adjustments
  if (
    session.startedById &&
    input.approverId &&
    session.startedById === input.approverId &&
    roleKey &&
    roleKey !== "OWNER" &&
    roleKey !== "ADMIN"
  ) {
    throw new StockAuditError(
      "Separation of Duties: Auditor cannot self-approve stock adjustments; Owner or Admin review required.",
      403,
      "FORBIDDEN"
    );
  }

  const resolutionMap = new Map<string, { decision: string; note?: string }>();
  for (const r of input.itemResolutions || []) {
    resolutionMap.set(r.scanItemId, { decision: r.decision, note: r.note });
  }

  let totalInventoryAdjustmentCost = new Decimal(0);
  const adjustedItems: string[] = [];

  for (const item of session.items) {
    const explicitDecision = resolutionMap.get(item.id)?.decision;
    const explicitNote = resolutionMap.get(item.id)?.note;

    const shouldFlagMissing =
      (item.scanResult === "MISSING" || item.scanResult === "PENDING") &&
      (explicitDecision === "write_off_missing" ||
        (input.missingAction === "flag_missing" && explicitDecision !== "ignore"));

    const shouldAdjustBulk =
      item.scanResult === "BULK_VARIANCE" &&
      (explicitDecision === "adjust_bulk_weight" ||
        (input.missingAction === "flag_missing" && explicitDecision !== "ignore"));

    if (shouldFlagMissing && item.stockItemId) {
      const stock = await tx.stockItem.findFirst({
        where: { id: item.stockItemId, businessId: input.businessId },
      });
      if (stock && !["SOLD", "RETURNED_TO_SUPPLIER", "DAMAGED"].includes(stock.status)) {
        const netDec = dec3(stock.netWeight || 0);
        const grossDec = dec3(stock.grossWeight || 0);
        const fineDec = dec3(stock.fineGoldEq || stock.netWeight || 0);

        await tx.stockItem.update({
          where: { id: stock.id },
          data: {
            status: "DAMAGED",
            notes: `Flagged missing in Physical Audit ${session.auditNumber}`,
          },
        });
        await tx.stockMovement.create({
          data: {
            stockItemId: stock.id,
            fromStatus: stock.status,
            toStatus: "DAMAGED",
            fromLocation: stock.trayLocation || "SHOWCASE",
            toLocation: "Discrepancy Audit Lost & Found",
            reason: `Physical Stock Audit Discrepancy (${session.auditNumber})`,
            referenceType: "STOCK_AUDIT",
            referenceId: session.id,
            performedById: input.approverId || null,
          },
        });

        await recordMetalMovementInTx(tx, {
          businessId: input.businessId,
          branchId: stock.branchId,
          custodyLocation: inferCustodyLocationFromTray(stock.status, stock.trayLocation),
          ownershipType: "BUSINESS_OWNED",
          metal: stock.metal,
          purityKey: stock.purityKey,
          grossWeightDelta: grossDec.negated(),
          netWeightDelta: netDec.negated(),
          fineWeightDelta: fineDec.negated(),
          movementKind: "AUDIT_ADJUSTMENT",
          stockItemId: stock.id,
          sourceType: "STOCK_AUDIT",
          sourceId: session.id,
          actorId: input.approverId || null,
          notes: `Missing item write-off from ${session.auditNumber} (${stock.barcode})`,
        });

        const acq = new Decimal(stock.acquisitionCost?.toString() || "0").toDecimalPlaces(2);
        const fallbackVal = fineDec.times(input.valuationRatePerGram || 0).toDecimalPlaces(2);
        totalInventoryAdjustmentCost = totalInventoryAdjustmentCost.plus(acq.gt(0) ? acq : fallbackVal);
        adjustedItems.push(stock.barcode);
      }

      await tx.stockAuditScanItem.update({
        where: { id: item.id },
        data: {
          scanResult: "MISSING",
          adjustmentApproved: true,
          resolutionNote: explicitNote || "Flagged missing & quarantined on audit approval.",
        },
      });
    } else if (shouldAdjustBulk && item.stockItemId && item.measuredNetWeight !== null) {
      const stock = await tx.stockItem.findFirst({
        where: { id: item.stockItemId, businessId: input.businessId },
        include: { variant: true },
      });
      if (stock && !["SOLD", "RETURNED_TO_SUPPLIER"].includes(stock.status)) {
        const oldNet = dec3(stock.netWeight || 0);
        const newNet = dec3(item.measuredNetWeight);
        const deltaNet = newNet.minus(oldNet).toDecimalPlaces(3);
        if (deltaNet.abs().gt("0.005")) {
          const ratio = oldNet.gt(0) ? newNet.div(oldNet) : new Decimal(1);
          const oldFine = dec3(stock.fineGoldEq || stock.netWeight || 0);
          const newFine = oldFine.times(ratio).toDecimalPlaces(3);
          const deltaFine = newFine.minus(oldFine).toDecimalPlaces(3);
          const newGross = dec3(stock.grossWeight || 0).plus(deltaNet).toDecimalPlaces(3);

          await tx.stockItem.update({
            where: { id: stock.id },
            data: {
              grossWeight: new Prisma.Decimal(Decimal.max(0, newGross).toFixed(3)),
              netWeight: new Prisma.Decimal(Decimal.max(0, newNet).toFixed(3)),
              fineGoldEq: new Prisma.Decimal(Decimal.max(0, newFine).toFixed(3)),
            },
          });

          if (stock.variant && item.measuredPieces !== null && item.measuredPieces !== undefined) {
            const attrs =
              stock.variant.attributes && typeof stock.variant.attributes === "object"
                ? (stock.variant.attributes as Record<string, any>)
                : {};
            await tx.productVariant.update({
              where: { id: stock.variant.id },
              data: {
                attributes: { ...attrs, pieceCount: item.measuredPieces },
              },
            });
          }

          await tx.stockMovement.create({
            data: {
              stockItemId: stock.id,
              fromStatus: stock.status,
              toStatus: stock.status,
              fromLocation: stock.trayLocation || "SHOWCASE",
              toLocation: stock.trayLocation || "SHOWCASE",
              reason: `Audit bulk weight reconciliation (${oldNet.toFixed(3)}g -> ${newNet.toFixed(3)}g) [${session.auditNumber}]`,
              referenceType: "STOCK_AUDIT",
              referenceId: session.id,
              performedById: input.approverId || null,
            },
          });

          await recordMetalMovementInTx(tx, {
            businessId: input.businessId,
            branchId: stock.branchId,
            custodyLocation: inferCustodyLocationFromTray(stock.status, stock.trayLocation),
            ownershipType: "BUSINESS_OWNED",
            metal: stock.metal,
            purityKey: stock.purityKey,
            grossWeightDelta: deltaNet,
            netWeightDelta: deltaNet,
            fineWeightDelta: deltaFine,
            movementKind: "AUDIT_ADJUSTMENT",
            stockItemId: stock.id,
            sourceType: "STOCK_AUDIT",
            sourceId: session.id,
            actorId: input.approverId || null,
            notes: `Bulk variance reconciled in ${session.auditNumber}`,
          });

          const ratePerG = new Decimal(input.valuationRatePerGram || 0);
          if (ratePerG.gt(0) && deltaFine.lt(0)) {
            totalInventoryAdjustmentCost = totalInventoryAdjustmentCost.plus(
              deltaFine.abs().times(ratePerG).toDecimalPlaces(2)
            );
          }
          adjustedItems.push(stock.barcode);
        }
      }

      await tx.stockAuditScanItem.update({
        where: { id: item.id },
        data: {
          adjustmentApproved: true,
          resolutionNote: explicitNote || "Bulk weight variance adjusted on audit approval.",
        },
      });
    } else if (item.scanResult === "PENDING") {
      await tx.stockAuditScanItem.update({
        where: { id: item.id },
        data: {
          scanResult: "MISSING",
          weightVariance: new Prisma.Decimal(dec3(item.expectedNetWeight || 0).negated().toFixed(3)),
          resolutionNote: explicitNote || "Retained in inventory per reviewer decision.",
        },
      });
    }
  }

  let voucherNumber: string | null = null;
  const hasGlDelegates =
    typeof tx.journalEntry?.create === "function" &&
    (typeof tx.account?.findMany === "function" || typeof tx.account?.findUnique === "function");

  if (totalInventoryAdjustmentCost.gt(0) && hasGlDelegates) {
    voucherNumber = await allocateFySequenceNumber(tx, input.businessId, "AUDV");
    await postBalancedJournalEntry(tx, input.businessId, {
      voucherNumber,
      description: `Physical Stock Audit Reconciliation (${session.auditNumber})`,
      date: new Date(),
      branchId: session.branchId || null,
      transactionType: "STOCK_AUDIT_ADJUSTMENT",
      idempotencyKey: `audit-gl:${session.id}`,
      createdById: input.approverId || undefined,
      lines: [
        { accountCode: "4080", debit: totalInventoryAdjustmentCost, credit: 0 },
        { accountCode: "1040", debit: 0, credit: totalInventoryAdjustmentCost },
      ],
    });
  }

  const finalItems = await tx.stockAuditScanItem.findMany({
    where: { sessionId: session.id },
    orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }],
  });
  const stats = summarizeSessionItems(finalItems);

  const approvedSession = await tx.stockAuditSession.update({
    where: { id: session.id },
    data: {
      status: "APPROVED",
      approvedById: input.approverId || null,
      approvedAt: new Date(),
      approvalNotes: input.approvalNotes || null,
      missingAction: input.missingAction,
      reconciliationGlVoucher: voucherNumber,
      expectedCount: stats.expectedCount,
      scannedCount: stats.scannedCount,
      missingCount: stats.missingCount,
      unexpectedCount: stats.unexpectedCount,
      expectedTotalNetGrams: new Prisma.Decimal(stats.expectedTotalNetGrams.toFixed(3)),
      measuredTotalNetGrams: new Prisma.Decimal(stats.measuredTotalNetGrams.toFixed(3)),
      netVarianceGrams: new Prisma.Decimal(stats.netVarianceGrams.toFixed(3)),
    },
    include: { items: { orderBy: [{ trayLocation: "asc" }, { barcode: "asc" }] } },
  });

  if (typeof tx.auditLog?.create === "function") {
    await tx.auditLog.create({
      data: {
        userId: input.approverId || undefined,
        action: "STOCK_AUDIT_APPROVED",
        entityType: "STOCK_AUDIT_SESSION",
        entityId: session.id,
        newData: {
          auditNumber: session.auditNumber,
          missingAction: input.missingAction,
          adjustedItems,
          glVoucher: voucherNumber,
          missingCount: stats.missingCount,
          unexpectedCount: stats.unexpectedCount,
          netVarianceGrams: stats.netVarianceGrams,
        },
      },
    });
  }

  return { session: approvedSession, adjustedItems, glVoucher: voucherNumber };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportAuditDiscrepancyCsv(session: any): string {
  const header = [
    "Audit Number",
    "Barcode",
    "SKU",
    "Title",
    "Tray Location",
    "Scan Result",
    "Expected Net (g)",
    "Measured Net (g)",
    "Variance (g)",
    "Expected Pcs",
    "Measured Pcs",
    "Scan Count",
    "Adjustment Approved",
    "Resolution Note",
  ].join(",");

  const rows = (session.items || []).map((it: any) =>
    [
      session.auditNumber,
      it.barcode,
      it.sku || "",
      it.title,
      it.trayLocation || "",
      it.scanResult,
      it.expectedNetWeight,
      it.measuredNetWeight ?? "",
      it.weightVariance,
      it.expectedPieces,
      it.measuredPieces ?? "",
      it.scanCount,
      it.adjustmentApproved ? "YES" : "NO",
      it.resolutionNote || "",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [header, ...rows].join("\n");
}
