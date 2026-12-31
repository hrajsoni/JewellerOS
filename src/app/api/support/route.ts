import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireMerchantSession, authErrorResponse } from "@/lib/authSessionHelper";

export async function GET(request: Request) {
  try {
    const session = await requireMerchantSession(request);
    const now = new Date();

    let announcements: any[] = [];
    try {
      announcements = await (prisma as any).platformAnnouncement.findMany({
        where: {
          isActive: true,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        orderBy: { startsAt: "desc" },
        take: 10,
      });
    } catch {}

    let tickets: any[] = [];
    try {
      tickets = await (prisma as any).supportTicket.findMany({
        where: { businessId: session.businessId },
        orderBy: { updatedAt: "desc" },
        take: 30,
      });
    } catch {}

    return NextResponse.json({ success: true, announcements, tickets });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json({ error: "Failed to load support center." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requireMerchantSession(request, body);
    const { subject, message, category = "GENERAL", priority = "NORMAL" } = body;

    if (!subject || !String(subject).trim() || !message || !String(message).trim()) {
      return NextResponse.json({ error: "Subject and message are required." }, { status: 400 });
    }

    const ticket = await (prisma as any).supportTicket.create({
      data: {
        businessId: session.businessId,
        createdByUserId: session.id || null,
        subject: String(subject).trim(),
        category: String(category).toUpperCase(),
        priority: String(priority).toUpperCase(),
        status: "OPEN",
        messagesJson: [
          {
            senderType: "MERCHANT",
            senderName: session.fullName || "Merchant",
            text: String(message).trim(),
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    return NextResponse.json({ success: true, ticket }, { status: 201 });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json({ error: "Failed to submit support ticket." }, { status: 500 });
  }
}
