import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import {
  resolveOtpDestination,
  generateSixDigitOtp,
  deliverOtp,
  normalizePhoneDigits,
  getPhoneSearchVariations,
  OtpPurposeType,
} from "@/lib/otpService";
import {
  checkAuthAttemptRateLimit,
  extractClientIp,
  recordAuthAttemptFailure,
} from "@/lib/security/hardening";

export async function POST(request: Request) {
  try {
    const ip = extractClientIp(request);
    const burstCheck = checkAuthAttemptRateLimit(`otp-send:${ip}`, {
      maxFailures: 20,
      windowMs: 15 * 60 * 1000,
      lockoutMs: 15 * 60 * 1000,
    });
    if (!burstCheck.allowed) {
      return NextResponse.json(
        { error: `Too many OTP requests. Please retry after ${burstCheck.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(burstCheck.retryAfterSeconds) } }
      );
    }
    recordAuthAttemptFailure(`otp-send:${ip}`, {
      maxFailures: 20,
      windowMs: 15 * 60 * 1000,
      lockoutMs: 15 * 60 * 1000,
    });

    const body = await request.json();
    const {
      email,
      phone,
      purpose = "SIGNUP",
      tenantId,
    }: {
      email?: string;
      phone?: string;
      purpose?: OtpPurposeType;
      tenantId?: string;
    } = body;

    if (!["SIGNUP", "LOGIN", "RESET_PIN"].includes(purpose)) {
      return NextResponse.json(
        { error: "Invalid OTP purpose. Must be SIGNUP, LOGIN, or RESET_PIN." },
        { status: 400 }
      );
    }

    const resolved = resolveOtpDestination({ email, phone });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }

    const phoneDigits = resolved.cleanPhone ? normalizePhoneDigits(resolved.cleanPhone) : "";
    const phoneVars = getPhoneSearchVariations(resolved.cleanPhone || phone);

    // Enforce account existence check for SIGNUP vs LOGIN
    const orClauses: any[] = [];
    if (resolved.cleanEmail) {
      orClauses.push({ email: resolved.cleanEmail });
    }
    for (const v of phoneVars) {
      orClauses.push({ phone: { contains: v } });
    }

    const existingUser = orClauses.length
      ? await prisma.user.findFirst({
          where: {
            ...(tenantId && purpose === "LOGIN" ? { businessId: tenantId } : {}),
            OR: orClauses,
          },
        })
      : null;

    if (purpose === "SIGNUP" && existingUser) {
      return NextResponse.json(
        { error: "An account already exists with this email or mobile number. Please sign in instead." },
        { status: 409 }
      );
    }

    if ((purpose === "LOGIN" || purpose === "RESET_PIN") && !existingUser) {
      return NextResponse.json(
        { error: "No account found matching these details. Create a new account first." },
        { status: 404 }
      );
    }

    // Enforce 45-second resend cooldown per (target, purpose) to prevent OTP flooding
    const recentChallenge = await prisma.otpChallenge.findFirst({
      where: {
        target: resolved.target,
        purpose,
        verifiedAt: null,
        createdAt: { gt: new Date(Date.now() - 45 * 1000) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (recentChallenge) {
      const waitSeconds = Math.max(1, Math.ceil((recentChallenge.createdAt.getTime() + 45000 - Date.now()) / 1000));
      return NextResponse.json(
        { error: `Please wait ${waitSeconds}s before requesting a new OTP.`, retryAfterSeconds: waitSeconds },
        { status: 429 }
      );
    }

    const code = generateSixDigitOtp();
    const codeHash = await bcrypt.hash(code, 8);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 min expiry

    const challenge = await prisma.otpChallenge.create({
      data: {
        channel: resolved.channel,
        target: resolved.target,
        purpose,
        codeHash,
        expiresAt,
      },
    });

    const delivery = await deliverOtp({
      channel: resolved.channel,
      target: resolved.target,
      code,
      purpose,
    });

    return NextResponse.json({
      success: true,
      challengeId: challenge.id,
      channel: resolved.channel,
      maskedTarget: resolved.maskedTarget,
      deliveredVia: delivery.deliveredVia,
      ...(delivery.deliveryError ? { deliveryError: delivery.deliveryError } : {}),
      ...(process.env.NODE_ENV !== "production" && delivery.devOtpPreview
        ? { devOtpPreview: delivery.devOtpPreview }
        : {}),
      expiresInSeconds: 600,
    });
  } catch (error: any) {
    const msg = error?.message || String(error);
    const isDbError =
      msg.includes("Prisma") ||
      msg.includes("database") ||
      msg.includes("Can't reach") ||
      msg.includes("Environment variable not found: DATABASE_URL");
    return NextResponse.json(
      {
        error: isDbError
          ? "Database connection failed. Check DATABASE_URL in your environment variables."
          : `Failed to generate and send OTP: ${msg.slice(0, 140)}`,
        details: msg,
      },
      { status: 500 }
    );
  }
}
