import { z } from "zod";
import prisma from "@/lib/prisma";
import {
  ApiContractError,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  validateWithSchema,
} from "@/lib/api/contracts";
import {
  resolveKarigarPortalSessionInTx,
  submitKarigarPortalProgressInTx,
} from "@/lib/portals/externalPortalService";

const KarigarProgressSchema = z.object({
  token: z.string().min(8).optional(),
  jobCardId: z.string().min(1),
  stage: z.enum([
    "casting",
    "filing_polishing",
    "stone_setting",
    "hallmarking_ready",
    "ready_for_pickup",
  ]),
  note: z.string().max(400).optional(),
});

function extractToken(request: Request, bodyToken?: string): string {
  const headerToken = request.headers.get("x-karigar-token");
  const urlToken = new URL(request.url).searchParams.get("token");
  const token = (bodyToken || headerToken || urlToken || "").trim();
  if (!token) {
    throw new ApiContractError("UNAUTHORIZED", "Karigar portal token is required.");
  }
  return token;
}

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const token = extractToken(request);
    const data = await prisma.$transaction((tx) => resolveKarigarPortalSessionInTx(tx, token));
    return apiSuccessResponse(
      {
        showroomName: data.showroomName,
        karigar: data.karigar,
        jobCards: data.jobCards,
        updates: data.updates,
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/karigar/portal",
      fallbackMessage: "Failed to load Karigar portal.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const body = validateWithSchema(KarigarProgressSchema, rawBody);
    const token = extractToken(request, body.token);

    const update = await prisma.$transaction((tx) =>
      submitKarigarPortalProgressInTx(tx, {
        rawToken: token,
        jobCardId: body.jobCardId,
        stage: body.stage,
        note: body.note,
      })
    );
    return apiSuccessResponse({ update }, { status: 201, requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/karigar/portal",
      fallbackMessage: "Failed to record workshop progress.",
    });
  }
}
