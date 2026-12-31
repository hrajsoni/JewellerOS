import { NextResponse } from "next/server";
import { validatePromoCode } from "@/lib/promo/service";
import { extractClientIp } from "@/lib/security/hardening";

const PROMO_RATE_WINDOW_MS = 60_000;
const PROMO_RATE_MAX_REQUESTS = 10;

// Best-effort in-memory per-IP sliding-window guard (not a distributed rate limiter across instances).
const promoIpRequests = new Map<string, number[]>();

function isPromoIpRateLimited(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - PROMO_RATE_WINDOW_MS;
  const timestamps = (promoIpRequests.get(ip) || []).filter((ts) => ts > cutoff);
  if (timestamps.length >= PROMO_RATE_MAX_REQUESTS) {
    promoIpRequests.set(ip, timestamps);
    return true;
  }
  timestamps.push(now);
  promoIpRequests.set(ip, timestamps);
  if (promoIpRequests.size > 2000) {
    for (const [key, list] of promoIpRequests.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) promoIpRequests.delete(key);
      else promoIpRequests.set(key, fresh);
    }
  }
  return false;
}

export async function POST(request: Request) {
  try {
    const ip = extractClientIp(request);
    if (isPromoIpRateLimited(ip)) {
      return NextResponse.json(
        { error: "Too many attempts" },
        { status: 429, headers: { "Retry-After": "60" } }
      );
    }

    const body = await request.json();
    const { promoCode, planSlug, basePrice } = body;

    if (!promoCode || !planSlug || basePrice === undefined) {
      return NextResponse.json(
        { error: "promoCode, planSlug, and basePrice are required." },
        { status: 400 }
      );
    }

    const result = await validatePromoCode(promoCode, planSlug, Number(basePrice));
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to validate promo code.", details: String(error) },
      { status: 500 }
    );
  }
}
