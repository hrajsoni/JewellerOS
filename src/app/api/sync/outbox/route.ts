import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { ensureBusinessRecord } from '@/lib/prismaBusinessHelper';
import {
  requirePermission,
  requireBranchScope,
  authErrorResponse,
} from '@/lib/authSessionHelper';
import {
  processServerOutboxBatch,
  type ServerSyncMutationInput,
} from '@/lib/offline/serverSync';

/**
 * Next.js API Route handler for /api/sync/outbox.
 * Validates authentication session, permission, businessId, and branch scope, then runs batch sync.
 */
export async function POST(request: Request) {
  try {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const session = await requirePermission(request, 'FINALIZE_RETAIL_BILL', body);
    const targetBusinessId = session.businessId;
    const scopedBranchId = await requireBranchScope(request, session, body);

    if (targetBusinessId) {
      try {
        await ensureBusinessRecord(targetBusinessId);
      } catch {}
    }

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
      branchId: scopedBranchId,
      prismaClient: prisma,
    });

    return NextResponse.json({
      success: true,
      syncedCount,
      results,
    });
  } catch (err: any) {
    if (String(err?.message || '').startsWith('Authentication Required:')) {
      return NextResponse.json(
        { error: 'Unauthorized: Active session and businessId are required.' },
        { status: 401 }
      );
    }
    const authErr = authErrorResponse(err);
    if (authErr) return authErr;
    return NextResponse.json(
      {
        error: 'Internal server error while processing sync outbox.',
        details: err?.message || String(err),
      },
      { status: 500 }
    );
  }
}
