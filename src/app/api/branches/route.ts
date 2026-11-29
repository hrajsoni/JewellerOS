import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireMerchantBusinessId } from "@/lib/authSessionHelper";
import { checkUsageLimit } from "@/lib/entitlements/service";

export async function GET(request: Request) {
  try {
    const businessId = await requireMerchantBusinessId(request);
    const branches = await prisma.branch.findMany({
      where: { businessId },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json({ success: true, branches });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to fetch showroom branches." },
      { status: 401 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const businessId = await requireMerchantBusinessId(request, body);
    const { name, code, phone, address, isMainVault = false } = body;

    if (!name || !code) {
      return NextResponse.json({ error: "Branch name and unique code are required." }, { status: 400 });
    }

    const branch = await prisma.$transaction(async (tx) => {
      // 1. Concurrency Lock: Serializes concurrent branch creation requests
      await tx.$executeRaw`SELECT id FROM businesses WHERE id = ${businessId} FOR UPDATE`;

      // 2. Transactional Quota Check
      const branchQuota = await checkUsageLimit(businessId, "limit.branches", 1, tx);
      if (!branchQuota.allowed) {
        throw new Error(branchQuota.reason || "Branch allowance reached for your plan tier.");
      }

      return await tx.branch.create({
        data: {
          businessId,
          name: String(name).trim(),
          code: String(code).trim().toUpperCase(),
          phone: phone ? String(phone).trim() : "",
          address: address ? String(address).trim() : "",
          isMainVault: Boolean(isMainVault),
        },
      });
    });

    return NextResponse.json({ success: true, branch }, { status: 201 });
  } catch (error: any) {
    const status = error?.message?.includes("allowance reached") ? 403 : 400;
    return NextResponse.json(
      { error: error?.message || "Failed to create branch." },
      { status }
    );
  }
}
