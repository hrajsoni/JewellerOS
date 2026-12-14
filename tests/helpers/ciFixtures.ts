import prisma from "../../src/lib/prisma";
import { seedSaasPlatform } from "../../src/lib/seedPlans";
import { seedDefaultAccountsForBusiness } from "../../src/lib/prismaBusinessHelper";
import { RoleType, SubscriptionStatus, BillingInterval } from "@prisma/client";
import bcrypt from "bcryptjs";

let _fixturesPromise: Promise<void> | null = null;

/**
 * Deterministic, idempotent CI/Test fixture seeder so unit & integration tests
 * run cleanly against an empty ephemeral PostgreSQL database without relying on
 * pre-existing developer Neon state.
 */
export async function ensureCiFixtures(): Promise<void> {
  if (_fixturesPromise) return _fixturesPromise;
  _fixturesPromise = (async () => {
    await seedSaasPlatform(prisma);

    const biz = await prisma.business.upsert({
      where: { id: "tenant-sandhya-jaipur" },
      update: {},
      create: {
        id: "tenant-sandhya-jaipur",
        name: "Sandhya Jewellers",
        legalEntityName: "Sandhya Jewellers Private Limited",
        gstin: "08AAAAJ1234F1Z8",
        phone: "+91 94140 12345",
        email: "sandhya.jewellers.jpr@gmail.com",
        address: "142 Sarafa Bazar, M.I. Road",
        city: "Jaipur",
        state: "Rajasthan",
        pincode: "302001",
        currency: "INR",
      },
    });

    await prisma.branch.upsert({
      where: { businessId_code: { businessId: biz.id, code: "MAIN-01" } },
      update: {},
      create: {
        businessId: biz.id,
        name: "Main Flagship Showroom",
        code: "MAIN-01",
        phone: "+91 94140 12345",
        address: "142 Sarafa Bazar, Jaipur",
        isMainVault: true,
      },
    });

    const existingOwner = await prisma.user.findFirst({
      where: { businessId: biz.id, role: RoleType.OWNER },
    });
    if (!existingOwner) {
      const pinHash = await bcrypt.hash("1234", 8);
      await prisma.user.create({
        data: {
          businessId: biz.id,
          fullName: "Sandhya Soni",
          email: "owner@sandhya-ci.local",
          phone: "+91 94140 12345",
          passwordHash: pinHash,
          role: RoleType.OWNER,
          isActive: true,
        },
      });
    }

    await seedDefaultAccountsForBusiness(prisma as any, biz.id);

    const growthPlan = await prisma.plan.findUnique({ where: { slug: "growth" } });
    if (growthPlan) {
      const existingSub = await prisma.businessSubscription.findFirst({
        where: { businessId: biz.id },
      });
      if (!existingSub) {
        const now = new Date();
        const nextMonth = new Date(now);
        nextMonth.setMonth(nextMonth.getMonth() + 1);
        await prisma.businessSubscription.create({
          data: {
            businessId: biz.id,
            planId: growthPlan.id,
            status: SubscriptionStatus.ACTIVE,
            billingInterval: BillingInterval.MONTHLY,
            agreedPrice: growthPlan.monthlyPrice,
            currentPeriodStart: now,
            currentPeriodEnd: nextMonth,
          },
        });
      }
    }
  })();
  return _fixturesPromise;
}
