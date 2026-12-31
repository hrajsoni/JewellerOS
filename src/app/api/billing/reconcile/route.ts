import { NextResponse } from "next/server";
import { requireBillingAuthority, authErrorResponse } from "@/lib/authSessionHelper";
import { reconcilePendingOrderFromGateway } from "@/lib/payments/gatewayService";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const session = await requireBillingAuthority(request, body);
    const { paymentId, gatewayOrderId } = body;

    if (!paymentId && !gatewayOrderId) {
      return NextResponse.json({ error: "paymentId or gatewayOrderId is required." }, { status: 400 });
    }

    const result = await reconcilePendingOrderFromGateway({
      businessId: session.businessId,
      paymentId: paymentId ? String(paymentId) : undefined,
      gatewayOrderId: gatewayOrderId ? String(gatewayOrderId) : undefined,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: error?.message || "Failed to reconcile gateway payment." },
      { status: 400 }
    );
  }
}
