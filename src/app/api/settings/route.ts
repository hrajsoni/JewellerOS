import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { mapDbSettings } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import { resolveRequestBusinessId, requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import { encodeSettingsEnvelope } from "@/modules/settings/customization";

export async function GET(request: Request) {
  try {
    const tenantId = await resolveRequestBusinessId(request);

    const [settings, business] = await Promise.all([
      prisma.showroomMasterSettings.findUnique({
        where: { businessId: tenantId },
      }),
      prisma.business.findUnique({
        where: { id: tenantId },
      }),
    ]);

    return NextResponse.json({
      success: true,
      settings: mapDbSettings(settings, tenantId, business),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch showroom settings.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", body);
    const resolvedTenantId = session.businessId;
    if ((body?.tenantId && body.tenantId !== resolvedTenantId) || (body?.businessId && body.businessId !== resolvedTenantId)) {
      return NextResponse.json(
        { error: "Cross-tenant settings modification is strictly forbidden." },
        { status: 403 }
      );
    }
    const tenantId = resolvedTenantId;
    const {
      businessName,
      tagline,
      address,
      city,
      stateCode = "08",
      phone,
      email,
      gstin,
      bisLicenseNumber,
    } = body;

    const access = await checkFeatureAccess(tenantId, "module.pos");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Showroom settings update disabled for current plan status." },
        { status: 403 }
      );
    }

    await ensureBusinessRecord(tenantId, businessName);

    const paperSize = body?.printConfig?.paperSize;
    const invoiceFormat =
      paperSize === "thermal_80mm"
        ? "THERMAL_80"
        : paperSize === "thermal_58mm"
          ? "THERMAL_58"
          : "A4_DETAILED";
    const tagPreset = body?.barcodeConfig?.tagShapePreset;
    const barcodeTagFormat =
      tagPreset === "dumbbell_38x25"
        ? "TAG_38x25_DUMBBELL"
        : tagPreset === "box_60x40"
          ? "TAG_60x40_BOX"
          : "TAG_50x25_BUTTERFLY";
    const thermalPrinterWidth = Math.min(
      100,
      Math.max(20, Number(body?.barcodeConfig?.labelWidthMm) || 50)
    );

    const hasRichCustomization = Boolean(
      body?.brandLogoConfig || body?.printConfig || body?.barcodeConfig || body?.experienceConfig
    );

    const [updated, updatedBusiness] = await Promise.all([
      prisma.showroomMasterSettings.upsert({
        where: { businessId: tenantId },
        update: {
          showroomName: businessName || "Sandhya Jewellers",
          tagline: tagline || undefined,
          addressLine1: address || "142 Sarafa Bazar, M.I. Road",
          city: city || "Jaipur",
          stateCode: String(stateCode).slice(0, 5),
          contactPhones: phone ? [phone] : ["+91 94140 12345"],
          email: email || undefined,
          gstin: gstin || "08AAAAJ1234F1Z8",
          bisHallmarkLicense: bisLicenseNumber || undefined,
          invoiceFormat,
          thermalPrinterWidth,
          barcodeTagFormat,
        },
        create: {
          businessId: tenantId,
          showroomName: businessName || "Sandhya Jewellers",
          tagline: tagline || undefined,
          addressLine1: address || "142 Sarafa Bazar, M.I. Road",
          city: city || "Jaipur",
          state: "Rajasthan",
          pincode: "302001",
          stateCode: String(stateCode).slice(0, 5),
          contactPhones: phone ? [phone] : ["+91 94140 12345"],
          email: email || undefined,
          gstin: gstin || "08AAAAJ1234F1Z8",
          bisHallmarkLicense: bisLicenseNumber || undefined,
          invoiceFormat,
          thermalPrinterWidth,
          barcodeTagFormat,
        },
      }),
      hasRichCustomization
        ? prisma.business.update({
            where: { id: tenantId },
            data: {
              name: businessName || undefined,
              legalEntityName: body?.legalFirmName || businessName || undefined,
              logoUrl: encodeSettingsEnvelope(body),
            },
          })
        : prisma.business.findUnique({ where: { id: tenantId } }),
    ]);

    return NextResponse.json({
      success: true,
      settings: mapDbSettings(updated, tenantId, updatedBusiness),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to persist showroom settings.", details: String(error) },
      { status: 500 }
    );
  }
}
