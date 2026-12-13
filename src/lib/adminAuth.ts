import crypto from "node:crypto";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export interface PlatformAdminSession {
  id: string;
  email: string;
  name: string;
  role: string;
  iat: number;
  exp: number;
}

function getAdminSecret(): string {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.trim().length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL SECURITY CONFIGURATION: ADMIN_SESSION_SECRET is missing or under 32 characters in production. Refusing to run in insecure state."
      );
    }
    return "dev_local_admin_session_secret_at_least_32_characters_for_hmac_safety";
  }
  return secret.trim();
}

/**
 * Cryptographically signs a platform admin session using HMAC SHA-256.
 */
export function signAdminToken(payload: Omit<PlatformAdminSession, "iat" | "exp">): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + 60 * 60 * 24; // 24 hours
  const fullPayload: PlatformAdminSession = { ...payload, iat, exp };

  const encodedData = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getAdminSecret())
    .update(encodedData)
    .digest("base64url");

  return `${encodedData}.${signature}`;
}

/**
 * Verifies the cryptographic signature and expiration of an admin token using constant-time comparison.
 */
export function verifyAdminToken(token: string): PlatformAdminSession | null {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return null;
  }

  const [encodedData, signature] = token.split(".");
  if (!encodedData || !signature) return null;

  try {
    const expectedSignature = crypto
      .createHmac("sha256", getAdminSecret())
      .update(encodedData)
      .digest("base64url");

    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSignature);

    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const payload: PlatformAdminSession = JSON.parse(
      Buffer.from(encodedData, "base64url").toString("utf8")
    );

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function extractAdminSession(request: Request): PlatformAdminSession | null {
  // 1. From cookie jewelbill_admin_session
  const cookieHeader = request.headers.get("cookie");
  if (cookieHeader) {
    const match = cookieHeader.match(/jewelbill_admin_session=([^;]+)/);
    if (match) {
      const token = decodeURIComponent(match[1]);
      const session = verifyAdminToken(token);
      if (session) return session;
    }
  }

  // 2. From Authorization header
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const session = verifyAdminToken(token);
    if (session) return session;
  }

  return null;
}

export async function requireAdminSession(
  request: Request,
  allowedRoles?: string[]
): Promise<{ session: PlatformAdminSession } | { error: NextResponse }> {
  const session = extractAdminSession(request);

  if (!session) {
    return {
      error: NextResponse.json(
        { error: "Unauthorized. Super Admin authentication required." },
        { status: 401 }
      ),
    };
  }

  // Validate admin is still active in database and sync authoritative role
  const admin = await prisma.platformAdmin.findUnique({
    where: { id: session.id },
    select: { id: true, isActive: true, role: true },
  });

  if (!admin || !admin.isActive) {
    return {
      error: NextResponse.json(
        { error: "Super Admin account is deactivated or deleted." },
        { status: 403 }
      ),
    };
  }

  session.role = admin.role;

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(admin.role)) {
    return {
      error: NextResponse.json(
        { error: `Insufficient platform admin role permissions (${admin.role}).` },
        { status: 403 }
      ),
    };
  }

  return { session };
}
