import { NextResponse } from "next/server";
import {
  resolveOtpDestination,
  verifyAndValidateChallenge,
  type OtpPurposeType,
} from "@/lib/otpService";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { challengeId, otp, purpose, email, phone } = body;

    if (!challengeId || !otp) {
      return NextResponse.json(
        { error: "challengeId and 6-digit otp are required." },
        { status: 400 }
      );
    }

    const normalizedPurpose = String(purpose || "").trim().toUpperCase() as OtpPurposeType;
    if (!["SIGNUP", "LOGIN", "RESET_PIN"].includes(normalizedPurpose)) {
      return NextResponse.json(
        { error: "Valid OTP purpose (SIGNUP, LOGIN, or RESET_PIN) is required." },
        { status: 400 }
      );
    }

    let expectedTarget: string | undefined;
    if (email || phone) {
      const resolved = resolveOtpDestination({ email, phone });
      if (!resolved.ok) {
        return NextResponse.json({ error: resolved.error }, { status: 400 });
      }
      expectedTarget = resolved.target;
    }

    const res = await verifyAndValidateChallenge({
      challengeId: String(challengeId),
      otp: String(otp),
      expectedPurpose: normalizedPurpose,
      expectedTarget,
      consume: false,
    });

    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    return NextResponse.json({
      success: true,
      verified: true,
      channel: res.channel,
      challengeId: res.challengeId,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to verify OTP.", details: String(error) },
      { status: 500 }
    );
  }
}
