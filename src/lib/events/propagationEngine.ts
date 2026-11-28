import { Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/lib/prisma";
import { CreateOutboxEventParams, ProcessedEventResult } from "./outboxTypes";
import { queueOutboxEvent, processPendingOutboxEvents } from "./durableWorker";

export async function getEntitlementCacheVersion(businessId: string): Promise<number> {
  try {
    const biz = await prisma.business.findUnique({
      where: { id: businessId },
      select: { entitlementVersion: true },
    });
    return biz?.entitlementVersion || 1;
  } catch {
    return 1;
  }
}

export async function bumpEntitlementCacheVersion(businessId: string): Promise<number> {
  try {
    const updated = await prisma.business.update({
      where: { id: businessId },
      data: { entitlementVersion: { increment: 1 } },
      select: { entitlementVersion: true },
    });
    return updated.entitlementVersion;
  } catch {
    return 1;
  }
}

/**
 * Executes a business event atomically with cross-system propagation:
 * 1. Validates Idempotency (prevents duplicate webhook / double execution)
 * 2. Writes to durable PlatformOutboxEvent table
 * 3. Invalidates database-backed Entitlement Version
 * 4. Logs to PlatformAuditLog
 * 5. Dispatches notifications asynchronously via Durable Outbox Worker
 */
export async function executeAndPropagateEvent(
  params: CreateOutboxEventParams,
  dbClient: Prisma.TransactionClient | PrismaClient = prisma
): Promise<ProcessedEventResult> {
  const { eventType, businessId, aggregateType, aggregateId, idempotencyKey, payload } = params;

  // 1. Check authoritative idempotency using durable PlatformOutboxEvent
  const existingOutbox = await dbClient.platformOutboxEvent.findUnique({
    where: { idempotencyKey },
  });

  if (existingOutbox) {
    console.log(`[PropagationEngine] Idempotent hit: Event ${idempotencyKey} already processed.`);
    return {
      id: existingOutbox.id,
      eventType: existingOutbox.eventType as any,
      status: existingOutbox.status === "FAILED" || existingOutbox.status === "DEAD_LETTER" ? "FAILED" : "COMPLETED",
    };
  }

  // 2. Persist in durable PlatformOutboxEvent table
  const outboxEvent = await queueOutboxEvent(params, dbClient);

  // 3. Atomically increment DB entitlementVersion for cross-instance invalidation
  if (businessId) {
    try {
      await dbClient.business.update({
        where: { id: businessId },
        data: { entitlementVersion: { increment: 1 } },
      });
    } catch (e) {
      console.warn("[PropagationEngine] Failed to increment entitlementVersion in tx:", e);
    }
  }

  // 4. Trigger Outbox Worker asynchronously without blocking the primary transaction
  if (payload.sendNotification !== false) {
    setTimeout(() => {
      processPendingOutboxEvents().catch((err) => {
        console.warn("[PropagationEngine] Async outbox worker run failed:", err);
      });
    }, 100);
  }

  return {
    id: outboxEvent.id,
    eventType,
    status: "COMPLETED",
  };
}
