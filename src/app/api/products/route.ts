import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { MetalType, MakingType, Prisma } from "@prisma/client";
import { requirePermission, authErrorResponse } from "@/lib/authSessionHelper";
import { checkFeatureAccess } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    // PermissionKey has MANAGE_INVENTORY (no separate VIEW_INVENTORY permission is defined).
    const session = await requirePermission(request, "MANAGE_INVENTORY");
    const businessId = session.businessId;

    const products = await prisma.product.findMany({
      where: { businessId },
      include: {
        variants: {
          include: {
            stockItems: {
              select: { id: true, status: true, grossWeight: true },
            },
          },
        },
        mediaAssets: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    const mapped = products.map((p) => {
      const totalStock = p.variants.reduce(
        (sum, v) => sum + v.stockItems.filter((s) => s.status === "IN_SHOWCASE" || s.status === "IN_VAULT").length,
        0
      );
      return {
        id: p.id,
        businessId: p.businessId,
        productCode: p.productCode || "",
        name: p.name,
        category: p.category,
        subCategory: p.subCategory,
        metal: p.metal,
        defaultPurity: p.defaultPurity,
        hsnCode: p.hsnCode,
        standardMaking: p.standardMaking ? Number(p.standardMaking) : 0,
        makingType: p.makingType,
        imageUrl: p.imageUrl,
        attributes: p.attributes || {},
        variants: p.variants.map((v) => ({
          id: v.id,
          productId: v.productId,
          sku: v.sku,
          variantName: v.variantName,
          referenceWeight: v.referenceWeight ? Number(v.referenceWeight) : null,
          masterBarcode: v.masterBarcode,
          attributes: v.attributes || {},
          isSerialized: v.isSerialized,
          stockCount: v.stockItems.length,
          createdAt: v.createdAt.toISOString(),
        })),
        mediaAssets: p.mediaAssets,
        totalStockCount: totalStock,
        createdAt: p.createdAt.toISOString(),
      };
    });

    return NextResponse.json({ success: true, products: mapped });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to fetch product catalogue.", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const session = await requirePermission(request, "MANAGE_INVENTORY", body);
    const businessId = session.businessId;

    const access = await checkFeatureAccess(businessId, "module.inventory");
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.reason || "Catalogue & inventory module disabled for your plan status." },
        { status: 403 }
      );
    }

    const {
      productCode,
      name,
      category,
      subCategory,
      metal = "GOLD",
      defaultPurity = "22K",
      description,
      hsnCode = "7113",
      standardMaking = 0,
      makingType = "PERCENTAGE",
      imageUrl,
      attributes,
      variants = [],
    } = body;

    if (!name || !category) {
      return NextResponse.json(
        { error: "Missing required fields: name and category are required." },
        { status: 400 }
      );
    }

    const metalEnum =
      String(metal).toUpperCase() === "SILVER"
        ? MetalType.SILVER
        : String(metal).toUpperCase() === "PLATINUM"
        ? MetalType.PLATINUM
        : MetalType.GOLD;

    const makingEnum =
      String(makingType).toUpperCase() === "FIXED"
        ? MakingType.FIXED
        : String(makingType).toUpperCase() === "PER_GRAM"
        ? MakingType.PER_GRAM
        : MakingType.PERCENTAGE;

    const product = await prisma.product.create({
      data: {
        businessId,
        productCode: productCode ? String(productCode).toUpperCase() : null,
        name: String(name).trim(),
        category: String(category).trim(),
        subCategory: subCategory ? String(subCategory).trim() : null,
        metal: metalEnum,
        defaultPurity: String(defaultPurity).trim(),
        description: description ? String(description).trim() : null,
        hsnCode: String(hsnCode).trim(),
        standardMaking: new Prisma.Decimal(standardMaking),
        makingType: makingEnum,
        imageUrl: imageUrl || null,
        attributes: attributes || {},
        variants: {
          create: variants.map((v: any) => ({
            sku: String(v.sku).toUpperCase(),
            variantName: String(v.variantName || v.name).trim(),
            referenceWeight: v.referenceWeight ? new Prisma.Decimal(v.referenceWeight) : null,
            masterBarcode: v.masterBarcode ? String(v.masterBarcode).trim() : null,
            attributes: v.attributes || {},
            isSerialized: v.isSerialized ?? true,
          })),
        },
      },
      include: {
        variants: true,
      },
    });

    return NextResponse.json({ success: true, product }, { status: 201 });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    return NextResponse.json(
      { error: "Failed to create product design.", details: String(error) },
      { status: 500 }
    );
  }
}
