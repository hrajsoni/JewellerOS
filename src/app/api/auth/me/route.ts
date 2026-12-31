import { NextResponse } from "next/server";
import { requireUserSession } from "@/lib/authSessionHelper";
import { getPermissionsListForRole } from "@/modules/auth/permissions";
import type { RoleType } from "@/modules/auth/types";
import prisma from "@/lib/prisma";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const isOptionalCheck = url.searchParams.get("optional") === "1";
  const auth = requireUserSession(request);
  if ("error" in auth) {
    if (isOptionalCheck) {
      return NextResponse.json({ authenticated: false }, { status: 200 });
    }
    return auth.error;
  }

  try {
    const [business, currentUser, teamUsers] = await Promise.all([
      prisma.business.findUnique({
        where: { id: auth.session.businessId },
        select: { id: true, name: true },
      }),
      auth.session.id
        ? prisma.user.findUnique({
            where: { id: auth.session.id },
            select: {
              id: true,
              role: true,
              isActive: true,
              branchId: true,
              branch: { select: { name: true } },
            },
          })
        : Promise.resolve(null),
      prisma.user.findMany({
        where: { businessId: auth.session.businessId, isActive: true },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          businessId: true,
          branchId: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    if (!business) {
      return NextResponse.json(
        { error: "Associated showroom business no longer exists." },
        { status: 401 }
      );
    }

    if (currentUser && !currentUser.isActive) {
      return NextResponse.json(
        { error: "Security Exception: User account is deactivated." },
        { status: 403 }
      );
    }

    const effectiveRole = (currentUser?.role || auth.session.role || "SALESPERSON") as RoleType;
    const effectivePermissions = getPermissionsListForRole(effectiveRole);
    const canViewTeamRoster =
      effectivePermissions.includes("MANAGE_EMPLOYEES") ||
      effectivePermissions.includes("VIEW_OWNER_REPORTS");

    return NextResponse.json({
      authenticated: true,
      session: {
        ...auth.session,
        role: effectiveRole,
        permissions: effectivePermissions,
        branchId: currentUser?.branchId ?? auth.session.branchId ?? null,
        branchName: currentUser?.branch?.name || auth.session.branchName || "Main Showroom",
        businessName: business.name,
      },
      teamUsers: canViewTeamRoster
        ? teamUsers.map((u) => ({
            ...u,
            email: u.email || "",
            phone: u.phone || "",
            advanceBalance: 0,
            createdAt: u.createdAt.toISOString(),
          }))
        : [],
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to verify active session against database." },
      { status: 503 }
    );
  }
}
