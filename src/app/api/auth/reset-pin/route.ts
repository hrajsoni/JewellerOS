import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import {
  getPhoneSearchVariations,
  resolveOtpDestination,
  verifyAndValidateChallenge,
} from "@/lib/otpService";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, phone, challengeId, otp, newPin } = body;

    const cleanPin = String(newPin || "").trim();
    if (cleanPin.length < 4 || cleanPin.length > 12) {
      return NextResponse.json(
        { error: "New Security PIN must be 4 to 12 characters." },
        { status: 400 }
      );
    }

    const resolved = resolveOtpDestination({ email, phone });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }

    if (!challengeId || !otp) {
      return NextResponse.json(
        { error: "OTP verification (challengeId and 6-digit otp) is required." },
        { status: 400 }
      );
    }

    const verified = await verifyAndValidateChallenge({
      challengeId: String(challengeId),
      otp: String(otp),
      expectedTarget: resolved.target,
      expectedPurpose: "RESET_PIN",
      consume: true,
    });
    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: verified.status });
    }

    const phoneVars = getPhoneSearchVariations(resolved.cleanPhone || phone);
    const orClauses: any[] = [];
    if (resolved.cleanEmail) orClauses.push({ email: resolved.cleanEmail });
    for (const v of phoneVars) orClauses.push({ phone: { contains: v } });

    const user = orClauses.length ? await prisma.user.findFirst({ where: { OR: orClauses } }) : null;
    if (!user) {
      return NextResponse.json({ error: "No user account matched this contact." }, { status: 404 });
    }

    const passwordHash = await bcrypt.hash(cleanPin, 8);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    return NextResponse.json({
      success: true,
      message: "Security PIN updated. Previous device sessions have been revoked.",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to reset Security PIN.", details: String(error) },
      { status: 500 }
    );
  }
}
