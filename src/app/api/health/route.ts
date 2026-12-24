import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTelemetrySummary } from "@/lib/observability/logger";

export async function GET() {
  const startTime = Date.now();
  const checks: Record<string, { status: "UP" | "DOWN"; latencyMs?: number; message?: string }> = {};

  // 1. Database Health Check
  try {
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    checks.database = {
      status: "UP",
      latencyMs: Date.now() - dbStart,
    };
  } catch (err: any) {
    checks.database = {
      status: "DOWN",
      message: err.message || "Database connection error",
    };
  }

  // 2. Outbox & Offline Sync Queue Health Check
  let failedOutboxCount = 0;
  let syncConflictsCount = 0;
  try {
    const staleTime = new Date(Date.now() - 5 * 60 * 1000);
    const [pendingCount, failedOutbox, syncConflicts] = await Promise.all([
      prisma.platformOutboxEvent.count({
        where: { status: "PENDING", createdAt: { lt: staleTime } },
      }),
      prisma.platformOutboxEvent.count({ where: { status: "FAILED" } }),
      prisma.offlineOutboxMutation.count({ where: { status: "CONFLICT" } }),
    ]);
    failedOutboxCount = failedOutbox;
    syncConflictsCount = syncConflicts;

    checks.outboxQueue = {
      status: pendingCount > 50 ? "DOWN" : "UP",
      message:
        pendingCount > 50
          ? `High backlog: ${pendingCount} stale pending events`
          : `Healthy (${pendingCount} stale, ${failedOutbox} failed, ${syncConflicts} sync conflicts)`,
    };
  } catch (err: any) {
    checks.outboxQueue = {
      status: "DOWN",
      message: err.message || "Failed to inspect outbox",
    };
  }

  const memory = process.memoryUsage();
  const systemMetrics = {
    uptimeSeconds: Math.round(process.uptime()),
    heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
    heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
    rssMb: Math.round(memory.rss / 1024 / 1024),
  };

  const isHealthy = Object.values(checks).every((c) => c.status === "UP");
  const totalDurationMs = Date.now() - startTime;

  return NextResponse.json(
    {
      status: isHealthy ? "HEALTHY" : "DEGRADED",
      release: "2.0.0-upgrade-complete",
      timestamp: new Date().toISOString(),
      durationMs: totalDurationMs,
      checks,
      queues: {
        failedOutboxCount,
        syncConflictsCount,
      },
      telemetry: getTelemetrySummary(),
      systemMetrics,
    },
    { status: isHealthy ? 200 : 503 }
  );
}
