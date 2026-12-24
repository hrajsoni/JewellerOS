import crypto from "node:crypto";
import Decimal from "decimal.js";
import { GOLD_PURITY_FACTORS, SILVER_PURITY_FACTORS } from "@/modules/pricing/engine";
import type { GoldPurityKey, SilverPurityKey } from "@/modules/pricing/types";

export class CatalogueShareError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "CATALOGUE_SHARE_ERROR") {
    super(message);
    this.name = "CatalogueShareError";
    this.status = status;
    this.code = code;
  }
}

export function hashPublicToken(rawToken: string): string {
  return crypto.createHash("sha256").update(String(rawToken || "").trim()).digest("hex");
}

export function generateOpaquePublicToken(): { rawToken: string; tokenHash: string; tokenPreview: string } {
  const rawToken = crypto.randomBytes(24).toString("base64url");
  return {
    rawToken,
    tokenHash: hashPublicToken(rawToken),
    tokenPreview: rawToken.slice(0, 10),
  };
}

export async function createShareableCatalogueInTx(
  tx: any,
  input: {
    businessId: string;
    title: string;
    description?: string;
    itemIds: string[];
    showPrices?: boolean;
    showAvailability?: boolean;
    expiresInDays?: number | null;
    createdById?: string | null;
  }
) {
  if (!input.itemIds || input.itemIds.length === 0) {
    throw new CatalogueShareError("Select at least one showroom piece to share.", 400, "VALIDATION_ERROR");
  }

  // Verify every stock item belongs strictly to input.businessId
  const ownedItems = await tx.stockItem.findMany({
    where: { businessId: input.businessId, id: { in: input.itemIds } },
    select: { id: true },
  });
  const ownedSet = new Set(ownedItems.map((s: any) => s.id));
  const foreignOrMissing = input.itemIds.filter((id) => !ownedSet.has(id));
  if (foreignOrMissing.length > 0) {
    throw new CatalogueShareError(
      "Cross-tenant or non-existent stock items cannot be shared.",
      403,
      "FORBIDDEN"
    );
  }

  const { rawToken, tokenHash, tokenPreview } = generateOpaquePublicToken();
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 86400000)
      : null;

  const created = await tx.shareableCatalogue.create({
    data: {
      businessId: input.businessId,
      title: String(input.title).trim().slice(0, 150),
      description: input.description ? String(input.description).trim() : null,
      tokenHash,
      tokenPreview,
      showPrices: input.showPrices !== false,
      showAvailability: input.showAvailability !== false,
      itemIdsJson: input.itemIds,
      expiresAt,
      isRevoked: false,
      createdById: input.createdById || null,
    },
  });

  return { catalogue: created, shareToken: rawToken };
}

export async function revokeShareableCatalogueInTx(
  tx: any,
  input: { businessId: string; catalogueId: string }
) {
  const existing = await tx.shareableCatalogue.findFirst({
    where: { id: input.catalogueId, businessId: input.businessId },
  });
  if (!existing) {
    throw new CatalogueShareError("Shareable catalogue not found.", 404, "NOT_FOUND");
  }
  return tx.shareableCatalogue.update({
    where: { id: existing.id },
    data: { isRevoked: true },
  });
}

function estimateCustomerPrice(item: any, gold24Rate: number | null, silver999Rate: number | null): number | null {
  const net = Number(item.netWeight || 0);
  if (net <= 0) return null;
  const isSilver = String(item.metal || "").toUpperCase() === "SILVER";
  const baseRatePerG = isSilver
    ? silver999Rate
      ? silver999Rate / 1000
      : null
    : gold24Rate
    ? gold24Rate / 10
    : null;
  if (!baseRatePerG) return null;

  const factor = isSilver
    ? (SILVER_PURITY_FACTORS[item.purityKey as SilverPurityKey] || new Decimal(0.925)).toNumber()
    : (GOLD_PURITY_FACTORS[item.purityKey as GoldPurityKey] || new Decimal(0.916)).toNumber();

  const metalVal = net * baseRatePerG * factor;
  const makingVal =
    item.makingType === "PER_GRAM"
      ? net * Number(item.makingValue || 0)
      : item.makingType === "FIXED"
      ? Number(item.makingValue || 0)
      : (metalVal * Number(item.makingValue || 0)) / 100;
  return Math.round((metalVal + makingVal) * 1.03);
}

/**
 * Resolves a public catalogue share token. STRICTLY redacts acquisitionCost, supplier info,
 * margins, and customer data.
 */
export async function resolvePublicCatalogueInTx(tx: any, rawToken: string, now = new Date()) {
  const tokenHash = hashPublicToken(rawToken);
  const catalogue = await tx.shareableCatalogue.findFirst({
    where: { tokenHash },
    include: {
      business: {
        select: { id: true, name: true, city: true, phone: true, address: true },
      },
    },
  });

  if (!catalogue) {
    throw new CatalogueShareError("Catalogue link is invalid or not found.", 404, "NOT_FOUND");
  }
  if (catalogue.isRevoked) {
    throw new CatalogueShareError("This catalogue share link has been revoked by the showroom.", 410, "REVOKED");
  }
  if (catalogue.expiresAt && new Date(catalogue.expiresAt).getTime() <= now.getTime()) {
    throw new CatalogueShareError("This catalogue share link has expired.", 410, "EXPIRED");
  }

  const itemIds = Array.isArray(catalogue.itemIdsJson) ? (catalogue.itemIdsJson as string[]) : [];
  const rawItems =
    itemIds.length > 0
      ? await tx.stockItem.findMany({
          where: { businessId: catalogue.businessId, id: { in: itemIds } },
          select: {
            id: true,
            sku: true,
            title: true,
            metal: true,
            purityKey: true,
            grossWeight: true,
            stoneWeight: true,
            netWeight: true,
            makingType: true,
            makingValue: true,
            status: true,
            huid: true,
            product: { select: { category: true } },
          },
        })
      : [];

  let gold24Rate: number | null = null;
  let silver999Rate: number | null = null;
  if (catalogue.showPrices && tx.metalRate?.findMany) {
    const rates = await tx.metalRate.findMany({
      where: { businessId: catalogue.businessId },
      orderBy: { effectiveAt: "desc" },
      take: 10,
    });
    const g24 = rates.find((r: any) => r.metal === "GOLD" && r.purityKey === "24K");
    const s999 = rates.find((r: any) => r.metal === "SILVER" && r.purityKey === "999");
    gold24Rate = g24 ? Number(g24.sellingRate) : null;
    silver999Rate = s999 ? Number(s999.sellingRate) : null;
  }

  await tx.shareableCatalogue.update({
    where: { id: catalogue.id },
    data: { viewCount: { increment: 1 } },
  });

  // Return strictly sanitized public projection — ZERO cost, supplier, margin, or tenant secrets
  const publicItems = rawItems.map((it: any) => ({
    id: it.id,
    sku: it.sku,
    title: it.title,
    category: it.product?.category || "Jewellery",
    metal: it.metal,
    purityKey: it.purityKey,
    grossWeight: Number(it.grossWeight),
    netWeight: Number(it.netWeight),
    huid: it.huid || null,
    ...(catalogue.showAvailability
      ? {
          availability:
            it.status === "IN_SHOWCASE" || it.status === "IN_VAULT"
              ? "AVAILABLE"
              : it.status === "RESERVED"
              ? "RESERVED"
              : "SOLD_OUT",
        }
      : {}),
    ...(catalogue.showPrices
      ? { estimatedPriceInr: estimateCustomerPrice(it, gold24Rate, silver999Rate) }
      : {}),
  }));

  return {
    catalogue: {
      id: catalogue.id,
      title: catalogue.title,
      description: catalogue.description,
      showPrices: catalogue.showPrices,
      showAvailability: catalogue.showAvailability,
      expiresAt: catalogue.expiresAt,
    },
    showroom: {
      name: catalogue.business?.name || "Showroom",
      city: catalogue.business?.city || "",
      phone: catalogue.business?.phone || "",
      address: catalogue.business?.address || "",
    },
    items: publicItems,
  };
}

export async function submitCatalogueEnquiryInTx(
  tx: any,
  input: {
    rawToken: string;
    stockItemId?: string | null;
    customerName: string;
    customerPhone: string;
    message?: string;
  },
  now = new Date()
) {
  const tokenHash = hashPublicToken(input.rawToken);
  const catalogue = await tx.shareableCatalogue.findFirst({ where: { tokenHash } });
  if (!catalogue || catalogue.isRevoked) {
    throw new CatalogueShareError("Catalogue link is invalid or revoked.", 410, "REVOKED");
  }
  if (catalogue.expiresAt && new Date(catalogue.expiresAt).getTime() <= now.getTime()) {
    throw new CatalogueShareError("Catalogue link has expired.", 410, "EXPIRED");
  }

  return tx.catalogueEnquiry.create({
    data: {
      businessId: catalogue.businessId,
      catalogueId: catalogue.id,
      stockItemId: input.stockItemId || null,
      customerName: String(input.customerName).trim().slice(0, 100),
      customerPhone: String(input.customerPhone).trim().slice(0, 20),
      message: input.message ? String(input.message).trim().slice(0, 500) : null,
      status: "NEW",
    },
  });
}
