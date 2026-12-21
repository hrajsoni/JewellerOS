import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { mapDbRepair, mapDbBooking } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  requirePermission,
  requireAnyPermission,
  authErrorResponse,
} from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  postBalancedJournalEntry,
  resolveCashBankAccountCode,
  type JournalLineInput,
} from "@/lib/accounting/journalService";
import { allocateFySequenceNumber } from "@/lib/accounting/sequenceService";

export async function GET(request: Request) {
  try {
    const session = await requireAnyPermission(request, [
      "MANAGE_REPAIRS",
      "FINALIZE_RETAIL_BILL",
      "MANAGE_INVENTORY",
    ]);
    const tenantId = session.businessId;

    const [repairs, bookings] = await Promise.all([
      prisma.repairJob.findMany({ where: { businessId: tenantId }, orderBy: { intakeDate: "desc" } }),
      prisma.customBookingOrder.findMany({
        where: { businessId: tenantId },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return NextResponse.json({
      success: true,
      repairs: repairs.map(mapDbRepair),
      bookings: bookings.map(mapDbBooking),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch repairs & bookings.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requireAnyPermission(
      request,
      ["MANAGE_REPAIRS", "FINALIZE_RETAIL_BILL"],
      body
    );
    const resolvedBusinessId = session.businessId;
    if (body?.businessId && body.businessId !== resolvedBusinessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }
    const businessId = resolvedBusinessId;
    const { action, payload = {} } = body;

    const access = await checkFeatureAccess(businessId, "module.pos");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Repairs & custom orders disabled for your current plan." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);
    const idemKey = payload.idempotencyKey || body.idempotencyKey;

    if (action === "create_booking") {
      const advDec = new Decimal(String(payload.advanceReceivedAmount ?? 0)).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
      );
      if (!advDec.isFinite() || advDec.isNegative()) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR: Advance received cannot be negative." },
          { status: 400 }
        );
      }
      const payMode = payload.advancePaymentMode || payload.paymentMode || "UPI";

      const created = await prisma.$transaction(async (tx) => {
        const anyTx = tx as any;
        if (idemKey && advDec.gt(0)) {
          const dup = await anyTx.servicePayment.findFirst({
            where: { businessId, idempotencyKey: String(idemKey) },
          });
          if (dup) {
            throw new Error("DUPLICATE_SUBMISSION: This booking advance key was already processed.");
          }
        }

        const orderNum =
          payload.bookingNumber || (await allocateFySequenceNumber(tx, businessId, "ORD"));

        const booking = await tx.customBookingOrder.create({
          data: {
            businessId,
            orderNumber: orderNum,
            customerName: payload.customerName,
            customerPhone: payload.customerPhone || "",
            ornamentType: payload.title || payload.category || "Custom Ornament",
            targetGrossWeight: new Prisma.Decimal(payload.targetWeightGrams || 0),
            purity: payload.purity || "22K (916)",
            lockedGoldRatePer10g: payload.fixedGoldRate
              ? new Prisma.Decimal(payload.fixedGoldRate)
              : null,
            advanceAmountPaid: new Prisma.Decimal(advDec.toFixed(2)),
            estimatedTotalAmount: new Prisma.Decimal(payload.estimatedTotal || 0),
            deliveryPromiseDate: new Date(payload.dueDate || Date.now() + 14 * 86400000),
            status: "booked",
          },
        });

        if (advDec.gt(0)) {
          const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
          const cashAcct = resolveCashBankAccountCode(payMode);
          await postBalancedJournalEntry(tx, businessId, {
            voucherNumber,
            description: `Custom Booking Advance (${orderNum}) from ${payload.customerName}`,
            date: new Date(),
            idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
            createdById: session.id,
            lines: [
              { accountCode: cashAcct, debit: advDec, credit: 0 },
              { accountCode: "2030", debit: 0, credit: advDec },
            ],
          });

          await anyTx.servicePayment.create({
            data: {
              businessId,
              entityType: "BOOKING",
              bookingOrderId: booking.id,
              amount: new Prisma.Decimal(advDec.toFixed(2)),
              paymentMode: payMode,
              paymentType: "ADVANCE",
              voucherNumber,
              idempotencyKey: idemKey ? String(idemKey) : undefined,
              createdById: session.id,
            },
          });
        }

        return booking;
      });

      return NextResponse.json({ success: true, booking: mapDbBooking(created) }, { status: 201 });
    }

    const repAdvDec = new Decimal(String(payload.advancePaid ?? 0)).toDecimalPlaces(
      2,
      Decimal.ROUND_HALF_UP
    );
    if (!repAdvDec.isFinite() || repAdvDec.isNegative()) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR: Repair advance paid cannot be negative." },
        { status: 400 }
      );
    }
    const payMode = payload.paymentMode || "Cash";

    const created = await prisma.$transaction(async (tx) => {
      const anyTx = tx as any;
      if (idemKey && repAdvDec.gt(0)) {
        const dup = await anyTx.servicePayment.findFirst({
          where: { businessId, idempotencyKey: String(idemKey) },
        });
        if (dup) {
          throw new Error("DUPLICATE_SUBMISSION: This repair advance key was already processed.");
        }
      }

      const repairNumber =
        payload.repairNumber || (await allocateFySequenceNumber(tx, businessId, "REP"));

      const repair = await tx.repairJob.create({
        data: {
          businessId,
          repairNumber,
          customerName: payload.customerName,
          customerPhone: payload.customerPhone || "",
          ornamentName: payload.ornamentDescription || "Jewellery Repair",
          intakeGrossWeight: new Prisma.Decimal(payload.intakeGrossWeight || 0),
          problemDescription: payload.conditionNotes || "",
          estimatedCost: new Prisma.Decimal(payload.estimatedCharges || 0),
          advancePaid: new Prisma.Decimal(repAdvDec.toFixed(2)),
          deliveryPromiseDate: new Date(payload.expectedDeliveryDate || Date.now() + 3 * 86400000),
          status: "received",
        },
      });

      if (repAdvDec.gt(0)) {
        const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
        const cashAcct = resolveCashBankAccountCode(payMode);
        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Repair Job Advance (${repairNumber}) from ${payload.customerName}`,
          date: new Date(),
          idempotencyKey: idemKey ? `svc-jv:${idemKey}` : undefined,
          createdById: session.id,
          lines: [
            { accountCode: cashAcct, debit: repAdvDec, credit: 0 },
            { accountCode: "2030", debit: 0, credit: repAdvDec },
          ],
        });

        await anyTx.servicePayment.create({
          data: {
            businessId,
            entityType: "REPAIR",
            repairJobId: repair.id,
            amount: new Prisma.Decimal(repAdvDec.toFixed(2)),
            paymentMode: payMode,
            paymentType: "ADVANCE",
            voucherNumber,
            idempotencyKey: idemKey ? String(idemKey) : undefined,
            createdById: session.id,
          },
        });
      }

      return repair;
    });

    return NextResponse.json({ success: true, repair: mapDbRepair(created) }, { status: 201 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("DUPLICATE_SUBMISSION:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    return NextResponse.json(
      { error: "Failed to save repair/booking record.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_REPAIRS", body);
    const businessId = session.businessId;
    const access = await checkFeatureAccess(businessId, "module.pos");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Repairs & custom orders disabled for your current plan." },
        { status: 403 }
      );
    }

    const {
      action,
      id,
      status,
      finalCharges,
      paymentAmount = 0,
      paymentMode = "Cash",
      idempotencyKey,
    } = body;

    if (!id) {
      return NextResponse.json({ error: "Record id is required." }, { status: 400 });
    }

    const paidDec = new Decimal(String(paymentAmount ?? 0)).toDecimalPlaces(
      2,
      Decimal.ROUND_HALF_UP
    );
    if (!paidDec.isFinite() || paidDec.isNegative()) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR: paymentAmount cannot be negative." },
        { status: 400 }
      );
    }

    if (action === "update_booking") {
      const updated = await prisma.$transaction(async (tx) => {
        const anyTx = tx as any;
        if (idempotencyKey && paidDec.gt(0)) {
          const dup = await anyTx.servicePayment.findFirst({
            where: { businessId, idempotencyKey: String(idempotencyKey) },
          });
          if (dup) {
            throw new Error("DUPLICATE_SUBMISSION: This booking payment key was already processed.");
          }
        }

        const existing = await tx.customBookingOrder.findFirst({
          where: { id, businessId },
        });
        if (!existing) {
          throw new Error("NOT_FOUND: Booking order not found.");
        }

        if (paidDec.gt(0)) {
          const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
          const cashAcct = resolveCashBankAccountCode(paymentMode);
          await postBalancedJournalEntry(tx, businessId, {
            voucherNumber,
            description: `Custom Booking Final Receipt (${existing.orderNumber})`,
            date: new Date(),
            idempotencyKey: idempotencyKey ? `svc-jv:${idempotencyKey}` : undefined,
            createdById: session.id,
            lines: [
              { accountCode: cashAcct, debit: paidDec, credit: 0 },
              { accountCode: "3020", debit: 0, credit: paidDec },
            ],
          });

          await anyTx.servicePayment.create({
            data: {
              businessId,
              entityType: "BOOKING",
              bookingOrderId: existing.id,
              amount: new Prisma.Decimal(paidDec.toFixed(2)),
              paymentMode,
              paymentType: "FINAL",
              voucherNumber,
              idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
              createdById: session.id,
            },
          });
        }

        return tx.customBookingOrder.update({
          where: { id: existing.id },
          data: {
            ...(status ? { status } : {}),
            ...(paidDec.gt(0)
              ? { advanceAmountPaid: { increment: new Prisma.Decimal(paidDec.toFixed(2)) } }
              : {}),
          },
        });
      });

      return NextResponse.json({ success: true, booking: mapDbBooking(updated) });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const anyTx = tx as any;
      if (idempotencyKey && paidDec.gt(0)) {
        const dup = await anyTx.servicePayment.findFirst({
          where: { businessId, idempotencyKey: String(idempotencyKey) },
        });
        if (dup) {
          throw new Error("DUPLICATE_SUBMISSION: This repair settlement key was already processed.");
        }
      }

      const existing = await tx.repairJob.findFirst({
        where: { id, businessId },
      });
      if (!existing) {
        throw new Error("NOT_FOUND: Repair record not found.");
      }

      if (paidDec.gt(0)) {
        const voucherNumber = await allocateFySequenceNumber(tx, businessId, "SVC");
        const cashAcct = resolveCashBankAccountCode(paymentMode);
        const advToSettle =
          status === "delivered" ? new Decimal(existing.advancePaid.toString()).toDecimalPlaces(2) : new Decimal(0);
        const totalRevenue = paidDec.plus(advToSettle).toDecimalPlaces(2);

        const lines: JournalLineInput[] = [{ accountCode: cashAcct, debit: paidDec, credit: 0 }];
        if (advToSettle.gt(0)) {
          lines.push({ accountCode: "2030", debit: advToSettle, credit: 0 });
        }
        lines.push({ accountCode: "3020", debit: 0, credit: totalRevenue });

        await postBalancedJournalEntry(tx, businessId, {
          voucherNumber,
          description: `Repair Settlement (${existing.repairNumber}) for ${existing.customerName}`,
          date: new Date(),
          idempotencyKey: idempotencyKey ? `svc-jv:${idempotencyKey}` : undefined,
          createdById: session.id,
          lines,
        });

        await anyTx.servicePayment.create({
          data: {
            businessId,
            entityType: "REPAIR",
            repairJobId: existing.id,
            amount: new Prisma.Decimal(paidDec.toFixed(2)),
            paymentMode,
            paymentType: "FINAL",
            voucherNumber,
            idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
            createdById: session.id,
          },
        });
      }

      // Preserve historical estimatedCost; store final billed cost in RepairJob.finalCost.
      return tx.repairJob.update({
        where: { id: existing.id },
        data: {
          ...(status ? { status } : {}),
          ...(finalCharges !== undefined
            ? { finalCost: new Prisma.Decimal(finalCharges) }
            : {}),
          ...(status === "delivered" ? { deliveredAt: new Date() } : {}),
        } as any,
      });
    });

    return NextResponse.json({ success: true, repair: mapDbRepair(updated) });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("DUPLICATE_SUBMISSION:")) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.includes("NOT_FOUND:")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Failed to update repair/booking status.", details: String(error) },
      { status: 500 }
    );
  }
}
