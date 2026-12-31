import prisma from "@/lib/prisma";
import { mapDbSettings, redactSettingsForPermissions } from "@/lib/prismaMappers";
import { ensureBusinessRecord } from "@/lib/prismaBusinessHelper";
import {
  requireMerchantSession,
  getSessionPermissions,
  requirePermission,
} from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";
import {
  encodeSettingsEnvelope,
  mergeWithCustomizationDefaults,
} from "@/modules/settings/customization";
import {
  ApiContractError,
  SettingsPatchSchema,
  apiErrorResponse,
  apiSuccessResponse,
  getOrCreateRequestId,
  parseJsonBody,
  validateWithSchema,
} from "@/lib/api/contracts";

export async function GET(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const session = await requireMerchantSession(request);
    const tenantId = session.businessId;
    const perms = getSessionPermissions(session);

    const [settings, business] = await Promise.all([
      prisma.showroomMasterSettings.findUnique({
        where: { businessId: tenantId },
      }),
      prisma.business.findUnique({
        where: { id: tenantId },
      }),
    ]);

    return apiSuccessResponse(
      {
        settings: redactSettingsForPermissions(mapDbSettings(settings, tenantId, business), perms),
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "GET /api/settings",
      fallbackMessage: "Failed to fetch showroom settings.",
    });
  }
}

export async function PATCH(request: Request) {
  const requestId = getOrCreateRequestId(request);
  try {
    const rawBody = await parseJsonBody(request);
    const session = await requirePermission(request, "MANAGE_EMPLOYEES", rawBody);
    const resolvedTenantId = session.businessId;
    if (
      (rawBody?.tenantId && rawBody.tenantId !== resolvedTenantId) ||
      (rawBody?.businessId && rawBody.businessId !== resolvedTenantId)
    ) {
      throw new ApiContractError(
        "FORBIDDEN",
        "Cross-tenant settings modification is strictly forbidden."
      );
    }
    const body = validateWithSchema(SettingsPatchSchema, rawBody) as Record<string, any>;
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
      throw new ApiContractError(
        "ENTITLEMENT_RESTRICTED",
        access.reason || "Showroom settings update disabled for current plan status."
      );
    }

    await ensureBusinessRecord(tenantId, businessName || undefined);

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

    const [existingMaster, existingBusiness] = await Promise.all([
      prisma.showroomMasterSettings.findUnique({ where: { businessId: tenantId } }),
      prisma.business.findUnique({ where: { id: tenantId } }),
    ]);

    const existingSettings = mapDbSettings(existingMaster, tenantId, existingBusiness);
    const mergedCustomization = hasRichCustomization
      ? mergeWithCustomizationDefaults(existingSettings, {
          ...(body?.brandLogoConfig ? { brandLogoConfig: body.brandLogoConfig } : {}),
          ...(body?.printConfig ? { printConfig: body.printConfig } : {}),
          ...(body?.barcodeConfig ? { barcodeConfig: body.barcodeConfig } : {}),
          ...(body?.experienceConfig ? { experienceConfig: body.experienceConfig } : {}),
        })
      : null;

    const nextShowroomName = businessName || existingMaster?.showroomName || existingBusiness?.name || "Sandhya Jewellers";
    const nextAddressLine1 = address || existingMaster?.addressLine1 || existingBusiness?.address || "142 Sarafa Bazar, M.I. Road";
    const nextCity = city || existingMaster?.city || existingBusiness?.city || "Jaipur";
    const nextPhones = phone
      ? [phone]
      : existingMaster?.contactPhones && existingMaster.contactPhones.length > 0
        ? existingMaster.contactPhones
        : ["+91 94140 12345"];
    const nextGstin = gstin || existingMaster?.gstin || existingBusiness?.gstin || "08AAAAJ1234F1Z8";
    const nextStateCode = body.stateCode !== undefined ? String(stateCode).slice(0, 5) : existingMaster?.stateCode || "08";
    const nextInvoiceFormat = body?.printConfig?.paperSize !== undefined
      ? invoiceFormat
      : existingMaster?.invoiceFormat || invoiceFormat;
    const nextThermalPrinterWidth = body?.barcodeConfig?.labelWidthMm !== undefined
      ? thermalPrinterWidth
      : existingMaster?.thermalPrinterWidth || thermalPrinterWidth;
    const nextBarcodeTagFormat = body?.barcodeConfig?.tagShapePreset !== undefined
      ? barcodeTagFormat
      : existingMaster?.barcodeTagFormat || barcodeTagFormat;

    const [updated, updatedBusiness] = await Promise.all([
      prisma.showroomMasterSettings.upsert({
        where: { businessId: tenantId },
        update: {
          showroomName: nextShowroomName,
          tagline: tagline !== undefined ? tagline || null : undefined,
          addressLine1: nextAddressLine1,
          city: nextCity,
          stateCode: nextStateCode,
          contactPhones: nextPhones,
          email: email !== undefined ? email || null : undefined,
          gstin: nextGstin,
          bisHallmarkLicense: bisLicenseNumber !== undefined ? bisLicenseNumber || null : undefined,
          invoiceFormat: nextInvoiceFormat,
          thermalPrinterWidth: nextThermalPrinterWidth,
          barcodeTagFormat: nextBarcodeTagFormat,
        },
        create: {
          businessId: tenantId,
          showroomName: nextShowroomName,
          tagline: tagline || undefined,
          addressLine1: nextAddressLine1,
          city: nextCity,
          state: "Rajasthan",
          pincode: "302001",
          stateCode: nextStateCode,
          contactPhones: nextPhones,
          email: email || undefined,
          gstin: nextGstin,
          bisHallmarkLicense: bisLicenseNumber || undefined,
          invoiceFormat: nextInvoiceFormat,
          thermalPrinterWidth: nextThermalPrinterWidth,
          barcodeTagFormat: nextBarcodeTagFormat,
        },
      }),
      mergedCustomization
        ? prisma.business.update({
            where: { id: tenantId },
            data: {
              name: businessName || undefined,
              legalEntityName: body?.legalFirmName || businessName || undefined,
              logoUrl: encodeSettingsEnvelope(mergedCustomization),
            },
          })
        : prisma.business.findUnique({ where: { id: tenantId } }),
    ]);

    return apiSuccessResponse(
      {
        settings: mapDbSettings(updated, tenantId, updatedBusiness),
      },
      { requestId }
    );
  } catch (error) {
    return apiErrorResponse(error, requestId, {
      route: "PATCH /api/settings",
      fallbackMessage: "Failed to persist showroom settings.",
    });
  }
}
