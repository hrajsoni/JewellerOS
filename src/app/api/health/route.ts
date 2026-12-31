import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTelemetrySummary } from "@/lib/observability/logger";
import { verifyAdminToken } from "@/lib/adminAuth";

function isAuthorizedHealthInspector(request?: Request): boolean {
  if (!request) return false;
  const expectedToken = (process.env.HEALTH_METRICS_TOKEN || "").trim();
  const providedToken = (request.headers.get("x-health-token") || "").trim();
  if (expectedToken && providedToken && providedToken === expectedToken) {
    return true;
  }
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/jewellery_os_admin_session=([^;]+)/);
  if (match) {
    return Boolean(verifyAdminToken(decodeURIComponent(match[1])));
  }
  return false;
}

export async function GET(request: Request) {
  const startTime = Date.now();
  const includePrivilegedMetrics = isAuthorizedHealthInspector(request);
  const checks: Record<string, { status: "UP" | "DOWN"; latencyMs?: number; message?: string }> = {};

  // 1. Database Health Check
  try {
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    checks.database = {
      status: "UP",
      ...(includePrivilegedMetrics ? { latencyMs: Date.now() - dbStart } : {}),
    };
  } catch (err: any) {
    checks.database = {
      status: "DOWN",
      message: includePrivilegedMetrics ? err.message || "Database connection error" : "Database unreachable",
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
      ...(includePrivilegedMetrics
        ? {
            message:
              pendingCount > 50
                ? `High backlog: ${pendingCount} stale pending events`
                : `Healthy (${pendingCount} stale, ${failedOutbox} failed, ${syncConflicts} sync conflicts)`,
          }
        : {}),
    };
  } catch (err: any) {
    checks.outboxQueue = {
      status: "DOWN",
      ...(includePrivilegedMetrics ? { message: err.message || "Failed to inspect outbox" } : {}),
    };
  }

  const isHealthy = Object.values(checks).every((c) => c.status === "UP");
  const totalDurationMs = Date.now() - startTime;

  if (!includePrivilegedMetrics) {
    return NextResponse.json(
      {
        status: isHealthy ? "HEALTHY" : "DEGRADED",
        release: "2.0.0-upgrade-complete",
        timestamp: new Date().toISOString(),
        durationMs: totalDurationMs,
        checks,
      },
      { status: isHealthy ? 200 : 503 }
    );
  }

  const memory = process.memoryUsage();
  const systemMetrics = {
    uptimeSeconds: Math.round(process.uptime()),
    heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
    heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
    rssMb: Math.round(memory.rss / 1024 / 1024),
  };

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
