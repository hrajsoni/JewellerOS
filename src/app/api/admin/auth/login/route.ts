import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import { signAdminToken } from "@/lib/adminAuth";
import {
  checkAuthAttemptRateLimit,
  clearAuthAttemptFailures,
  extractClientIp,
  recordAuthAttemptFailure,
  verifyTotpCode,
} from "@/lib/security/hardening";
import { logStructuredEvent } from "@/lib/observability/logger";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password, mfaCode } = body;

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    const rateKey = `admin:${extractClientIp(request)}:${String(email).trim().toLowerCase()}`;
    const rl = checkAuthAttemptRateLimit(rateKey, { maxFailures: 6 });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Admin login temporarily locked. Retry in ${rl.retryAfterSeconds}s.`,
          retryAfterSeconds: rl.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const admin = await prisma.platformAdmin.findUnique({
      where: { email: String(email).trim().toLowerCase() },
    });

    if (!admin) {
      recordAuthAttemptFailure(rateKey, { maxFailures: 6 });
      return NextResponse.json(
        { error: "Invalid admin credentials." },
        { status: 401 }
      );
    }

    if (!admin.isActive) {
      recordAuthAttemptFailure(rateKey, { maxFailures: 6 });
      return NextResponse.json(
        { error: "This admin account has been deactivated." },
        { status: 403 }
      );
    }

    const passwordMatch = await bcrypt.compare(String(password), admin.passwordHash);
    if (!passwordMatch) {
      recordAuthAttemptFailure(rateKey, { maxFailures: 6 });
      return NextResponse.json(
        { error: "Invalid admin credentials." },
        { status: 401 }
      );
    }

    const mfaSecret = process.env.ADMIN_MFA_TOTP_SECRET?.trim();
    if (mfaSecret && !verifyTotpCode(mfaSecret, String(mfaCode || ""))) {
      recordAuthAttemptFailure(rateKey, { maxFailures: 6 });
      return NextResponse.json(
        { error: "Valid 6-digit MFA code required.", requiresMfa: true },
        { status: 401 }
      );
    }

    clearAuthAttemptFailures(rateKey);
    logStructuredEvent({
      level: "INFO",
      event: "PLATFORM_ADMIN_LOGIN",
      route: "POST /api/admin/auth/login",
      userId: admin.id,
    });

    // Update last login
    await prisma.platformAdmin.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });

    const token = signAdminToken({
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
    });

    const response = NextResponse.json({
      success: true,
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
      },
    });

    response.cookies.set("jewelbill_admin_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24, // 24 hours
    });

    return response;
  } catch (error) {
    return NextResponse.json(
      { error: "Admin login failed.", details: String(error) },
      { status: 500 }
    );
  }
}
