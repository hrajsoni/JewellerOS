import { NextResponse } from "next/server";
import { z } from "zod";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";

const DemoRequestSchema = z.object({
  name: z.string().trim().min(2, "Please enter your full name.").max(100),
  shopName: z.string().trim().min(2, "Please enter your showroom or shop name.").max(120),
  city: z.string().trim().min(2, "Please enter your city.").max(80),
  whatsapp: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s\-()]/g, ""))
    .refine(
      (v) => /^(\+?91)?[6-9]\d{9}$/.test(v) || /^\+?[1-9]\d{8,14}$/.test(v),
      "Enter a valid 10-digit WhatsApp mobile number."
    ),
  shopSize: z.enum([
    "single_counter",
    "multi_counter",
    "multi_branch",
    "wholesale_karigar",
  ]),
  website: z.string().optional(), // Honeypot field
});

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_SUBMISSIONS_PER_IP = 5;
const ipSubmissionMap = new Map<string, number[]>();

function isRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const prev = (ipSubmissionMap.get(ipKey) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= MAX_SUBMISSIONS_PER_IP) {
    ipSubmissionMap.set(ipKey, prev);
    return true;
  }
  prev.push(now);
  ipSubmissionMap.set(ipKey, prev);
  if (ipSubmissionMap.size > 1000) {
    const oldestKey = ipSubmissionMap.keys().next().value;
    if (oldestKey) ipSubmissionMap.delete(oldestKey);
  }
  return false;
}

export async function POST(request: Request) {
  try {
    const raw = await request.json().catch(() => null);
    if (!raw || typeof raw !== "object") {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    // Silent honeypot sink for bots
    if (typeof (raw as any).website === "string" && (raw as any).website.trim().length > 0) {
      return NextResponse.json({ success: true, confirmationId: "JB-DEMO-OK" });
    }

    const forwarded = request.headers.get("x-forwarded-for") || "";
    const clientIp = forwarded.split(",")[0]?.trim() || "unknown";
    if (isRateLimited(clientIp)) {
      return NextResponse.json(
        { error: "Too many demo requests from this connection. Please wait a few minutes or message on WhatsApp." },
        { status: 429 }
      );
    }

    const parsed = DemoRequestSchema.safeParse(raw);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const firstError = parsed.error.issues[0]?.message || "Please check all required fields.";
      return NextResponse.json({ error: firstError, fieldErrors: flat }, { status: 400 });
    }

    const { name, shopName, city, whatsapp, shopSize } = parsed.data;
    const confirmationId = `JB-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const idempotencyKey = `demo_${confirmationId}_${Date.now()}`;
    const ipHash = crypto.createHash("sha256").update(clientIp).digest("hex").slice(0, 16);

    let dbPersisted = false;
    try {
      await prisma.platformOutboxEvent.create({
        data: {
          eventType: "DEMO_BOOKING_REQUEST",
          aggregateType: "DEMO_LEAD",
          aggregateId: confirmationId,
          idempotencyKey,
          status: "COMPLETED",
          processedAt: new Date(),
          payload: {
            confirmationId,
            name,
            shopName,
            city,
            whatsapp,
            shopSize,
            ipHash,
            submittedAt: new Date().toISOString(),
          },
        },
      });
      dbPersisted = true;
    } catch (dbErr) {
      console.warn("[demo-request] DB persistence error:", dbErr);
    }

    // Also notify founder inbox via Brevo if configured
    let emailNotified = false;
    const brevoKey = process.env.BREVO_API_KEY?.trim();
    const notifyEmail = process.env.DEMO_NOTIFY_EMAIL?.trim() || process.env.BREVO_FROM_EMAIL?.trim();
    const fromEmail = process.env.BREVO_FROM_EMAIL?.trim();
    if (brevoKey && fromEmail && notifyEmail) {
      try {
        const res = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: {
            "api-key": brevoKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sender: { name: "JewelBill Showroom Demo", email: fromEmail },
            to: [{ email: notifyEmail }],
            subject: `[Showroom Demo] ${shopName} (${city}) - ${confirmationId}`,
            htmlContent: `<div style="font-family:sans-serif;padding:20px;background:#0B0B0C;color:#F4E9D8;border:1px solid #C8A45C;border-radius:10px">
              <h2 style="color:#C8A45C;margin:0 0 12px">New 20-Minute Showroom Demo Request</h2>
              <p><strong>Reference:</strong> ${confirmationId}</p>
              <p><strong>Owner / Contact:</strong> ${name}</p>
              <p><strong>Shop Name:</strong> ${shopName}</p>
              <p><strong>City:</strong> ${city}</p>
              <p><strong>WhatsApp:</strong> ${whatsapp}</p>
              <p><strong>Shop Size:</strong> ${shopSize}</p>
            </div>`,
          }),
        });
        emailNotified = res.ok;
      } catch (mailErr) {
        console.warn("[demo-request] Brevo notification skipped/failed:", mailErr);
      }
    }

    if (!dbPersisted && !emailNotified) {
      return NextResponse.json(
        {
          error:
            "Unable to save demo booking right now. Please tap WhatsApp below so our team can schedule immediately.",
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      confirmationId,
      dbPersisted,
      emailNotified,
    });
  } catch (err) {
    console.error("[demo-request] Unexpected failure:", err);
    return NextResponse.json(
      { error: "Unable to process request right now." },
      { status: 500 }
    );
  }
}
