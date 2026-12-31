import { NextResponse } from "next/server";
import { processPendingOutboxEvents } from "@/lib/events/durableWorker";
import { runSubscriptionLifecycleSweep } from "@/lib/entitlements/service";

/**
 * Serverless Cron Endpoint for Durable Outbox Event Processing:
 * Can be scheduled via Vercel Cron, GCP Cloud Scheduler, or external monitor.
 * Secured by Bearer CRON_SECRET or ADMIN_SESSION_SECRET.
 */
export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET || process.env.ADMIN_SESSION_SECRET;

    if (!cronSecret) {
      return NextResponse.json(
        { error: "Server error: CRON_SECRET or ADMIN_SESSION_SECRET must be configured." },
        { status: 500 }
      );
    }

    if (!authHeader || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { error: "Unauthorized cron invocation. Invalid or missing secret." },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const batchSize = Math.min(100, Math.max(1, parseInt(searchParams.get("batch") || "25", 10)));

    const [results, lifecycleSweep] = await Promise.all([
      processPendingOutboxEvents(batchSize),
      runSubscriptionLifecycleSweep(),
    ]);

    return NextResponse.json({
      success: true,
      processedCount: results.length,
      lifecycleSweep,
      timestamp: new Date().toISOString(),
      results,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: "Failed to execute outbox worker cron.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return POST(request);
}
