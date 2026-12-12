import { Prisma, PrismaClient, SubscriptionStatus, BillingInterval } from "@prisma/client";
import prisma from "@/lib/prisma";
import { FeatureAccessResult, ResourceLimitResult, BusinessEntitlementSummary } from "./types";
import { validatePromoCode, redeemPromoCode } from "@/lib/promo/service";
import { executeAndPropagateEvent } from "@/lib/events/propagationEngine";

/**
 * Retrieves the current active or trialing subscription for a business.
 */
export async function getBusinessSubscription(
  businessId: string,
  dbClient: Prisma.TransactionClient | PrismaClient = prisma
) {
  const sub = await dbClient.businessSubscription.findFirst({
    where: { businessId },
    include: {
      plan: {
        include: { entitlements: true },
      },
      addons: true,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!sub) {
    // If no subscription exists, auto-provision a standard 30-day evaluation trial
    const trialPlan = await dbClient.plan.findUnique({
      where: { slug: "trial" },
      include: { entitlements: true },
    });
    if (trialPlan) {
      const now = new Date();
      const trialDays = Math.max(30, trialPlan.trialDays || 30);
      const trialEndsAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
      try {
        const newSub = await dbClient.businessSubscription.create({
          data: {
            businessId,
            planId: trialPlan.id,
            status: SubscriptionStatus.TRIALING,
            trialEndsAt,
            currentPeriodStart: now,
            currentPeriodEnd: trialEndsAt,
            agreedPrice: trialPlan.monthlyPrice,
            notes: "Automatic 30-day evaluation trial initialized",
          },
          include: {
            plan: { include: { entitlements: true } },
            addons: true,
          },
        });
        return newSub;
      } catch {
        return await dbClient.businessSubscription.findFirst({
          where: { businessId },
          include: { plan: { include: { entitlements: true } }, addons: true },
        });
      }
    }
    return null;
  }

  // Auto-evaluate trial expiration and persist to database
  const now = new Date();
  if (sub.status === SubscriptionStatus.TRIALING && sub.trialEndsAt && now > sub.trialEndsAt) {
    try {
      await dbClient.businessSubscription.update({
        where: { id: sub.id },
        data: { status: SubscriptionStatus.EXPIRED },
      });
    } catch {}
    return {
      ...sub,
      status: SubscriptionStatus.EXPIRED,
      isExpiredTrial: true,
    };
  }

  return sub;
}

/**
 * Checks whether a business is entitled to use a specific feature module.
 * Strict Precedence:
 * 1. Account Suspension (Absolute - cannot be bypassed by overrides)
 * 2. Subscription Expiry (Blocks feature mutations)
 * 3. Administrative Overrides (Custom merchant allowances)
 * 4. Plan Entitlements (Base tier capabilities)
 */
export async function checkFeatureAccess(
  businessId: string,
  featureKey: string,
  dbClient: Prisma.TransactionClient | PrismaClient = prisma
): Promise<FeatureAccessResult> {
  // 1. Fetch Subscription and Plan FIRST
  const sub = await getBusinessSubscription(businessId, dbClient);

  if (!sub) {
    return {
      allowed: false,
      featureKey,
      reason: "No active subscription found for this business. Please choose a plan.",
    };
  }

  // Suspension is absolute - no override or plan can bypass platform suspension
  if (sub.status === SubscriptionStatus.SUSPENDED) {
    return {
      allowed: false,
      featureKey,
      reason: "Showroom account is currently suspended. Please contact JewelBill Support.",
      subscriptionStatus: sub.status,
    };
  }

  // Expired / Cancelled subscriptions enter read-only mode for mutations
  if (sub.status === SubscriptionStatus.EXPIRED || sub.status === SubscriptionStatus.CANCELLED) {
    return {
      allowed: false,
      featureKey,
      reason: "Subscription has expired. Historical records remain accessible in read-only mode.",
      subscriptionStatus: sub.status,
    };
  }

  // 2. Check direct merchant override (applies only to non-suspended accounts)
  const now = new Date();
  const override = await dbClient.entitlementOverride.findFirst({
    where: {
      businessId,
      featureKey,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: { createdAt: "desc" },
  });

  if (override && override.enabled !== null) {
    if (!override.enabled) {
      return {
        allowed: false,
        featureKey,
        reason: `Feature access restricted by platform administration: ${override.reason}`,
      };
    }
    return { allowed: true, featureKey, subscriptionStatus: sub.status };
  }

  // 3. Check Plan Entitlement
  const ent = sub.plan.entitlements.find((e) => e.featureKey === featureKey);

  if (!ent || !ent.enabled) {
    return {
      allowed: false,
      featureKey,
      reason: `Feature '${featureKey}' is not included in the ${sub.plan.name} plan. Upgrade to unlock.`,
      requiredPlan: "Growth",
      subscriptionStatus: sub.status,
    };
  }

  return { allowed: true, featureKey, subscriptionStatus: sub.status };
}

/**
 * Checks whether a business can consume an additional unit of a metered resource.
 */
export async function checkUsageLimit(
  businessId: string,
  metricKey: string,
  requestedDelta = 1,
  dbClient: Prisma.TransactionClient | PrismaClient = prisma
): Promise<ResourceLimitResult> {
  const now = new Date();

  // 1. Check override limit
  const override = await dbClient.entitlementOverride.findFirst({
    where: {
      businessId,
      featureKey: metricKey,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: { createdAt: "desc" },
  });

  const sub = await getBusinessSubscription(businessId, dbClient);
  const planEnt = sub?.plan.entitlements.find((e) => e.featureKey === metricKey);

  let limit = override?.limitValue ?? planEnt?.limitValue ?? 0;
  const unit = planEnt?.unit || "units";

  if (sub?.status === SubscriptionStatus.SUSPENDED) {
    return {
      allowed: false,
      metricKey,
      current: 0,
      limit: 0,
      remaining: 0,
      unit,
      reason: "Showroom account is suspended. Resource creation blocked.",
    };
  }

  if (sub?.status === SubscriptionStatus.EXPIRED || sub?.status === SubscriptionStatus.CANCELLED) {
    return {
      allowed: false,
      metricKey,
      current: 0,
      limit: 0,
      remaining: 0,
      unit,
      reason: "Subscription has expired or been cancelled. Resource creation blocked.",
    };
  }

  // Add applicable add-ons (e.g. EXTRA_STAFF, EXTRA_BRANCH)
  if (sub?.addons) {
    for (const addon of sub.addons) {
      if (metricKey === "limit.staff_seats" && addon.addonType === "EXTRA_STAFF") {
        limit += addon.quantity;
      } else if (metricKey === "limit.branches" && addon.addonType === "EXTRA_BRANCH") {
        limit += addon.quantity;
      } else if (metricKey === "limit.storage_mb" && addon.addonType === "EXTRA_STORAGE") {
        limit += addon.quantity * 1024; // GB to MB
      }
    }
  }

  // 2. Query Current Real-time Consumption from Database
  let current = 0;
  switch (metricKey) {
    case "limit.staff_seats": {
      const [userCount, staffCount] = await Promise.all([
        dbClient.user.count({ where: { businessId, isActive: true } }),
        dbClient.staffMember.count({ where: { businessId, status: "active" } }),
      ]);
      current = Math.max(userCount, staffCount);
      break;
    }

    case "limit.branches":
      current = await dbClient.branch.count({
        where: { businessId },
      });
      break;

    case "limit.stock_items":
      current = await dbClient.stockItem.count({
        where: { businessId, status: { not: "SOLD" } },
      });
      break;

    case "limit.storage_mb": {
      const agg = await dbClient.mediaAsset.aggregate({
        where: { businessId },
        _sum: { fileSize: true },
      });
      current = Math.ceil(Number(agg._sum.fileSize || 0) / (1024 * 1024));
      break;
    }

    case "limit.monthly_invoices": {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      current = await dbClient.invoice.count({
        where: { businessId, createdAt: { gte: startOfMonth } },
      });
      break;
    }

    default:
      current = 0;
  }

  const remaining = Math.max(0, limit - current);
  const allowed = current + requestedDelta <= limit;

  return {
    allowed,
    metricKey,
    current,
    limit,
    remaining,
    unit,
    reason: allowed
      ? undefined
      : `Allowance limit reached (${current}/${limit} ${unit}). Please upgrade your plan or purchase an add-on.`,
  };
}

/**
 * Returns a comprehensive entitlement summary snapshot for merchant UI and admin dashboards.
 */
export async function getBusinessEntitlementSummary(
  businessId: string,
  dbClient: Prisma.TransactionClient | PrismaClient = prisma
): Promise<BusinessEntitlementSummary> {
  const [biz, sub, activeOverrides] = await Promise.all([
    dbClient.business.findUnique({
      where: { id: businessId },
      select: { id: true, name: true },
    }),
    getBusinessSubscription(businessId, dbClient),
    dbClient.entitlementOverride.findMany({
      where: {
        businessId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const now = new Date();
  let daysRemaining = 0;
  if (sub?.status === SubscriptionStatus.TRIALING && sub.trialEndsAt) {
    daysRemaining = Math.max(
      0,
      Math.ceil((new Date(sub.trialEndsAt).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    );
  } else if (sub?.currentPeriodEnd) {
    daysRemaining = Math.max(
      0,
      Math.ceil((new Date(sub.currentPeriodEnd).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    );
  }

  // Evaluate common features in memory from fetched sub + activeOverrides (0 extra DB roundtrips)
  const commonFeatures = [
    "module.pos",
    "module.inventory",
    "module.barcode",
    "module.metal_rates",
    "module.accounts",
    "module.customers",
    "module.girvi",
    "module.karigar",
    "module.consignment",
    "module.wholesale",
    "module.advanced_reports",
    "module.multi_branch",
  ];

  const isSubBlocked =
    !sub ||
    sub.status === SubscriptionStatus.SUSPENDED ||
    sub.status === SubscriptionStatus.EXPIRED ||
    sub.status === SubscriptionStatus.CANCELLED;

  const overrideMap = new Map<string, typeof activeOverrides[number]>();
  for (const ov of activeOverrides) {
    if (!overrideMap.has(ov.featureKey)) {
      overrideMap.set(ov.featureKey, ov);
    }
  }

  const entMap = new Map<string, { enabled: boolean; limitValue: number | null; unit: string | null }>();
  if (sub?.plan?.entitlements) {
    for (const ent of sub.plan.entitlements) {
      entMap.set(ent.featureKey, ent);
    }
  }

  const features: Record<string, boolean> = {};
  for (const f of commonFeatures) {
    if (isSubBlocked) {
      features[f] = false;
      continue;
    }
    const ov = overrideMap.get(f);
    if (ov && ov.enabled !== null) {
      features[f] = Boolean(ov.enabled);
      continue;
    }
    const ent = entMap.get(f);
    features[f] = Boolean(ent?.enabled);
  }

  // Evaluate all 5 usage counts concurrently in a single parallel batch
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const [userCount, staffCount, branchesCount, stockCount, storageAgg, monthlyInvoicesCount] =
    await Promise.all([
      dbClient.user.count({ where: { businessId, isActive: true } }),
      dbClient.staffMember.count({ where: { businessId, status: "active" } }),
      dbClient.branch.count({ where: { businessId } }),
      dbClient.stockItem.count({ where: { businessId, status: { not: "SOLD" } } }),
      dbClient.mediaAsset.aggregate({ where: { businessId }, _sum: { fileSize: true } }),
      dbClient.invoice.count({ where: { businessId, createdAt: { gte: startOfMonth } } }),
    ]);

  const currentMap: Record<string, number> = {
    "limit.staff_seats": Math.max(userCount, staffCount),
    "limit.branches": branchesCount,
    "limit.stock_items": stockCount,
    "limit.storage_mb": Math.ceil(Number(storageAgg._sum.fileSize || 0) / (1024 * 1024)),
    "limit.monthly_invoices": monthlyInvoicesCount,
  };

  const commonLimits = [
    "limit.staff_seats",
    "limit.branches",
    "limit.stock_items",
    "limit.storage_mb",
    "limit.monthly_invoices",
  ];

  const limits: BusinessEntitlementSummary["limits"] = {};
  for (const m of commonLimits) {
    const planEnt = entMap.get(m);
    const ov = overrideMap.get(m);
    let limit = isSubBlocked ? 0 : (ov?.limitValue ?? planEnt?.limitValue ?? 0);
    if (!isSubBlocked && sub?.addons) {
      for (const addon of sub.addons) {
        if (m === "limit.staff_seats" && addon.addonType === "EXTRA_STAFF") limit += addon.quantity;
        else if (m === "limit.branches" && addon.addonType === "EXTRA_BRANCH") limit += addon.quantity;
        else if (m === "limit.storage_mb" && addon.addonType === "EXTRA_STORAGE") limit += addon.quantity * 1024;
      }
    }
    const unit = planEnt?.unit || "units";
    const current = isSubBlocked ? 0 : (currentMap[m] ?? 0);
    const remaining = Math.max(0, limit - current);
    const percentage = limit > 0 ? Math.min(100, Math.round((current / limit) * 100)) : 0;
    limits[m] = { current, limit, remaining, unit, percentage };
  }

  const overridesCount = activeOverrides.length;

  return {
    businessId,
    businessName: biz?.name || "Jewellery Showroom",
    subscription: sub
      ? {
          id: sub.id,
          status: sub.status,
          billingInterval: sub.billingInterval,
          planName: sub.plan.name,
          planSlug: sub.plan.slug,
          trialEndsAt: sub.trialEndsAt?.toISOString() || null,
          currentPeriodEnd: sub.currentPeriodEnd?.toISOString() || null,
          isTrial: sub.status === SubscriptionStatus.TRIALING,
          daysRemaining,
        }
      : null,
    features,
    limits,
    overridesCount,
  };
}

/**
 * Atomically upgrades a business subscription with promo code validation,
 * payment recording, and cross-system propagation.
 */
export async function applyPlanUpgrade(params: {
  businessId: string;
  targetPlanSlugOrId: string;
  billingInterval?: BillingInterval;
  promoCode?: string;
  paymentMethod?: string;
  referenceNumber?: string;
  actorType?: "MERCHANT" | "PLATFORM_ADMIN" | "WEBHOOK";
  actorId?: string;
}) {
  const {
    businessId,
    targetPlanSlugOrId,
    billingInterval = BillingInterval.MONTHLY,
    promoCode,
    paymentMethod = "UPI",
    referenceNumber,
    actorType = "MERCHANT",
    actorId,
  } = params;

  return await prisma.$transaction(async (tx) => {
    // 1. Fetch target Plan
    const plan = await tx.plan.findFirst({
      where: {
        OR: [{ id: targetPlanSlugOrId }, { slug: targetPlanSlugOrId }],
      },
    });

    if (!plan) {
      throw new Error("Target plan does not exist.");
    }

    // 2. Determine Base Price
    let basePrice = Number(plan.monthlyPrice);
    if (billingInterval === BillingInterval.YEARLY && plan.yearlyPrice) {
      basePrice = Number(plan.yearlyPrice);
    } else if (billingInterval === BillingInterval.QUARTERLY && plan.quarterlyPrice) {
      basePrice = Number(plan.quarterlyPrice);
    }

    // 3. Validate Promo Code if provided
    let discountAmount = 0;
    let promoRecordId: string | undefined = undefined;

    if (promoCode && promoCode.trim()) {
      const validation = await validatePromoCode(promoCode, plan.slug, basePrice, tx);
      if (!validation.valid) {
        throw new Error(validation.error || "Invalid promo code.");
      }
      discountAmount = validation.discountAmount || 0;
      promoRecordId = validation.promoCodeId;
      if (promoRecordId) {
        await redeemPromoCode(promoRecordId, tx);
      }
    }

    const netAmount = Math.max(0, basePrice - discountAmount);

    // 4. Find or Create Business Subscription
    const currentSub = await tx.businessSubscription.findFirst({
      where: { businessId },
      orderBy: { createdAt: "desc" },
    });

    const now = new Date();
    const periodEnd = new Date(now);
    if (billingInterval === BillingInterval.YEARLY) {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else if (billingInterval === BillingInterval.QUARTERLY) {
      periodEnd.setMonth(periodEnd.getMonth() + 3);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    const previousPlanId = currentSub?.planId || null;
    const previousSubId = currentSub?.id || null;

    if (currentSub) {
      // Full Contract History Preservation: Mark previous subscription SUPERSEDED
      await tx.businessSubscription.update({
        where: { id: currentSub.id },
        data: {
          status: SubscriptionStatus.SUPERSEDED,
          cancelledAt: now,
          notes: `Superseded by transition to ${plan.name} (${billingInterval}) on ${now.toISOString()}`,
        },
      });
    }

    // Create fresh active subscription record
    const activeSub = await tx.businessSubscription.create({
      data: {
        businessId,
        planId: plan.id,
        status: SubscriptionStatus.ACTIVE,
        billingInterval,
        agreedPrice: new Prisma.Decimal(netAmount),
        startedAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        notes: `Contract for ${plan.name} (${billingInterval})${promoCode ? ` with promo ${promoCode}` : ""}`,
      },
    });

    // 5. Generate Formal Subscription Invoice / Payment Receipt
    const invoiceNumber = `JB-INV-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const payment = await tx.subscriptionPayment.create({
      data: {
        subscriptionId: activeSub.id,
        invoiceNumber,
        amount: new Prisma.Decimal(basePrice),
        discountAmount: new Prisma.Decimal(discountAmount),
        netPaid: new Prisma.Decimal(netAmount),
        currency: "INR",
        paymentMethod,
        gatewayPaymentId: referenceNumber || `TXN_${Date.now()}`,
        status: "COMPLETED",
        paidAt: now,
        promoCodeId: promoRecordId || null,
        notes: `Plan: ${plan.name} · Interval: ${billingInterval}`,
      },
    });

    // 6. Cross-System Propagation via Event Engine
    await executeAndPropagateEvent(
      {
        eventType: "PLAN_UPGRADED",
        businessId,
        aggregateType: "Subscription",
        aggregateId: activeSub.id,
        idempotencyKey: `upgrade_${activeSub.id}_${now.getTime()}`,
        payload: {
          previousPlanId,
          previousSubscriptionId: previousSubId,
          newPlanId: plan.id,
          newPlanName: plan.name,
          paymentId: payment.id,
          invoiceNumber: payment.invoiceNumber,
          amount: netAmount,
          currency: "INR",
          actorType,
          actorId,
          billingInterval,
        },
      },
      tx
    );

    return {
      success: true,
      subscription: activeSub,
      payment,
      netAmount,
      invoiceNumber,
      planName: plan.name,
    };
  }, { maxWait: 15000, timeout: 30000 });
}
