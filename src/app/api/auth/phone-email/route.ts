import { NextResponse } from "next/server";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import {
  seedDefaultAccountsForBusiness,
  seedDefaultRatesForBusiness,
  seedDefaultSettingsForBusiness,
} from "@/lib/prismaBusinessHelper";
import { getPhoneSearchVariations } from "@/lib/otpService";
import { executeAndPropagateEvent } from "@/lib/events/propagationEngine";
import { signUserSession } from "@/lib/authSessionHelper";

function validatePhoneEmailJsonUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "https:" || parsed.hostname !== "user.phone.email") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      user_json_url,
      mode = "login",
      fullName,
      businessName,
      pin,
    } = body;

    const validUrl = validatePhoneEmailJsonUrl(user_json_url);
    if (!validUrl) {
      return NextResponse.json(
        { error: "Invalid verification URL. Must be a valid https://user.phone.email/ URL." },
        { status: 400 }
      );
    }

    const upstreamRes = await fetch(validUrl.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
    });

    if (!upstreamRes.ok) {
      return NextResponse.json(
        { error: "Failed to retrieve verified identity from Phone.email." },
        { status: 502 }
      );
    }

    const verifiedData = await upstreamRes.json();
    const verifiedEmail = verifiedData?.user_email_id
      ? String(verifiedData.user_email_id).trim().toLowerCase()
      : undefined;

    const rawCountry = String(verifiedData?.user_country_code || "").replace(/[^0-9]/g, "");
    const rawNumber = String(verifiedData?.user_phone_number || "").replace(/[^0-9]/g, "");
    const verifiedPhone = rawNumber
      ? `+${rawCountry || "91"}${rawNumber}`
      : undefined;

    if (!verifiedEmail && !verifiedPhone) {
      return NextResponse.json(
        { error: "Phone.email response did not contain a verified email or phone number." },
        { status: 400 }
      );
    }

    const phoneVars = verifiedPhone ? getPhoneSearchVariations(verifiedPhone) : [];
    const orClauses: any[] = [];
    if (verifiedEmail) orClauses.push({ email: verifiedEmail });
    for (const v of phoneVars) {
      orClauses.push({ phone: { contains: v } });
    }

    // MODE 1: SIGN IN
    if (mode === "login") {
      const user = await prisma.user.findFirst({
        where: { OR: orClauses },
        include: { business: true },
      });

      if (!user) {
        return NextResponse.json(
          {
            error: `No showroom account found for ${verifiedEmail || verifiedPhone}. Please switch to the Register tab first.`,
          },
          { status: 404 }
        );
      }

      if (!user.isActive) {
        return NextResponse.json(
          { error: "This staff account is deactivated. Contact store owner." },
          { status: 403 }
        );
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          lastLoginAt: new Date(),
          ...(verifiedEmail ? { emailVerified: true } : {}),
          ...(verifiedPhone ? { phoneVerified: true } : {}),
        },
      });

      const session = {
        id: user.id,
        fullName: user.fullName,
        email: user.email || "",
        phone: user.phone || "",
        role: user.role,
        businessId: user.businessId,
        businessName: user.business?.name || "Showroom Workspace",
        branchName: "Main Showroom",
      };

      const response = NextResponse.json({
        success: true,
        verifiedContact: verifiedEmail || verifiedPhone,
        session,
      });

      response.cookies.set("jewellery_os_session", signUserSession(session), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });

      return response;
    }

    // MODE 2: REGISTER NEW SHOWROOM
    const fallbackFirst = verifiedData?.user_first_name ? String(verifiedData.user_first_name).trim() : "";
    const fallbackLast = verifiedData?.user_last_name ? String(verifiedData.user_last_name).trim() : "";
    const resolvedFullName =
      String(fullName || "").trim() ||
      [fallbackFirst, fallbackLast].filter(Boolean).join(" ") ||
      "Showroom Owner";

    const cleanPin = String(pin || "").trim();
    if (cleanPin.length < 4 || cleanPin.length > 12) {
      return NextResponse.json(
        { error: "Please set a 4 to 6-digit Security PIN before verifying." },
        { status: 400 }
      );
    }

    const duplicate = await prisma.user.findFirst({ where: { OR: orClauses } });
    if (duplicate) {
      return NextResponse.json(
        { error: "An account already exists for this verified email or mobile number. Please sign in instead." },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(cleanPin, 8);
    const targetBusinessName =
      String(businessName || "").trim() || `${resolvedFullName}'s Jewellers`;

    const userRecord = await prisma.$transaction(async (tx) => {
      const generatedId = `biz_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

      const bizRecord = await tx.business.create({
        data: {
          id: generatedId,
          name: targetBusinessName,
          legalEntityName: targetBusinessName,
          phone: verifiedPhone || "+91 94140 12345",
          email: verifiedEmail || null,
          address: "Showroom Vault",
          city: "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
          currency: "INR",
        },
      });

      await tx.branch.create({
        data: {
          businessId: bizRecord.id,
          name: "Main Showroom",
          code: "BR-MAIN",
          phone: bizRecord.phone,
          address: bizRecord.address,
          isMainVault: true,
        },
      });

      await seedDefaultAccountsForBusiness(tx, bizRecord.id);
      await seedDefaultRatesForBusiness(tx, bizRecord.id);
      await seedDefaultSettingsForBusiness(
        tx,
        bizRecord.id,
        targetBusinessName,
        bizRecord.phone,
        bizRecord.email || undefined
      );

      const trialPlan =
        (await tx.plan.findFirst({ where: { slug: "trial" } })) ||
        (await tx.plan.findFirst({
          where: { isPublished: true },
          orderBy: { sortOrder: "asc" },
        }));

      if (trialPlan) {
        const now = new Date();
        const trialDays = trialPlan.trialDays || 14;
        const trialEnds = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);

        const subscription = await tx.businessSubscription.create({
          data: {
            businessId: bizRecord.id,
            planId: trialPlan.id,
            status: "TRIALING",
            billingInterval: "MONTHLY",
            agreedPrice: trialPlan.monthlyPrice,
            startedAt: now,
            currentPeriodStart: now,
            currentPeriodEnd: trialEnds,
            trialEndsAt: trialEnds,
            notes: `Initial Phone.email verified registration trial: ${trialPlan.name}`,
          },
        });

        await executeAndPropagateEvent(
          {
            eventType: "REGISTRATION_COMPLETED",
            businessId: bizRecord.id,
            aggregateType: "Business",
            aggregateId: bizRecord.id,
            idempotencyKey: `reg_${bizRecord.id}_${now.getTime()}`,
            payload: {
              businessName: targetBusinessName,
              ownerName: resolvedFullName,
              planId: trialPlan.id,
              planName: trialPlan.name,
              subscriptionId: subscription.id,
              trialEndsAt: trialEnds.toISOString(),
            },
          },
          tx
        );
      }

      const createdUser = await tx.user.create({
        data: {
          businessId: bizRecord.id,
          fullName: resolvedFullName,
          email: verifiedEmail || null,
          phone: verifiedPhone || null,
          emailVerified: Boolean(verifiedEmail),
          phoneVerified: Boolean(verifiedPhone),
          passwordHash,
          role: "OWNER",
          isActive: true,
          lastLoginAt: new Date(),
        },
      });

      return { user: createdUser, business: bizRecord };
    });

    const session = {
      id: userRecord.user.id,
      fullName: userRecord.user.fullName,
      email: userRecord.user.email || "",
      phone: userRecord.user.phone || "",
      role: userRecord.user.role,
      businessId: userRecord.business.id,
      businessName: userRecord.business.name,
      branchName: "Main Showroom",
    };

    const response = NextResponse.json({
      success: true,
      verifiedContact: verifiedEmail || verifiedPhone,
      session,
    });

    response.cookies.set("jewellery_os_session", signUserSession(session), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to process Phone.email verification.", details: String(error) },
      { status: 500 }
    );
  }
}
