import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { mapDbStaffMember, mapDbStaffPayment } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { requirePermission } from "@/lib/authSessionHelper";
import { checkFeatureAccess, checkUsageLimit } from "@/lib/entitlements/service";
import { assertLaunchModuleEnabled } from "@/lib/featureFlags";
import {
  issueStaffAdvanceOrKharcha,
  processSalaryPeriodPayout,
  reverseStaffPaymentRecord,
} from "@/lib/accounting/staffPayrollService";
import {
  ApiContractError,
  StaffMutationSchema,
  StaffPatchSchema,
  StaffQuerySchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  parseQueryParams,
  validateWithSchema,
} from "@/lib/api/contracts";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const query = parseQueryParams(request, StaffQuerySchema);
    const session = await requirePermission(request, "MANAGE_EMPLOYEES");
    const tenantId = session.businessId;
    const limit = query.limit ?? 100;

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

    return apiSuccessResponse(
      {
        staff: staff.map(mapDbStaffMember),
        payments: payments.map(mapDbStaffPayment),
        salaryPeriods,
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/staff",
      fallbackMessage: "Failed to fetch staff records.",
    });
  }
}

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    const businessId = session.businessId;
    if (rawBody?.businessId && rawBody.businessId !== businessId) {
      throw new ApiContractError(
        "FORBIDDEN",
        "Cross-tenant businessId mismatch is strictly forbidden."
      );
    }

    const access = await checkFeatureAccess(businessId, "module.pos");
    if (!access.allowed) {
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Staff management disabled for current plan status."
      );
    }

    const body = validateWithSchema(StaffMutationSchema, rawBody);
    const { action } = body;
    const payload = (body.payload || {}) as Record<string, any>;

    if (action !== "add_staff") {
      const payrollGate = assertLaunchModuleEnabled("payroll");
      if (!payrollGate.allowed) {
        throw new ApiContractError("FORBIDDEN", payrollGate.reason || "Payroll module disabled.");
      }
    }

    await ensureBusinessRecord(businessId);

    if (action === "add_staff") {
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
      return apiSuccessResponse(
        { staff: mapDbStaffMember(created) },
        { status: 201, requestId }
      );
    }

    if (action === "issue_advance") {
      const category = String(payload.transactionCategory || payload.category || "ADVANCE").toUpperCase();
      const res = await prisma.$transaction((tx) =>
        issueStaffAdvanceOrKharcha(tx, businessId, {
          staffId: String(payload.staffId),
          amount: payload.amount ?? 0,
          category: category as any,
          paymentMethod: payload.paymentMethod || "Cash",
          paymentDate: payload.paymentDate || payload.date,
          notes: payload.notes,
          idempotencyKey: payload.idempotencyKey || body.idempotencyKey || undefined,
          branchId: session.branchId ?? null,
          createdById: session.id,
        })
      );
      return apiSuccessResponse(
        {
          staff: mapDbStaffMember(res.staff),
          payment: mapDbStaffPayment(res.payment),
        },
        { requestId }
      );
    }

    if (
      action === "pay_salary" ||
      action === "part_salary" ||
      action === "add_incentive" ||
      action === "add_deduction" ||
      action === "resignation_settlement"
    ) {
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
          idempotencyKey: payload.idempotencyKey || body.idempotencyKey || undefined,
          branchId: session.branchId ?? null,
          createdById: session.id,
        })
      );
      return apiSuccessResponse(
        {
          staff: mapDbStaffMember(res.staff),
          payment: mapDbStaffPayment(res.payment),
          salaryPeriod: res.salaryPeriod,
        },
        { requestId }
      );
    }

    if (action === "reverse_payment") {
      const reversed = await prisma.$transaction((tx) =>
        reverseStaffPaymentRecord(tx, businessId, {
          paymentId: String(payload.paymentId),
          reason: payload.reason || "Supervisor staff payment reversal",
          idempotencyKey: payload.idempotencyKey || body.idempotencyKey || undefined,
          createdById: session.id,
        })
      );
      return apiSuccessResponse(
        { payment: mapDbStaffPayment(reversed) },
        { requestId }
      );
    }

    throw new ApiContractError("VALIDATION_ERROR", "Unsupported staff action");
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "POST /api/staff",
      fallbackMessage: "Failed to persist staff action.",
    });
  }
}

export async function PATCH(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    const businessId = session.businessId;
    const body = validateWithSchema(StaffPatchSchema, rawBody);
    const { staffId, name, phone, role, monthlySalary, status, branchId } = body;

    const existing = await prisma.staffMember.findFirst({
      where: { id: staffId, businessId },
    });
    if (!existing) {
      throw new ApiContractError("NOT_FOUND", "Staff member not found.");
    }

    const updated = await prisma.staffMember.update({
      where: { id: existing.id },
      data: {
        ...(name !== undefined && name !== null ? { name: name.trim().slice(0, 100) } : {}),
        ...(phone !== undefined && phone !== null ? { phone: phone.trim().slice(0, 20) } : {}),
        ...(role !== undefined && role !== null ? { role: role.trim().slice(0, 50) } : {}),
        ...(monthlySalary !== undefined ? { monthlySalary: new Prisma.Decimal(monthlySalary) } : {}),
        ...(status !== undefined && status !== null ? { status: status.trim().slice(0, 20) } : {}),
        ...(branchId !== undefined ? { branchId: branchId || null } : {}),
      } as any,
    });

    return apiSuccessResponse({ staff: mapDbStaffMember(updated) }, { requestId });
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "PATCH /api/staff",
      fallbackMessage: "Failed to update staff member.",
    });
  }
}
