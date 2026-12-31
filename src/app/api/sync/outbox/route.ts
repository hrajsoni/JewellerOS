import prisma from '@/lib/prisma';
import { ensureBusinessRecord } from '@/lib/prismaBusinessHelper';
import {
  requirePermission,
  requireBranchScope,
} from '@/lib/authSessionHelper';
import { assertLaunchModuleEnabled } from '@/lib/featureFlags';
import {
  processServerOutboxBatch,
  type ServerSyncMutationInput,
} from '@/lib/offline/serverSync';
import {
  ApiContractError,
  OutboxRequestSchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
} from '@/lib/api/contracts';

/**
 * Next.js API Route handler for /api/sync/outbox.
 * Validates authentication session, permission, businessId, and branch scope, then runs batch sync.
 */
export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request, OutboxRequestSchema);
    const body = rawBody as any;

    const session = await requirePermission(request, 'FINALIZE_RETAIL_BILL', body);
    const syncGate = assertLaunchModuleEnabled('offline_sync');
    if (!syncGate.allowed) {
      throw new ApiContractError('FORBIDDEN', syncGate.reason || 'Offline sync disabled.');
    }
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
      return apiSuccessResponse(
        {
          syncedCount: 0,
          results: [],
        },
        { requestId }
      );
    }

    const { syncedCount, results } = await processServerOutboxBatch(mutations, {
      session,
      businessId: targetBusinessId,
      branchId: scopedBranchId,
      prismaClient: prisma,
    });

    return apiSuccessResponse(
      {
        syncedCount,
        results,
      },
      { requestId }
    );
  } catch (err: any) {
    return apiErrorResponse(err, requestId, {
      route: 'POST /api/sync/outbox',
      fallbackMessage: 'Internal server error while processing sync outbox.',
    });
  }
}
