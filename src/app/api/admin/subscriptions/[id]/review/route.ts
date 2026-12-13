import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/adminAuth";
import {
  approveManualPaymentByAdmin,
  rejectManualPaymentByAdmin,
} from "@/lib/payments/gatewayService";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSession(request, ["SUPER_ADMIN", "BILLING_OPS"]);
  if ("error" in auth) return auth.error;

  const { id: paymentId } = await params;

  try {
    const body = await request.json();
    const { action, notes, reason } = body;

    if (action === "APPROVE") {
      const result = await approveManualPaymentByAdmin(paymentId, auth.session.id, notes);
      return NextResponse.json({ success: true, result });
    } else if (action === "REJECT") {
      if (!reason) {
        return NextResponse.json({ error: "Rejection reason is required." }, { status: 400 });
      }
      const result = await rejectManualPaymentByAdmin(paymentId, auth.session.id, reason);
      return NextResponse.json({ success: true, result });
    }

    return NextResponse.json({ error: "Invalid action. Use APPROVE or REJECT." }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to review manual payment.", details: String(error) },
      { status: 500 }
    );
  }
}
