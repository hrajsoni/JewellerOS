import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { ensureBusinessRecord } from '@/lib/prismaBusinessHelper';
import { extractSessionFromRequest } from '@/lib/authSessionHelper';
import {
  processServerOutboxBatch,
  type ServerSyncMutationInput,
} from '@/lib/offline/serverSync';

/**
 * Next.js API Route handler for /api/sync/outbox.
 * Validates authentication session and businessId, then runs batch sync.
 */
export async function POST(request: Request) {
  try {
    // Parse request body
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    // 1. Session & BusinessId Extraction (Strict cryptographic check)
    const session = extractSessionFromRequest(request, body);

    if (!session || !session.businessId) {
      return NextResponse.json(
        { error: 'Unauthorized: Active session and businessId are required.' },
        { status: 401 }
      );
    }

    const targetBusinessId = session.businessId;

    if (targetBusinessId) {
      try {
        await ensureBusinessRecord(targetBusinessId);
      } catch {}
    }

    // Normalize mutations input
    let mutations: ServerSyncMutationInput[] = [];
    if (Array.isArray(body)) {
      mutations = body;
    } else if (Array.isArray(body.mutations)) {
      mutations = body.mutations;
    } else if (body.idempotencyKey) {
      mutations = [body];
    }

    if (mutations.length === 0) {
      return NextResponse.json({
        success: true,
        syncedCount: 0,
        results: [],
      });
    }

    const { syncedCount, results } = await processServerOutboxBatch(mutations, {
      session,
      businessId: targetBusinessId,
      prismaClient: prisma,
    });

    return NextResponse.json({
      success: true,
      syncedCount,
      results,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        error: 'Internal server error while processing sync outbox.',
        details: err?.message || String(err),
      },
      { status: 500 }
    );
  }
}
