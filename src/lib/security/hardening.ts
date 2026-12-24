import crypto from "node:crypto";

// Bounded in-memory auth attempt tracker (safe fallback alongside DB logs)
const authAttemptBuckets = new Map<string, { failures: number[]; lockedUntilMs: number }>();
const MAX_TRACKED_KEYS = 5000;

export function normalizeContactEmail(email?: string | null): string {
  return String(email || "").trim().toLowerCase();
}

export function normalizeContactPhoneLast10(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function extractClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return request.headers.get("x-real-ip")?.trim().slice(0, 64) || "unknown";
}

export function checkAuthAttemptRateLimit(
  key: string,
  options?: { maxFailures?: number; windowMs?: number; lockoutMs?: number; nowMs?: number }
): { allowed: boolean; retryAfterSeconds: number; remainingAttempts: number } {
  const maxFailures = options?.maxFailures ?? 8;
  const windowMs = options?.windowMs ?? 15 * 60 * 1000;
  const lockoutMs = options?.lockoutMs ?? 15 * 60 * 1000;
  const nowMs = options?.nowMs ?? Date.now();

  const bucket = authAttemptBuckets.get(key);
  if (!bucket) {
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: maxFailures };
  }

  if (bucket.lockedUntilMs > nowMs) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntilMs - nowMs) / 1000)),
      remainingAttempts: 0,
    };
  }

  const recent = bucket.failures.filter((ts) => nowMs - ts <= windowMs);
  bucket.failures = recent;
  if (recent.length >= maxFailures) {
    bucket.lockedUntilMs = nowMs + lockoutMs;
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(lockoutMs / 1000),
      remainingAttempts: 0,
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remainingAttempts: Math.max(0, maxFailures - recent.length),
  };
}

export function recordAuthAttemptFailure(
  key: string,
  options?: { maxFailures?: number; windowMs?: number; lockoutMs?: number; nowMs?: number }
): void {
  const maxFailures = options?.maxFailures ?? 8;
  const windowMs = options?.windowMs ?? 15 * 60 * 1000;
  const lockoutMs = options?.lockoutMs ?? 15 * 60 * 1000;
  const nowMs = options?.nowMs ?? Date.now();

  if (authAttemptBuckets.size > MAX_TRACKED_KEYS) {
    const oldest = authAttemptBuckets.keys().next().value;
    if (oldest) authAttemptBuckets.delete(oldest);
  }

  const bucket = authAttemptBuckets.get(key) || { failures: [], lockedUntilMs: 0 };
  bucket.failures = bucket.failures.filter((ts) => nowMs - ts <= windowMs);
  bucket.failures.push(nowMs);
  if (bucket.failures.length >= maxFailures) {
    bucket.lockedUntilMs = nowMs + lockoutMs;
  }
  authAttemptBuckets.set(key, bucket);
}

export function clearAuthAttemptFailures(key: string): void {
  authAttemptBuckets.delete(key);
}

export function resetAllAuthRateLimitsForTest(): void {
  authAttemptBuckets.clear();
}

/**
 * Computes a short non-reversible digest of the user's current credential state
 * (passwordHash + role + isActive) so PIN resets, deactivations, or role changes
 * invalidate all previously signed session tokens across devices without extra DB columns.
 */
export function computeCredentialDigest(input: {
  passwordHash: string;
  role: string;
  isActive: boolean;
}): string {
  const secret =
    process.env.SESSION_SECRET?.trim() ||
    "dev_local_merchant_session_secret_at_least_32_characters_for_hmac_safety";
  return crypto
    .createHmac("sha256", secret)
    .update(`${input.passwordHash}|${input.role}|${input.isActive ? "1" : "0"}`)
    .digest("base64url")
    .slice(0, 16);
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(base32: string): Buffer {
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secretBase32: string, nowMs = Date.now(), stepSeconds = 30): string {
  const counter = Math.floor(nowMs / 1000 / stepSeconds);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const key = decodeBase32(secretBase32);
  const hmac = crypto.createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1000000).padStart(6, "0");
}

export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  nowMs = Date.now()
): boolean {
  const clean = String(submittedCode || "").trim();
  if (!/^\d{6}$/.test(clean) || !secretBase32.trim()) return false;
  for (const stepOffset of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, nowMs + stepOffset * 30000);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

/**
 * Verifies same-origin for cookie-authenticated browser mutations when Origin header is present.
 */
export function assertSameOriginMutation(request: Request): { ok: true } | { ok: false; reason: string } {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return { ok: true };
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    // Non-browser API / integration requests without Origin rely on signed Bearer/session auth
    return { ok: true };
  }
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) return { ok: true };
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = host.split(",")[0].trim().toLowerCase();
    if (originHost !== expectedHost) {
      return {
        ok: false,
        reason: `Cross-site Origin '${originHost}' does not match host '${expectedHost}'.`,
      };
    }
  } catch {
    return { ok: false, reason: "Malformed Origin header." };
  }
  return { ok: true };
}

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordhash",
  "pin",
  "pinhash",
  "secret",
  "token",
  "authorization",
  "cookie",
  "set-cookie",
  "apikey",
  "x-api-key",
  "otp",
  "pannumber",
  "aadhaar",
  "creddigest",
]);

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export function maskPhone(phone: string): string {
  const clean = phone.replace(/\s+/g, "");
  if (clean.length <= 4) return "****";
  return `${"*".repeat(clean.length - 4)}${clean.slice(-4)}`;
}

export function redactPiiForLogs(input: unknown, depth = 0): unknown {
  if (depth > 6 || input === null || input === undefined) return input;
  if (typeof input === "string") {
    if (input.includes("@") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.trim())) {
      return maskEmail(input.trim());
    }
    return input;
  }
  if (typeof input !== "object") return input;
  if (input instanceof Date) return input.toISOString();
  if (Array.isArray(input)) {
    return input.slice(0, 50).map((item) => redactPiiForLogs(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    const lk = key.toLowerCase();
    if (SENSITIVE_KEYS.has(lk) || lk.includes("secret") || lk.includes("token") || lk.includes("password")) {
      out[key] = "[REDACTED]";
    } else if (lk === "email" && typeof val === "string") {
      out[key] = maskEmail(val);
    } else if ((lk === "phone" || lk === "customerphone" || lk === "mobile") && typeof val === "string") {
      out[key] = maskPhone(val);
    } else {
      out[key] = redactPiiForLogs(val, depth + 1);
    }
  }
  return out;
}
