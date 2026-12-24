import { redactPiiForLogs } from "@/lib/security/hardening";

export type LogLevel = "INFO" | "WARN" | "ERROR";

export interface StructuredLogPayload {
  level: LogLevel;
  event: string;
  correlationId?: string;
  route?: string;
  businessId?: string;
  userId?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

interface TelemetrySample {
  route: string;
  status: number;
  durationMs: number;
  timestamp: number;
}

const telemetryRing: TelemetrySample[] = [];
const MAX_TELEMETRY_SAMPLES = 500;

export function logStructuredEvent(payload: StructuredLogPayload): string {
  const safeRecord = {
    ts: new Date().toISOString(),
    level: payload.level,
    event: payload.event,
    ...(payload.correlationId ? { correlationId: payload.correlationId } : {}),
    ...(payload.route ? { route: payload.route } : {}),
    ...(payload.businessId ? { businessId: payload.businessId } : {}),
    ...(payload.userId ? { userId: payload.userId } : {}),
    ...(payload.durationMs !== undefined ? { durationMs: payload.durationMs } : {}),
    ...(payload.meta ? { meta: redactPiiForLogs(payload.meta) } : {}),
  };

  const serialized = JSON.stringify(safeRecord);
  if (payload.level === "ERROR") console.error(serialized);
  else if (payload.level === "WARN") console.warn(serialized);
  else console.info(serialized);
  return serialized;
}

export function recordApiTelemetry(sample: {
  route: string;
  status: number;
  durationMs: number;
}): void {
  if (telemetryRing.length >= MAX_TELEMETRY_SAMPLES) {
    telemetryRing.shift();
  }
  telemetryRing.push({
    route: sample.route,
    status: sample.status,
    durationMs: Math.max(0, Math.round(sample.durationMs)),
    timestamp: Date.now(),
  });
}

export function getTelemetrySummary(windowMs = 15 * 60 * 1000) {
  const cutoff = Date.now() - windowMs;
  const recent = telemetryRing.filter((s) => s.timestamp >= cutoff);
  const durations = recent.map((s) => s.durationMs).sort((a, b) => a - b);
  const p95LatencyMs =
    durations.length > 0 ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] : 0;
  const errorCount = recent.filter((s) => s.status >= 500).length;
  const slowCount = recent.filter((s) => s.durationMs >= 500).length;

  return {
    sampleCount: recent.length,
    serverErrorCount: errorCount,
    errorRatePercent: recent.length > 0 ? Number(((errorCount / recent.length) * 100).toFixed(2)) : 0,
    p95LatencyMs,
    slowRequestsOver500ms: slowCount,
  };
}
