import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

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

  // 2. Outbox Queue Health Check
  try {
    const staleTime = new Date(Date.now() - 5 * 60 * 1000); // 5 mins ago
    const pendingCount = await prisma.platformOutboxEvent.count({
      where: {
        status: "PENDING",
        createdAt: { lt: staleTime },
      },
    });

    checks.outboxQueue = {
      status: pendingCount > 50 ? "DOWN" : "UP",
      message: pendingCount > 50 ? `High backlog: ${pendingCount} stale pending events` : `Healthy (${pendingCount} stale events)`,
    };
  } catch (err: any) {
    checks.outboxQueue = {
      status: "DOWN",
      message: err.message || "Failed to inspect outbox",
    };
  }

  // 3. Process & Memory Metrics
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
      release: "1.0.0-phase5-enterprise",
      timestamp: new Date().toISOString(),
      durationMs: totalDurationMs,
      checks,
      systemMetrics,
    },
    { status: isHealthy ? 200 : 503 }
  );
}
