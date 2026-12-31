import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import type { OtpChannelType, OtpPurposeType } from "./otpRules";

export * from "./otpRules";

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export async function deliverOtp(params: {
  channel: OtpChannelType;
  target: string;
  code: string;
  purpose: OtpPurposeType;
}): Promise<{
  deliveredVia: "brevo_email" | "brevo_sms" | "dev_sandbox";
  devOtpPreview?: string;
  deliveryError?: string;
}> {
  const { channel, target, code, purpose } = params;
  const purposeLabel =
    purpose === "SIGNUP"
      ? "Account Registration"
      : purpose === "RESET_PIN"
      ? "Security PIN Reset"
      : "Showroom Sign-In";
  let deliveryError: string | undefined;

  const brevoKey = process.env.BREVO_API_KEY?.trim();

  // 1. Brevo Transactional Email API
  if (channel === "EMAIL") {
    const brevoFromEmail = process.env.BREVO_FROM_EMAIL?.trim();
    if (!brevoKey || !brevoFromEmail) {
      deliveryError = "Brevo Email is not configured. Set BREVO_API_KEY and BREVO_FROM_EMAIL in .env.";
    } else {
      const emailHtml = `<div style="font-family:sans-serif;padding:24px;background:#0d0e12;color:#f3f4f6;border-radius:12px;max-width:480px;margin:auto;border:1px solid rgba(197,160,89,0.3)">
        <h2 style="color:#DFC488;margin-bottom:6px">JewelBill Security Verification</h2>
        <p style="font-size:13px;color:#9ca3af;margin-top:0">Showroom Identity & Access Control</p>
        <p style="font-size:14px">Your 6-digit verification OTP for <strong>${purposeLabel}</strong> is:</p>
        <div style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:20px 0;padding:12px 20px;background:rgba(197,160,89,0.15);color:#DFC488;border-radius:8px;display:inline-block;border:1px solid rgba(197,160,89,0.4)">
          ${code}
        </div>
        <p style="font-size:12px;color:#6b7280;margin-top:20px">This security code expires in 10 minutes. If you did not request this OTP, please contact your showroom administrator.</p>
      </div>`;

      try {
        const res = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: {
            "api-key": brevoKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sender: {
              name: process.env.BREVO_FROM_NAME?.trim() || "JewelBill",
              email: brevoFromEmail,
            },
            to: [{ email: target }],
            subject: `${code} is your JewelBill ${purposeLabel} OTP`,
            htmlContent: emailHtml,
          }),
        });
        if (res.ok) {
          return { deliveredVia: "brevo_email" };
        }
        const errText = await res.text().catch(() => "");
        try {
          const parsed = JSON.parse(errText);
          deliveryError = parsed.message || errText;
        } catch {
          deliveryError = errText || `Brevo HTTP ${res.status}`;
        }
        console.warn("Brevo email delivery failed, status:", res.status, deliveryError);
      } catch (err: any) {
        deliveryError = err?.message || "Brevo network error";
        console.warn("Brevo email delivery failed, falling back:", err);
      }
    }
  }

  // 2. Brevo Transactional SMS API (requires BREVO_API_KEY + BREVO_SMS_SENDER + SMS credits)
  if (channel === "PHONE") {
    const brevoSmsSender = process.env.BREVO_SMS_SENDER?.trim();
    if (!brevoKey || !brevoSmsSender) {
      deliveryError =
        "Brevo SMS is not configured (set BREVO_SMS_SENDER and add SMS credits in Brevo, or use Email OTP).";
    } else {
      try {
        const cleanDigits = target.replace(/[^0-9]/g, "");
        const recipientE164 = target.startsWith("+")
          ? target
          : cleanDigits.length === 10
          ? `+91${cleanDigits}`
          : `+${cleanDigits}`;

        const res = await fetch("https://api.brevo.com/v3/transactionalSMS/sms", {
          method: "POST",
          headers: {
            "api-key": brevoKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sender: brevoSmsSender,
            recipient: recipientE164,
            content: `Your JewelBill ${purposeLabel} OTP is: ${code}. Valid for 10 minutes.`,
            type: "transactional",
          }),
        });
        if (res.ok) {
          return { deliveredVia: "brevo_sms" };
        }
        const errText = await res.text().catch(() => "");
        try {
          const parsed = JSON.parse(errText);
          deliveryError = parsed.message || errText;
        } catch {
          deliveryError = errText || `Brevo SMS HTTP ${res.status}`;
        }
        console.warn("Brevo SMS delivery failed, status:", res.status, deliveryError);
      } catch (err: any) {
        deliveryError = err?.message || "Brevo SMS network error";
        console.warn("Brevo SMS delivery failed, falling back:", err);
      }
    }
  }

  // Honest sandbox fallback when Brevo credentials are not configured or external delivery fails
  console.info(`[JewelBill OTP Sandbox] ${channel} -> ${target} (${purpose}): ${code}`);
  if (process.env.NODE_ENV === "production") {
    return { deliveredVia: "dev_sandbox", deliveryError };
  }
  return { deliveredVia: "dev_sandbox", devOtpPreview: code, deliveryError };
}

export async function verifyAndValidateChallenge(params: {
  challengeId: string;
  otp?: string;
  expectedTarget?: string;
  expectedPurpose: OtpPurposeType;
  consume?: boolean;
}): Promise<{ ok: true; challengeId: string; channel: OtpChannelType; target: string } | { ok: false; error: string; status: number }> {
  const challenge = await prisma.otpChallenge.findUnique({
    where: { id: params.challengeId },
  });

  if (!challenge) {
    return { ok: false, error: "OTP session not found. Request a new OTP.", status: 404 };
  }

  if (!params.expectedPurpose || challenge.purpose !== params.expectedPurpose) {
    return { ok: false, error: "OTP purpose mismatch. Request a fresh OTP.", status: 400 };
  }

  if (params.expectedTarget && challenge.target !== params.expectedTarget) {
    return { ok: false, error: "OTP target mismatch. Request a fresh OTP.", status: 400 };
  }

  if (challenge.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "OTP has expired. Please request a new code.", status: 410 };
  }

  if (challenge.attempts >= 5) {
    return { ok: false, error: "Too many failed attempts. Request a new OTP.", status: 429 };
  }

  // Always verify OTP when provided (even if pre-verified via /api/auth/otp/verify);
  // only allow pre-verified reuse when otp is omitted and challenge.verifiedAt is already set.
  if (!challenge.verifiedAt || params.otp !== undefined) {
    const cleanOtp = String(params.otp || "").trim();
    if (!cleanOtp || cleanOtp.length !== 6) {
      return { ok: false, error: "Enter the 6-digit OTP code.", status: 400 };
    }
    const matches = await bcrypt.compare(cleanOtp, challenge.codeHash);
    if (!matches) {
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      return { ok: false, error: "Invalid OTP code. Please check and try again.", status: 401 };
    }

    if (!challenge.verifiedAt) {
      await prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { verifiedAt: new Date() },
      });
    }
  }

  if (params.consume) {
    await prisma.otpChallenge.delete({ where: { id: challenge.id } }).catch(() => {});
  }

  return {
    ok: true,
    challengeId: challenge.id,
    channel: challenge.channel as OtpChannelType,
    target: challenge.target,
  };
}
