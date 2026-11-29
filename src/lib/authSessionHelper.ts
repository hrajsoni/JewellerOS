import crypto from "node:crypto";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";

export interface ResolvedUserSession {
  id?: string;
  businessId: string;
  role?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  branchName?: string;
  iat?: number;
  exp?: number;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.trim().length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL SECURITY CONFIGURATION: SESSION_SECRET is missing or under 32 characters in production. Refusing to run in insecure state."
      );
    }
    return "dev_local_merchant_session_secret_at_least_32_characters_for_hmac_safety";
  }
  return secret.trim();
}

/**
 * Cryptographically signs a merchant session token using HMAC SHA-256.
 */
export function signUserSession(session: Omit<ResolvedUserSession, "iat" | "exp">): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + 60 * 60 * 24 * 7; // 7 days session
  const fullPayload: ResolvedUserSession = { ...session, iat, exp };

  const encodedData = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encodedData)
    .digest("base64url");

  return `${encodedData}.${signature}`;
}

/**
 * Verifies a signed merchant session token using constant-time comparison.
 */
export function verifyUserSession(token: string): ResolvedUserSession | null {
  if (!token || typeof token !== "string") return null;

  // Signed token format: payload.signature
  if (token.includes(".")) {
    const [encodedData, signature] = token.split(".");
    if (!encodedData || !signature) return null;

    try {
      const expectedSignature = crypto
        .createHmac("sha256", getSessionSecret())
        .update(encodedData)
        .digest("base64url");

      const sigBuf = Buffer.from(signature);
      const expectedBuf = Buffer.from(expectedSignature);

      if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return null;
      }

      const payload: ResolvedUserSession = JSON.parse(
        Buffer.from(encodedData, "base64url").toString("utf8")
      );

      const now = Math.floor(Date.now() / 1000);
      if (payload.exp && payload.exp < now) {
        return null; // Expired session
      }

      return payload;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Extracts session object exclusively from authenticated cookies or signed Bearer token.
 * All header spoofing and raw JSON injection are strictly rejected.
 */
export function extractSessionFromRequest(request: Request, body?: any): ResolvedUserSession | null {
  // 1. Check cookies for jewellery_os_session
  const cookieHeader = request.headers.get("cookie");
  if (cookieHeader) {
    const match = cookieHeader.match(/jewellery_os_session=([^;]+)/);
    if (match) {
      const rawCookie = decodeURIComponent(match[1]);
      const session = verifyUserSession(rawCookie);
      if (session) return session;
    }
  }

  // 2. Check Authorization header (Bearer token)
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const session = verifyUserSession(token);
    if (session) return session;
  }

  return null;
}

/**
 * Strict helper to ensure the user has a valid authenticated session.
 */
export function requireUserSession(
  request: Request,
  body?: any
): { session: ResolvedUserSession } | { error: NextResponse } {
  const session = extractSessionFromRequest(request, body);
  if (!session || !session.businessId) {
    return {
      error: NextResponse.json(
        { error: "Authentication required. Please sign in to access your showroom." },
        { status: 401 }
      ),
    };
  }
  return { session };
}

/**
 * Authoritative resolver for authenticated merchant endpoints.
 * Strictly requires a cryptographically verified merchant session.
 * Rejects cross-tenant query or body spoofing with 403.
 * Fails closed with an error if unauthenticated (NEVER falls back to arbitrary tenants).
 */
export async function requireMerchantBusinessId(
  request: Request,
  body?: any
): Promise<string> {
  const session = extractSessionFromRequest(request, body);

  if (!session?.businessId || !session.businessId.trim()) {
    throw new Error("Authentication Required: Valid cryptographically signed merchant session is required.");
  }

  const authTenant = session.businessId.trim();

  // Check query params for cross-tenant tampering attempt
  try {
    const url = new URL(request.url);
    const qTenant = url.searchParams.get("tenantId") || url.searchParams.get("businessId");
    if (qTenant && qTenant.trim() && qTenant.trim() !== authTenant) {
      throw new Error(
        `Security Exception: Cross-tenant access forbidden. You cannot access tenant '${qTenant.trim()}'.`
      );
    }
  } catch (e: any) {
    if (e.message?.includes("Cross-tenant access forbidden")) throw e;
  }

  // Check body for cross-tenant tampering attempt
  if (body) {
    const bTenant = body.businessId || body.tenantId;
    if (typeof bTenant === "string" && bTenant.trim() && bTenant.trim() !== authTenant) {
      throw new Error(
        `Security Exception: Cross-tenant access forbidden. You cannot mutate tenant '${bTenant.trim()}'.`
      );
    }
  }

  return authTenant;
}

/**
 * Resolves businessId for public or semi-public read-only routes (e.g. public metal rate displays).
 */
export async function resolvePublicBusinessId(
  request: Request,
  explicitFallback?: string
): Promise<string | null> {
  try {
    const url = new URL(request.url);
    const qTenant = url.searchParams.get("tenantId") || url.searchParams.get("businessId");
    if (qTenant && qTenant.trim()) {
      return qTenant.trim();
    }
  } catch {}

  if (explicitFallback && explicitFallback.trim()) {
    return explicitFallback.trim();
  }

  return null;
}

/**
 * Resolves the target businessId for an incoming API request with strict tenant isolation:
 * - If authenticated, returns session.businessId (verifying no cross-tenant tampering).
 * - If unauthenticated and an explicit query/fallback is provided, uses it.
 * - Otherwise strictly fails closed (no silent database fallback to other merchants).
 */
export async function resolveRequestBusinessId(
  request: Request,
  body?: any,
  explicitFallback?: string
): Promise<string> {
  const session = extractSessionFromRequest(request, body);

  if (session?.businessId && session.businessId.trim()) {
    return requireMerchantBusinessId(request, body);
  }

  // Fallback for explicitly requested public / unauthenticated lookup routes
  if (explicitFallback && explicitFallback.trim()) {
    return explicitFallback.trim();
  }

  try {
    const url = new URL(request.url);
    const qTenant = url.searchParams.get("tenantId") || url.searchParams.get("businessId");
    if (qTenant && qTenant.trim()) {
      return qTenant.trim();
    }
  } catch {}

  if (body) {
    const bTenant = body.businessId || body.tenantId;
    if (typeof bTenant === "string" && bTenant.trim()) {
      return bTenant.trim();
    }
  }

  throw new Error("Security Exception: Tenant context is required. Unauthenticated fallback is forbidden.");
}
