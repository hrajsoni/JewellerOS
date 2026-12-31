import { NextRequest, NextResponse } from "next/server";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import { assertLaunchModuleEnabled } from "@/lib/featureFlags";
import { generateEInvoice, isEInvoiceMandatory } from "@/lib/einvoicing/service";
import { FinalizedInvoice } from "@/modules/invoicing/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const session = await requirePermission(req, "FINALIZE_RETAIL_BILL", body);
    const businessId = session.businessId;

    const flagGate = assertLaunchModuleEnabled("einvoice");
    if (!flagGate.allowed) {
      return NextResponse.json(
        { error: flagGate.reason, code: "MODULE_DISABLED_BY_LAUNCH_FLAG" },
        { status: 403 }
      );
    }

    const access = await checkFeatureAccess(businessId, "module.pos");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "POS & e-Invoicing feature is restricted by your subscription.", code: "ENTITLEMENT_RESTRICTED" },
        { status: 403 }
      );
    }

    const gspConfigured = process.env.JEWELBILL_GSP_CONFIGURED === "true";

    const invoice: FinalizedInvoice = body.invoice;

    if (!invoice || !invoice.invoiceNumber) {
      return NextResponse.json(
        { error: "Invalid request: FinalizedInvoice payload is required." },
        { status: 400 }
      );
    }

    const annualTurnoverCr = body.annualTurnoverCr || 5;
    const isMandatory = isEInvoiceMandatory(invoice, annualTurnoverCr);

    const result = await generateEInvoice(invoice, {
      annualTurnoverCr,
      sellerOverride: body.sellerOverride,
    });

    return NextResponse.json({
      businessId,
      isMandatory,
      isPreviewOnly: !gspConfigured,
      gspStatus: gspConfigured ? "LIVE_GSP" : "PREVIEW_SANDBOX_ONLY",
      notice: gspConfigured
        ? undefined
        : "D7 Preview: Sandbox IRN payload only until live GSP credentials are activated.",
      ...result,
    });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: error.message || "E-Invoice generation failed" },
      { status: 500 }
    );
  }
}
