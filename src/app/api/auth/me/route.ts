import { NextResponse } from "next/server";
import { requireUserSession } from "@/lib/authSessionHelper";
import prisma from "@/lib/prisma";

export async function GET(request: Request) {
  const auth = requireUserSession(request);
  if ("error" in auth) {
    return auth.error;
  }

  try {
    const [business, teamUsers] = await Promise.all([
      prisma.business.findUnique({
        where: { id: auth.session.businessId },
        select: { id: true, name: true },
      }),
      prisma.user.findMany({
        where: { businessId: auth.session.businessId, isActive: true },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          businessId: true,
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

    return NextResponse.json({
      authenticated: true,
      session: {
        ...auth.session,
        businessName: business.name,
      },
      teamUsers: teamUsers.map((u) => ({
        ...u,
        email: u.email || "",
        phone: u.phone || "",
        advanceBalance: 0,
        createdAt: u.createdAt.toISOString(),
      })),
    });
  } catch {
    return NextResponse.json({
      authenticated: true,
      session: auth.session,
    });
  }
}
