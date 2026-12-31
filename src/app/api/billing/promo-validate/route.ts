import { NextResponse } from "next/server";
import { validatePromoCode } from "@/lib/promo/service";
import {
  checkAuthAttemptRateLimit,
  extractClientIp,
  recordAuthAttemptFailure,
} from "@/lib/security/hardening";

export async function POST(request: Request) {
  try {
    const ip = extractClientIp(request);
    const rateKey = `promo:${ip}`;
    const rl = checkAuthAttemptRateLimit(rateKey, { maxFailures: 20, windowMs: 5 * 60 * 1000, lockoutMs: 5 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many promo attempts. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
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
    if (!result.valid) {
      recordAuthAttemptFailure(rateKey, { maxFailures: 20, windowMs: 5 * 60 * 1000, lockoutMs: 5 * 60 * 1000 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to validate promo code.", details: String(error) },
      { status: 500 }
    );
  }
}
