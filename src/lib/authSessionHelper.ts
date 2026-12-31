import crypto from "node:crypto";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { ROLE_PERMISSIONS, getPermissionsListForRole } from "@/modules/auth/permissions";
import type { PermissionKey, RoleType } from "@/modules/auth/types";
import { assertSameOriginMutation, computeCredentialDigest } from "@/lib/security/hardening";

export interface ResolvedUserSession {
  id?: string;
  businessId: string;
  branchId?: string | null;
  branchName?: string;
  role?: string;
  permissions?: PermissionKey[];
  fullName?: string;
  email?: string;
  phone?: string;
  credDigest?: string;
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
 * Authoritative resolver for authenticated merchant sessions.
 * Validates cryptographic signature and checks active user status in database if userId is present.
 */
export async function requireMerchantSession(
  request: Request,
  body?: any
): Promise<ResolvedUserSession> {
  const session = extractSessionFromRequest(request, body);

  if (!session?.businessId || !session.businessId.trim()) {
    throw new Error("Authentication Required: Valid cryptographically signed merchant session is required.");
  }

  const authTenant = session.businessId.trim();

  const originCheck = assertSameOriginMutation(request);
  if (!originCheck.ok) {
    throw new Error(`Security Exception: ${originCheck.reason}`);
  }

  // If session carries user ID, re-verify active status, credential digest, and role in database
  if (session.id) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const dbUser = await prisma.user.findUnique({
          where: { id: session.id },
          select: {
            id: true,
            isActive: true,
            role: true,
            businessId: true,
            branchId: true,
            passwordHash: true,
            branch: { select: { name: true } },
          },
        });
        if (!dbUser || !dbUser.isActive) {
          throw new Error("Security Exception: User account is deactivated or deleted.");
        }
        if (dbUser.businessId !== authTenant) {
          throw new Error("Security Exception: Tenant mismatch between user session and database.");
        }
        if (session.credDigest && dbUser.passwordHash) {
          const expectedDigest = computeCredentialDigest({
            passwordHash: dbUser.passwordHash,
            role: dbUser.role,
            isActive: dbUser.isActive,
          });
          if (session.credDigest !== expectedDigest) {
            throw new Error("Security Exception: Session revoked due to credential or role update.");
          }
        }
        session.role = dbUser.role;
        session.branchId = dbUser.branchId ?? null;
        if (dbUser.branch?.name) {
          session.branchName = dbUser.branch.name;
        }
        session.permissions = getPermissionsListForRole(dbUser.role as RoleType);
        lastError = undefined;
        break;
      } catch (e: any) {
        if (e.message?.startsWith("Security Exception:")) throw e;
        lastError = e;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
      }
    }
    if (lastError && process.env.NODE_ENV === "production") {
      throw new Error("Authentication Required: Unable to verify active merchant user session.");
    }
  }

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

  return session;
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
  const session = await requireMerchantSession(request, body);
  return session.businessId;
}

export function getSessionPermissions(session: ResolvedUserSession): Record<PermissionKey, boolean> {
  const role = (session.role || "SALESPERSON") as RoleType;
  return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.SALESPERSON;
}

/**
 * Enforces role-based permission requirements on backend endpoints.
 */
export async function requirePermission(
  request: Request,
  permission: PermissionKey,
  body?: any
): Promise<ResolvedUserSession> {
  const session = await requireMerchantSession(request, body);
  const role = (session.role || "SALESPERSON") as RoleType;
  const permissions = ROLE_PERMISSIONS[role];

  if (!permissions || !permissions[permission]) {
    throw new Error(`Security Exception: Access denied. Role '${role}' lacks permission '${permission}'.`);
  }

  return session;
}

/**
 * Strictly restricts SaaS commercial contract & billing mutations to the business OWNER.
 * Prevents non-owner managers or admins from altering plans, cancelling, or buying add-ons.
 */
export async function requireBillingAuthority(
  request: Request,
  body?: any
): Promise<ResolvedUserSession> {
  const session = await requireMerchantSession(request, body);
  const role = (session.role || "SALESPERSON").toUpperCase();
  if (role !== "OWNER") {
    throw new Error(
      `Security Exception: Only the business OWNER can manage subscription billing (${role} denied).`
    );
  }
  return session;
}

/**
 * Enforces that the caller holds at least one of the listed permissions.
 */
export async function requireAnyPermission(
  request: Request,
  allowedPermissions: PermissionKey[],
  body?: any
): Promise<ResolvedUserSession> {
  const session = await requireMerchantSession(request, body);
  const role = (session.role || "SALESPERSON") as RoleType;
  const permissions = ROLE_PERMISSIONS[role];

  const ok = permissions && allowedPermissions.some((perm) => Boolean(permissions[perm]));
  if (!ok) {
    throw new Error(
      `Security Exception: Access denied. Role '${role}' lacks required permissions (${allowedPermissions.join(" | ")}).`
    );
  }

  return session;
}

/**
 * Resolves authoritative branch scope and rejects cross-branch tampering (403).
 * Branch-assigned non-executive roles (non-OWNER/ADMIN with branchId) are locked to session.branchId.
 */
export async function requireBranchScope(
  request: Request,
  session: ResolvedUserSession,
  body?: any
): Promise<string | null> {
  let queryBranch: string | null = null;
  try {
    const url = new URL(request.url);
    queryBranch = url.searchParams.get("branchId")?.trim() || null;
  } catch {}
  const bodyBranch = typeof body?.branchId === "string" && body.branchId.trim() ? body.branchId.trim() : null;

  if (queryBranch && bodyBranch && queryBranch !== bodyBranch) {
    throw new Error("Security Exception: Ambiguous branchId parameters between URL query and request body.");
  }
  const requestedBranchId = queryBranch || bodyBranch || null;

  const role = (session.role || "SALESPERSON").toUpperCase();
  const isExecutive = role === "OWNER" || role === "ADMIN";
  const assignedBranchId = session.branchId ? String(session.branchId).trim() : null;

  if (!isExecutive && assignedBranchId) {
    if (requestedBranchId && requestedBranchId !== assignedBranchId) {
      throw new Error(
        `Security Exception: Cross-branch access forbidden. You cannot access branch '${requestedBranchId}'.`
      );
    }
    return assignedBranchId;
  }

  if (requestedBranchId) {
    const branch = await prisma.branch.findFirst({
      where: { id: requestedBranchId, businessId: session.businessId },
      select: { id: true },
    });
    if (!branch) {
      throw new Error(
        `Security Exception: Branch '${requestedBranchId}' does not belong to your showroom.`
      );
    }
    return branch.id;
  }

  return null;
}

/**
 * Resolves businessId for explicitly public read-only routes (e.g. public metal rate displays).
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
 * Resolves the target businessId for an incoming API request with strict tenant isolation.
 * Strictly fails closed if the request is unauthenticated.
 * NO client-supplied query parameter or body tenant fallback is allowed for unauthenticated calls.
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

  // Programmatic fallback allowed ONLY if explicitly supplied by a verified internal/public handler
  if (explicitFallback && explicitFallback.trim()) {
    return explicitFallback.trim();
  }

  // Never fall back to arbitrary tenants when unauthenticated or untrusted
  throw new Error("Authentication Required: Valid cryptographically signed merchant session is required. Unauthenticated access is forbidden.");
}

export function authErrorResponse(error: unknown): NextResponse | null {
  const msg = error instanceof Error ? error.message : String(error || "");
  if (msg.startsWith("Authentication Required:")) {
    return NextResponse.json({ error: msg }, { status: 401 });
  }
  if (msg.startsWith("Security Exception:")) {
    return NextResponse.json({ error: msg }, { status: 403 });
  }
  return null;
}
