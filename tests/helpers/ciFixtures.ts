import { PrismaClient, RoleType, SubscriptionStatus, BillingInterval } from "@prisma/client";
import bcrypt from "bcryptjs";
import { seedSaasPlatform } from "../../src/lib/seedPlans";
import { seedDefaultAccountsForBusiness } from "../../src/lib/prismaBusinessHelper";
import {
  resolveIsolatedTestDatabaseUrl,
  verifyLiveTestDatabaseIdentity,
} from "./testDbGuard";

let _fixturesPromise: Promise<void> | null = null;

/**
 * Deterministic, idempotent CI/Test fixture seeder guarded by `testDbGuard`.
 * Refuses to write unless TEST_DATABASE_URL / QA_DATABASE_URL and
 * TEST_EXPECTED_DB_NAME / QA_EXPECTED_DB_NAME are explicitly configured and
 * confirmed via SELECT current_database().
 */
export async function ensureCiFixtures(): Promise<void> {
  if (_fixturesPromise) return _fixturesPromise;
  _fixturesPromise = (async () => {
    const guardOpts = {
      allowSharedWithAppEnv: process.env.JEWELBILL_INTEGRATION_VERIFIED === "1",
    };
    const resolved = resolveIsolatedTestDatabaseUrl(guardOpts);
    // Point application-level prisma helper at the verified isolated test DB only AFTER guard passes
    process.env.DATABASE_URL = resolved.databaseUrl;

    const testPrisma = new PrismaClient({
      datasources: { db: { url: resolved.databaseUrl } },
    });

    try {
      await verifyLiveTestDatabaseIdentity(testPrisma, guardOpts);
      await seedSaasPlatform(testPrisma);

      const biz = await testPrisma.business.upsert({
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

      await testPrisma.branch.upsert({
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

      const existingOwner = await testPrisma.user.findFirst({
        where: { businessId: biz.id, role: RoleType.OWNER },
      });
      if (!existingOwner) {
        const pinHash = await bcrypt.hash("1234", 8);
        await testPrisma.user.create({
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

      await seedDefaultAccountsForBusiness(testPrisma as any, biz.id);

      const growthPlan = await testPrisma.plan.findUnique({ where: { slug: "growth" } });
      if (growthPlan) {
        const existingSub = await testPrisma.businessSubscription.findFirst({
          where: { businessId: biz.id },
        });
        if (!existingSub) {
          const now = new Date();
          const nextMonth = new Date(now);
          nextMonth.setMonth(nextMonth.getMonth() + 1);
          await testPrisma.businessSubscription.create({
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
    } finally {
      await testPrisma.$disconnect();
    }
  })();
  return _fixturesPromise;
}

/**
 * Deletes only verified namespaced test businesses/records inside an isolated test DB.
 */
export async function cleanupCiTestBusinesses(
  prismaClient: PrismaClient,
  businessIdPrefix = "ci-test-"
): Promise<number> {
  if (!businessIdPrefix || businessIdPrefix.length < 4) {
    throw new Error("SAFETY ABORT: Cleanup prefix must be at least 4 characters.");
  }
  await verifyLiveTestDatabaseIdentity(prismaClient);
  const res = await prismaClient.business.deleteMany({
    where: { id: { startsWith: businessIdPrefix } },
  });
  return res.count;
}
