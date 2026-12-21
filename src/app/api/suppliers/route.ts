import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { mapDbSupplier, mapDbSupplierPayment } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "VIEW_PURCHASE_COSTS");
    const tenantId = session.businessId;

    const [suppliers, payments] = await Promise.all([
      prisma.supplier.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
      prisma.supplierPayment.findMany({
        where: { businessId: tenantId },
        include: { supplier: { select: { name: true } } },
        orderBy: { date: "desc" },
        take: 100,
      }),
    ]);

    return NextResponse.json({
      success: true,
      suppliers: suppliers.map(mapDbSupplier),
      payments: payments.map(mapDbSupplierPayment),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch suppliers.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "VIEW_PURCHASE_COSTS", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }
    const { action, payload = {} } = body;

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Supplier operations disabled for current plan." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);

    if (action === "record_payment") {
      const targetSupplierId = payload.supplierId || body.supplierId;
      if (!targetSupplierId) {
        return NextResponse.json(
          { error: "supplierId is required to record payment." },
          { status: 400 }
        );
      }

      const amtDec = new Decimal(String(payload.amount ?? 0)).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
      );
      if (!amtDec.isFinite() || amtDec.lte(0)) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Supplier payment amount must be positive." },
          { status: 400 }
        );
      }

      const idemKey = payload.idempotencyKey || body.idempotencyKey;
      const method = payload.method || "Cash";

      const res = await prisma.$transaction(async (tx) => {
        if (idemKey) {
          const dup = await tx.supplierPayment.findFirst({
            where: { businessId, idempotencyKey: String(idemKey) } as any,
          });
          if (dup) {
            throw new Error(
              "DUPLICATE_SUBMISSION: This supplier payment idempotencyKey was already recorded."
            );
          }
        }

        await tx.$executeRaw`
          SELECT id FROM "suppliers" WHERE id = ${String(targetSupplierId)} AND "businessId" = ${businessId} FOR UPDATE
        `;

        const existingSupplier = await tx.supplier.findFirst({
          where: { id: String(targetSupplierId), businessId },
        });
        if (!existingSupplier) {
          throw new Error("SUPPLIER_NOT_FOUND");
        }

        const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SPAY");
        const cashAcct = resolveCashBankAccountCode(method);

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Supplier Settlement for ${existingSupplier.name} via ${method}`,
          date: new Date(),
          idempotencyKey: idemKey ? `spay-jv:${idemKey}` : undefined,
          createdById: session.id,
          lines: [
            { accountCode: "2010", debit: amtDec, credit: 0 },
            { accountCode: cashAcct, debit: 0, credit: amtDec },
          ],
        });

        const supplier = await tx.supplier.update({
          where: { id: existingSupplier.id },
          data: { outstandingDue: { decrement: new Prisma.Decimal(amtDec.toFixed(2)) } },
        });

        const payment = await tx.supplierPayment.create({
          data: {
            businessId,
            supplierId: supplier.id,
            amount: new Prisma.Decimal(amtDec.toFixed(2)),
            method,
            referenceNo: payload.referenceNo || undefined,
            notes: payload.notes || undefined,
            voucherNumber,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            createdById: session.id,
          } as any,
          include: { supplier: { select: { name: true } } },
        });

        return { supplier, payment };
      });
      return NextResponse.json({
        success: true,
        supplier: mapDbSupplier(res.supplier),
        payment: mapDbSupplierPayment(res.payment),
      });
    }

    if (action && action !== "add_supplier") {
      return NextResponse.json({ error: `Unsupported supplier action: ${action}` }, { status: 400 });
    }
    if (!payload.name && !body.name) {
      return NextResponse.json({ error: "Supplier name is required." }, { status: 400 });
    }
    const supplier = await prisma.supplier.create({
      data: {
        businessId,
        name: payload.name || body.name,
        contactPerson: payload.contactPerson || undefined,
        phone: payload.phone || "",
        city: payload.city || "Jaipur",
        gstin: payload.gstin || undefined,
        metalSupplied:
          String(payload.metalSupplied || "gold").toUpperCase() === "SILVER" ? "SILVER" : "GOLD",
      },
    });
    return NextResponse.json({ success: true, supplier: mapDbSupplier(supplier) }, { status: 201 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("SUPPLIER_NOT_FOUND")) {
      return NextResponse.json({ error: "Supplier not found for this business." }, { status: 404 });
    }
    if (msg.includes("DUPLICATE_SUBMISSION:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    return NextResponse.json(
      { error: "Failed to save supplier operation.", details: String(error) },
      { status: 500 }
    );
  }
}
