import { z } from "zod";
import prisma from "@/lib/prisma";
import {
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  validateWithSchema,
} from "@/lib/api/contracts";
import {
  resolvePublicCatalogueInTx,
  submitCatalogueEnquiryInTx,
} from "@/lib/catalogue/shareService";

const EnquirySchema = z.object({
  stockItemId: z.string().optional(),
  customerName: z.string().min(2).max(100),
  customerPhone: z.string().min(6).max(20),
  message: z.string().max(500).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const requestId = getOrCreateRequestId(request);
  try {
    const { token } = await context.params;
    const data = await prisma.$transaction((tx) => resolvePublicCatalogueInTx(tx, token));
    return apiSuccessResponse(data, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/public/catalogue/[token]",
      fallbackMessage: "Failed to load shared catalogue.",
    });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const requestId = getOrCreateRequestId(request);
  try {
    const { token } = await context.params;
    const rawBody = await parseJsonBody(request);
    const body = validateWithSchema(EnquirySchema, rawBody);

    const enquiry = await prisma.$transaction((tx) =>
      submitCatalogueEnquiryInTx(tx, {
        rawToken: token,
        stockItemId: body.stockItemId,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        message: body.message,
      })
    );
    return apiSuccessResponse({ enquiry }, { status: 201, requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/public/catalogue/[token]",
      fallbackMessage: "Failed to submit enquiry.",
    });
  }
}
