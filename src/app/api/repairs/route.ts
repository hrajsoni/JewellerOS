import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbRepair, mapDbBooking } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { resolveRequestBusinessId, requireMerchantBusinessId, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);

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
    const resolvedBusinessId = await resolveRequestBusinessId(request, body);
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

    if (action === "create_booking") {
      const orderNum =
        payload.bookingNumber || `ORD-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const created = await prisma.customBookingOrder.create({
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
          advanceAmountPaid: new Prisma.Decimal(payload.advanceReceivedAmount || 0),
          estimatedTotalAmount: new Prisma.Decimal(payload.estimatedTotal || 0),
          deliveryPromiseDate: new Date(payload.dueDate || Date.now() + 14 * 86400000),
          status: "booked",
        },
      });
      return NextResponse.json({ success: true, booking: mapDbBooking(created) }, { status: 201 });
    }

    const repairNumber =
      payload.repairNumber || `REP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const created = await prisma.repairJob.create({
      data: {
        businessId,
        repairNumber,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone || "",
        ornamentName: payload.ornamentDescription || "Jewellery Repair",
        intakeGrossWeight: new Prisma.Decimal(payload.intakeGrossWeight || 0),
        problemDescription: payload.conditionNotes || "",
        estimatedCost: new Prisma.Decimal(payload.estimatedCharges || 0),
        deliveryPromiseDate: new Date(payload.expectedDeliveryDate || Date.now() + 3 * 86400000),
        status: "received",
      },
    });
    return NextResponse.json({ success: true, repair: mapDbRepair(created) }, { status: 201 });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to save repair/booking record.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const businessId = await requireMerchantBusinessId(request, body);
    const access = await checkFeatureAccess(businessId, "module.pos");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Repairs & custom orders disabled for your current plan." },
        { status: 403 }
      );
    }
    const { action, id, status, finalCharges } = body;

    if (!id) {
      return NextResponse.json({ error: "Record id is required." }, { status: 400 });
    }

    if (action === "update_booking") {
      const existing = await prisma.customBookingOrder.findFirst({
        where: { id, businessId },
      });
      if (!existing) {
        return NextResponse.json({ error: "Booking order not found." }, { status: 404 });
      }
      const updated = await prisma.customBookingOrder.update({
        where: { id: existing.id },
        data: { status },
      });
      return NextResponse.json({ success: true, booking: mapDbBooking(updated) });
    }

    const existing = await prisma.repairJob.findFirst({
      where: { id, businessId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Repair record not found." }, { status: 404 });
    }

    const updated = await prisma.repairJob.update({
      where: { id: existing.id },
      data: {
        status,
        ...(finalCharges !== undefined ? { estimatedCost: new Prisma.Decimal(finalCharges) } : {}),
        ...(status === "delivered" ? { deliveredAt: new Date() } : {}),
      },
    });
    return NextResponse.json({ success: true, repair: mapDbRepair(updated) });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to update repair/booking status.", details: String(error) },
      { status: 500 }
    );
  }
}
