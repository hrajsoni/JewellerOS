import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAdminSession } from "@/lib/adminAuth";

export async function GET(request: Request) {
  const auth = await requireAdminSession(request);
  if ("error" in auth) return auth.error;

  try {
    let tickets: any[] = [];
    let announcements: any[] = [];
    try {
      tickets = await (prisma as any).supportTicket.findMany({
        orderBy: { updatedAt: "desc" },
        take: 100,
        include: { business: { select: { id: true, name: true, city: true, phone: true } } },
      });
    } catch {}
    try {
      announcements = await (prisma as any).platformAnnouncement.findMany({
        orderBy: { createdAt: "desc" },
        take: 30,
      });
    } catch {}
    return NextResponse.json({ success: true, tickets, announcements });
  } catch {
    return NextResponse.json({ error: "Failed to fetch platform support center." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminSession(request, ["SUPER_ADMIN", "BILLING_OPS", "SUPPORT"]);
  if ("error" in auth) return auth.error;

  try {
    const body = await request.json();
    const { action } = body;

    if (action === "create_announcement") {
      if (!body.title || !body.message) {
        return NextResponse.json({ error: "Title and message are required." }, { status: 400 });
      }
      const ann = await (prisma as any).platformAnnouncement.create({
        data: {
          title: String(body.title).trim(),
          message: String(body.message).trim(),
          severity: String(body.severity || "INFO").toUpperCase(),
          targetPlanSlug: body.targetPlanSlug ? String(body.targetPlanSlug) : null,
          isActive: true,
          endsAt: body.endsDays ? new Date(Date.now() + Number(body.endsDays) * 86400000) : null,
          createdById: auth.session.id,
        },
      });
      await prisma.platformAuditLog.create({
        data: {
          adminId: auth.session.id,
          action: "ANNOUNCEMENT_PUBLISHED",
          targetType: "Announcement",
          targetId: ann.id,
          details: { title: ann.title, severity: ann.severity },
        },
      });
      return NextResponse.json({ success: true, announcement: ann });
    }

    if (action === "reply_ticket") {
      const { ticketId, reply, status, internalNotes } = body;
      if (!ticketId) return NextResponse.json({ error: "ticketId is required." }, { status: 400 });
      const existing = await (prisma as any).supportTicket.findUnique({ where: { id: String(ticketId) } });
      if (!existing) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });

      const prevMsgs = Array.isArray(existing.messagesJson) ? existing.messagesJson : [];
      const nextMsgs = reply
        ? [
            ...prevMsgs,
            {
              senderType: "PLATFORM_ADMIN",
              senderName: auth.session.name,
              text: String(reply).trim(),
              createdAt: new Date().toISOString(),
            },
          ]
        : prevMsgs;

      const updated = await (prisma as any).supportTicket.update({
        where: { id: existing.id },
        data: {
          status: status ? String(status).toUpperCase() : existing.status,
          assignedAdminId: auth.session.id,
          messagesJson: nextMsgs,
          ...(internalNotes !== undefined ? { internalNotes: String(internalNotes) } : {}),
          ...(status === "RESOLVED" || status === "CLOSED" ? { resolvedAt: new Date() } : {}),
        },
      });
      return NextResponse.json({ success: true, ticket: updated });
    }

    return NextResponse.json({ error: "Invalid support admin action." }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Support action failed." }, { status: 400 });
  }
}
