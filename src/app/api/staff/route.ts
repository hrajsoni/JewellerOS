import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbStaffMember, mapDbStaffPayment } from "@/lib/prismaMappers";
import { ensureBusinessRecord, adjustAccountBalance } from "@/lib/prismaBusinessHelper";
import { resolveRequestBusinessId, requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);

    const [staff, payments] = await Promise.all([
      prisma.staffMember.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
      prisma.staffPayment.findMany({
        where: { businessId: tenantId },
        include: { staff: { select: { name: true } } },
        orderBy: { date: "desc" },
        take: 200,
      }),
    ]);

    return NextResponse.json({
      success: true,
      staff: staff.map(mapDbStaffMember),
      payments: payments.map(mapDbStaffPayment),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch staff records.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", body);
    const businessId = session.businessId;
    if (body?.businessId && body.businessId !== businessId) {
      return NextResponse.json(
        { error: "Cross-tenant businessId mismatch is strictly forbidden." },
        { status: 403 }
      );
    }
    const { action, payload = {} } = body;

    const access = await checkFeatureAccess(businessId, "module.pos");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Staff management disabled for current plan status." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(businessId);

    if (action === "add_staff") {
      const created = await prisma.$transaction(async (tx) => {
        // Concurrency Lock: Serializes concurrent staff creation requests
        await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

        // Transactional Quota Check
        const staffQuota = await checkUsageLimit(businessId, "limit.staff_seats", 1, tx);
        if (!staffQuota.allowed) {
          throw new Error(staffQuota.reason || "Staff account limit reached for your plan tier.");
        }

        return await tx.staffMember.create({
          data: {
            businessId,
            name: payload.name,
            phone: payload.phone || "",
            role: payload.role || "Counter Salesman",
            monthlySalary: new Prisma.Decimal(payload.monthlySalary || 20000),
            advanceBalance: new Prisma.Decimal(0),
          },
        });
      });
      return NextResponse.json({ success: true, staff: mapDbStaffMember(created) }, { status: 201 });
    }

    if (action === "issue_advance") {
      if (!payload.staffId) {
        return NextResponse.json({ error: "staffId is required." }, { status: 400 });
      }
      const amount = Number(payload.amount || 0);
      const res = await prisma.$transaction(async (tx) => {
        const existingStaff = await tx.staffMember.findFirst({
          where: { id: String(payload.staffId), businessId },
        });
        if (!existingStaff) {
          throw new Error("Staff member not found.");
        }
        const staff = await tx.staffMember.update({
          where: { id: existingStaff.id },
          data: { advanceBalance: { increment: new Prisma.Decimal(amount) } },
        });
        const payment = await tx.staffPayment.create({
          data: {
            businessId,
            staffId: staff.id,
            amount: new Prisma.Decimal(amount),
            type: "advance",
            paymentMode: payload.paymentMethod || "Cash",
            notes: payload.notes || undefined,
          },
          include: { staff: { select: { name: true } } },
        });
        const acct = String(payload.paymentMethod || "Cash").toLowerCase().includes("bank")
          ? "1020"
          : String(payload.paymentMethod || "Cash").toLowerCase().includes("upi")
          ? "1030"
          : "1010";
        await adjustAccountBalance(tx, businessId, acct, -amount);
        return { staff, payment };
      });
      return NextResponse.json({
        success: true,
        staff: mapDbStaffMember(res.staff),
        payment: mapDbStaffPayment(res.payment),
      });
    }

    if (action === "pay_salary") {
      if (!payload.staffId) {
        return NextResponse.json({ error: "staffId is required." }, { status: 400 });
      }
      const netPaid = Number(payload.netPaid || 0);
      const deductAdvance = Number(payload.deductAdvance || 0);
      const res = await prisma.$transaction(async (tx) => {
        const existingStaff = await tx.staffMember.findFirst({
          where: { id: String(payload.staffId), businessId },
        });
        if (!existingStaff) {
          throw new Error("Staff member not found.");
        }
        const staff = await tx.staffMember.update({
          where: { id: existingStaff.id },
          data: { advanceBalance: { decrement: new Prisma.Decimal(deductAdvance) } },
        });
        const payment = await tx.staffPayment.create({
          data: {
            businessId,
            staffId: staff.id,
            amount: new Prisma.Decimal(netPaid),
            type: "salary",
            paymentMode: payload.paymentMethod || "Cash",
            monthYear: payload.salaryMonth || undefined,
            notes: payload.notes || undefined,
          },
          include: { staff: { select: { name: true } } },
        });
        const acct = String(payload.paymentMethod || "Cash").toLowerCase().includes("bank")
          ? "1020"
          : String(payload.paymentMethod || "Cash").toLowerCase().includes("upi")
          ? "1030"
          : "1010";
        await adjustAccountBalance(tx, businessId, acct, -netPaid);
        return { staff, payment };
      });
      return NextResponse.json({
        success: true,
        staff: mapDbStaffMember(res.staff),
        payment: mapDbStaffPayment(res.payment),
      });
    }

    return NextResponse.json({ error: "Unsupported staff action" }, { status: 400 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("limit reached") || msg.includes("allowance reached")) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    if (msg.includes("not found")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Failed to persist staff action.", details: String(error) },
      { status: 500 }
    );
  }
}
