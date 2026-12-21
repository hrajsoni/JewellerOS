import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbStaffMember, mapDbStaffPayment } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import {
  issueStaffAdvanceOrKharcha,
  processSalaryPeriodPayout,
  reverseStaffPaymentRecord,
} from "@/lib/accounting/staffPayrollService";

export async function GET(request: Request) {
  try {
    const session = await requirePermission(request, "MANAGE_EMPLOYEES");
    const tenantId = session.businessId;
    const { searchParams } = new URL(request.url);
    const limit = Math.min(200, Math.max(10, Number(searchParams.get("limit") || 100)));

    const [staff, payments, salaryPeriods] = await Promise.all([
      prisma.staffMember.findMany({ where: { businessId: tenantId }, orderBy: { name: "asc" } }),
      prisma.staffPayment.findMany({
        where: { businessId: tenantId },
        include: { staff: { select: { name: true } } },
        orderBy: { date: "desc" },
        take: limit,
      }),
      (prisma as any).staffSalaryPeriod.findMany({
        where: { businessId: tenantId },
        orderBy: { monthYear: "desc" },
        take: 100,
      }),
    ]);

    return NextResponse.json({
      success: true,
      staff: staff.map(mapDbStaffMember),
      payments: payments.map(mapDbStaffPayment),
      salaryPeriods,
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
      if (!payload.name || !String(payload.name).trim()) {
        return NextResponse.json({ error: "Staff name is required." }, { status: 400 });
      }
      const created = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

        const staffQuota = await checkUsageLimit(businessId, "limit.staff_seats", 1, tx);
        if (!staffQuota.allowed) {
          throw new Error(staffQuota.reason || "Staff account limit reached for your plan tier.");
        }

        return tx.staffMember.create({
          data: {
            businessId,
            branchId: payload.branchId || session.branchId || undefined,
            name: String(payload.name).trim().slice(0, 100),
            phone: payload.phone || "",
            role: payload.role || "Counter Salesman",
            monthlySalary: new Prisma.Decimal(payload.monthlySalary ?? 20000),
            advanceBalance: new Prisma.Decimal(0),
          } as any,
        });
      });
      return NextResponse.json({ success: true, staff: mapDbStaffMember(created) }, { status: 201 });
    }

    if (action === "issue_advance") {
      if (!payload.staffId) {
        return NextResponse.json({ error: "staffId is required." }, { status: 400 });
      }
      const category = String(payload.transactionCategory || payload.category || "ADVANCE").toUpperCase();
      const res = await prisma.$transaction((tx) =>
        issueStaffAdvanceOrKharcha(tx, businessId, {
          staffId: String(payload.staffId),
          amount: payload.amount ?? 0,
          category: category as any,
          paymentMethod: payload.paymentMethod || "Cash",
          paymentDate: payload.paymentDate || payload.date,
          notes: payload.notes,
          idempotencyKey: payload.idempotencyKey || body.idempotencyKey,
          createdById: session.id,
        })
      );
      return NextResponse.json({
        success: true,
        staff: mapDbStaffMember(res.staff),
        payment: mapDbStaffPayment(res.payment),
      });
    }

    if (
      action === "pay_salary" ||
      action === "part_salary" ||
      action === "add_incentive" ||
      action === "add_deduction" ||
      action === "resignation_settlement"
    ) {
      if (!payload.staffId) {
        return NextResponse.json({ error: "staffId is required." }, { status: 400 });
      }
      const category =
        action === "part_salary"
          ? "PART_SALARY"
          : action === "add_incentive"
          ? "INCENTIVE"
          : action === "add_deduction"
          ? "DEDUCTION"
          : action === "resignation_settlement"
          ? "RESIGNATION_SETTLEMENT"
          : String(payload.transactionCategory || "SALARY_SETTLEMENT").toUpperCase();

      const res = await prisma.$transaction((tx) =>
        processSalaryPeriodPayout(tx, businessId, {
          staffId: String(payload.staffId),
          category: category as any,
          netPaid: payload.netPaid,
          deductAdvance: payload.deductAdvance,
          amount: payload.amount,
          grossSalaryOverride: payload.grossSalaryOverride,
          salaryMonth: payload.salaryMonth || payload.monthYear,
          paymentMethod: payload.paymentMethod || "Cash",
          paymentDate: payload.paymentDate || payload.date,
          notes: payload.notes,
          idempotencyKey: payload.idempotencyKey || body.idempotencyKey,
          createdById: session.id,
        })
      );
      return NextResponse.json({
        success: true,
        staff: mapDbStaffMember(res.staff),
        payment: mapDbStaffPayment(res.payment),
        salaryPeriod: res.salaryPeriod,
      });
    }

    if (action === "reverse_payment") {
      if (!payload.paymentId) {
        return NextResponse.json({ error: "paymentId is required for reversal." }, { status: 400 });
      }
      const reversed = await prisma.$transaction((tx) =>
        reverseStaffPaymentRecord(tx, businessId, {
          paymentId: String(payload.paymentId),
          reason: payload.reason || "Supervisor staff payment reversal",
          idempotencyKey: payload.idempotencyKey || body.idempotencyKey,
          createdById: session.id,
        })
      );
      return NextResponse.json({ success: true, payment: mapDbStaffPayment(reversed) });
    }

    return NextResponse.json({ error: "Unsupported staff action" }, { status: 400 });
  } catch (error: any) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const msg = String(error?.message || error);
    if (msg.includes("limit reached") || msg.includes("allowance reached")) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    if (msg.includes("VALIDATION_ERROR:")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (
      msg.includes("DUPLICATE_SUBMISSION:") ||
      msg.includes("DUPLICATE_SETTLEMENT:") ||
      msg.includes("REVERSAL_CONFLICT:")
    ) {
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    if (msg.includes("NOT_FOUND:") || msg.includes("not found")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Failed to persist staff action.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", body);
    const businessId = session.businessId;
    const { staffId, name, phone, role, monthlySalary, status, branchId } = body;

    if (!staffId) {
      return NextResponse.json({ error: "staffId is required." }, { status: 400 });
    }

    const existing = await prisma.staffMember.findFirst({
      where: { id: String(staffId), businessId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Staff member not found." }, { status: 404 });
    }

    const updated = await prisma.staffMember.update({
      where: { id: existing.id },
      data: {
        ...(name !== undefined ? { name: String(name).trim().slice(0, 100) } : {}),
        ...(phone !== undefined ? { phone: String(phone).trim().slice(0, 20) } : {}),
        ...(role !== undefined ? { role: String(role).trim().slice(0, 50) } : {}),
        ...(monthlySalary !== undefined ? { monthlySalary: new Prisma.Decimal(monthlySalary) } : {}),
        ...(status !== undefined ? { status: String(status).trim().slice(0, 20) } : {}),
        ...(branchId !== undefined ? { branchId: branchId || null } : {}),
      } as any,
    });

    return NextResponse.json({ success: true, staff: mapDbStaffMember(updated) });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to update staff member.", details: String(error) },
      { status: 500 }
    );
  }
}
