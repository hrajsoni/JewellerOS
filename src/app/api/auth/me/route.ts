import { NextResponse } from "next/server";
import { requireUserSession } from "@/lib/authSessionHelper";
import prisma from "@/lib/prisma";

export async function GET(request: Request) {
  const auth = requireUserSession(request);
  if ("error" in auth) {
    return auth.error;
  }

  try {
    const business = await prisma.business.findUnique({
      where: { id: auth.session.businessId },
      select: { id: true, name: true },
    });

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
    });
  } catch {
    return NextResponse.json({
      authenticated: true,
      session: auth.session,
    });
  }
}
