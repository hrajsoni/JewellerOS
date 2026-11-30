import { NextRequest, NextResponse } from "next/server";
import { requireMerchantBusinessId } from "@/lib/authSessionHelper";
import { generateEInvoice, isEInvoiceMandatory } from "@/lib/einvoicing/service";
import { FinalizedInvoice } from "@/modules/invoicing/types";

export async function POST(req: NextRequest) {
  try {
    const businessId = await requireMerchantBusinessId(req);
    const body = await req.json();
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
      ...result,
    });
  } catch (error: any) {
    if (error.message === "UNAUTHORIZED_NO_SESSION" || error.message?.includes("Merchant session required")) {
      return NextResponse.json({ error: "Unauthorized merchant session" }, { status: 401 });
    }
    return NextResponse.json(
      { error: error.message || "E-Invoice generation failed" },
      { status: 500 }
    );
  }
}
