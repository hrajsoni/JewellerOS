import crypto from "node:crypto";
import { Prisma, PrismaClient, SubscriptionStatus, BillingInterval } from "@prisma/client";
import prisma from "@/lib/prisma";
import { FeatureAccessResult, ResourceLimitResult, BusinessEntitlementSummary } from "./types";
import { validatePromoCode, redeemPromoCode } from "@/lib/promo/service";
import { executeAndPropagateEvent } from "@/lib/events/propagationEngine";
import { computeSaasGstTotals, generateNextSaasInvoiceNumberInTx } from "@/lib/payments/gatewayService";
import { assertFeatureKeyLaunchFlag } from "@/lib/featureFlags";

const GRACE_PERIOD_DAYS = 7;
const OFFLINE_LEASE_MAX_DAYS = 7;

export const HARD_BLOCKED_SUBSCRIPTION_STATUSES = new Set<SubscriptionStatus>([
  SubscriptionStatus.SUSPENDED,
  SubscriptionStatus.EXPIRED,
  SubscriptionStatus.CANCELLED,
  SubscriptionStatus.PAUSED,
  SubscriptionStatus.SUPERSEDED,
  SubscriptionStatus.PENDING_PAYMENT,
]);

export function isSubscriptionStatusBlocked(status?: SubscriptionStatus | string | null): boolean {
  if (!status) return true;
  return HARD_BLOCKED_SUBSCRIPTION_STATUSES.has(status as SubscriptionStatus);
}

export function resolveSubscriptionEntitlements(sub: {
  entitlementsSnapshot?: any;
  plan?: { entitlements?: Array<{ featureKey: string; enabled: boolean; limitValue: number | null; unit: string | null }> } | null;
} | null | undefined): Array<{ featureKey: string; enabled: boolean; limitValue: number | null; unit: string | null }> {
  const snap = sub?.entitlementsSnapshot;
  if (Array.isArray(snap) && snap.length > 0) {
    return snap.map((e: any) => ({
      featureKey: String(e.featureKey),
      enabled: Boolean(e.enabled),
      limitValue: e.limitValue !== undefined && e.limitValue !== null ? Number(e.limitValue) : null,
      unit: e.unit ? String(e.unit) : null,
    }));
  }
  return sub?.plan?.entitlements || [];
}

export async function snapshotPlanVersionForTx(
  dbClient: Prisma.TransactionClient | PrismaClient,
  planId: string
): Promise<{
  planVersionId: string | null;
  entitlementsSnapshot: Array<{ featureKey: string; enabled: boolean; limitValue: number | null; unit: string | null }>;
}> {
  const plan = await dbClient.plan.findUnique({
    where: { id: planId },
    include: { entitlements: true },
  });
  const ents = (plan?.entitlements || []).map((e) => ({
    featureKey: e.featureKey,
    enabled: Boolean(e.enabled),
    limitValue: e.limitValue !== null && e.limitValue !== undefined ? Number(e.limitValue) : null,
    unit: e.unit || null,
  }));
  let planVersionId: string | null = null;
  try {
    const existingVer = await (dbClient as any).planVersion?.findFirst?.({
      where: { planId },
      orderBy: { version: "desc" },
    });
    if (existingVer?.id) {
      planVersionId = existingVer.id;
    } else if (plan && (dbClient as any).planVersion?.create) {
      const createdVer = await (dbClient as any).planVersion.create({
        data: {
          planId: plan.id,
          version: 1,
          name: plan.name,
          monthlyPrice: plan.monthlyPrice,
          quarterlyPrice: plan.quarterlyPrice,
          yearlyPrice: plan.yearlyPrice,
          entitlementsJson: ents,
        },
      });
      planVersionId = createdVer.id;
    }
  } catch {}
  return { planVersionId, entitlementsSnapshot: ents };
}

const DEV_ED25519_KEY_ID = "jb-lease-dev-v1";
const DEV_ED25519_RAW_PUBLIC_B64 = "jrPjwkYKxPubsL1841+73fl8I1jUcERM/73UtGd+aJo=";
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_ED25519_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function normalizePrivateKeyInput(raw: string): crypto.KeyObject {
  const trimmed = raw.trim().replace(/\\n/g, "\n");
  if (trimmed.includes("BEGIN PRIVATE KEY")) {
    return crypto.createPrivateKey({ key: trimmed, format: "pem" });
  }
  const der = Buffer.from(trimmed, "base64");
  if (der.length === 32) {
    return crypto.createPrivateKey({
      key: Buffer.concat([PKCS8_ED25519_PREFIX, der]),
      format: "der",
      type: "pkcs8",
    });
  }
  return crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

function normalizePublicKeyInput(raw: string): crypto.KeyObject {
  const trimmed = raw.trim().replace(/\\n/g, "\n");
  if (trimmed.includes("BEGIN PUBLIC KEY")) {
    return crypto.createPublicKey({ key: trimmed, format: "pem" });
  }
  const b64 = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  const derOrRaw = Buffer.from(b64, "base64");
  if (derOrRaw.length === 32) {
    return crypto.createPublicKey({
      key: Buffer.concat([SPKI_ED25519_PREFIX, derOrRaw]),
      format: "der",
      type: "spki",
    });
  }
  return crypto.createPublicKey({ key: derOrRaw, format: "der", type: "spki" });
}

function resolveEd25519SigningKey(params?: {
  privateKeyPem?: string;
  keyId?: string;
}): { keyId: string; privateKey: crypto.KeyObject } | null {
  if (params?.privateKeyPem?.trim()) {
    return {
      keyId: params.keyId?.trim() || process.env.OFFLINE_LEASE_KEY_ID?.trim() || "jb-lease-ed25519-v1",
      privateKey: normalizePrivateKeyInput(params.privateKeyPem),
    };
  }

  const envKey = process.env.OFFLINE_LEASE_PRIVATE_KEY?.trim();
  if (envKey) {
    return {
      keyId: params?.keyId?.trim() || process.env.OFFLINE_LEASE_KEY_ID?.trim() || "jb-lease-ed25519-v1",
      privateKey: normalizePrivateKeyInput(envKey),
    };
  }

  // Never fall back to a deterministic dev signing key in production.
  if (process.env.NODE_ENV === "production") {
    console.warn("[Entitlements] OFFLINE_LEASE_PRIVATE_KEY is missing in production; offline lease signing fails closed.");
    return null;
  }

  const devSeed = crypto
    .createHash("sha256")
    .update("jewelbill-dev-only-ed25519-lease-key-v1")
    .digest();
  return {
    keyId: params?.keyId?.trim() || DEV_ED25519_KEY_ID,
    privateKey: crypto.createPrivateKey({
      key: Buffer.concat([PKCS8_ED25519_PREFIX, devSeed]),
      format: "der",
      type: "pkcs8",
    }),
  };
}

export function buildCanonicalOfflineLeasePayload(params: {
  keyId: string;
  businessId: string;
  status: string;
  planSlug: string;
  entitlementVersion: number;
  issuedAt: string;
  offlineGraceUntil: string;
}): string {
  return `v2|${params.keyId}|${params.businessId}|${params.status}|${params.planSlug}|${params.entitlementVersion}|${params.issuedAt}|${params.offlineGraceUntil}`;
}

export function issueSignedEntitlementLease(params: {
  businessId: string;
  status: string;
  planSlug: string;
  entitlementVersion: number;
  periodOrGraceEnd?: Date | null;
  now?: Date;
  privateKeyPem?: string;
  keyId?: string;
}) {
  const signer = resolveEd25519SigningKey({
    privateKeyPem: params.privateKeyPem,
    keyId: params.keyId,
  });
  if (!signer) {
    return null;
  }

  const now = params.now ?? new Date();
  const issuedAt = now.toISOString();
  const maxOfflineCap = new Date(now.getTime() + OFFLINE_LEASE_MAX_DAYS * 24 * 60 * 60 * 1000);
  const effectiveEnd =
    params.status === "SUSPENDED" || params.status === "EXPIRED" || params.status === "CANCELLED"
      ? now
      : params.periodOrGraceEnd && params.periodOrGraceEnd < maxOfflineCap
      ? params.periodOrGraceEnd
      : maxOfflineCap;
  const offlineGraceUntil = effectiveEnd.toISOString();
  const canonical = buildCanonicalOfflineLeasePayload({
    keyId: signer.keyId,
    businessId: params.businessId,
    status: params.status,
    planSlug: params.planSlug,
    entitlementVersion: params.entitlementVersion,
    issuedAt,
    offlineGraceUntil,
  });
  const signature = crypto
    .sign(null, Buffer.from(canonical, "utf8"), signer.privateKey)
    .toString("base64url");

  return {
    keyId: signer.keyId,
    algorithm: "Ed25519" as const,
    businessId: params.businessId,
    issuedAt,
    offlineGraceUntil,
    entitlementVersion: params.entitlementVersion,
    signature,
  };
}

export function verifySignedEntitlementLease(params: {
  lease: {
    keyId?: string;
    algorithm?: string;
    businessId?: string;
    issuedAt: string;
    offlineGraceUntil: string;
    entitlementVersion: number;
    signature: string;
  };
  expectedBusinessId: string;
  status: string;
  planSlug: string;
  publicKeysByKeyId?: Record<string, string>;
  allowDevFallback?: boolean;
  now?: Date;
}): boolean {
  const { lease } = params;
  if (!lease.keyId || !lease.signature) return false;
  if (lease.algorithm && lease.algorithm !== "Ed25519") return false;
  if (lease.businessId && lease.businessId !== params.expectedBusinessId) return false;

  const issuedMs = Date.parse(lease.issuedAt);
  const graceMs = Date.parse(lease.offlineGraceUntil);
  const nowMs = (params.now ?? new Date()).getTime();
  if (!Number.isFinite(issuedMs) || !Number.isFinite(graceMs)) return false;
  if (graceMs < issuedMs || graceMs - issuedMs > OFFLINE_LEASE_MAX_DAYS * 86_400_000 + 60_000) return false;
  if (nowMs + 300_000 < issuedMs || nowMs > graceMs) return false;

  const allowDev = params.allowDevFallback ?? process.env.NODE_ENV !== "production";
  const keyMap: Record<string, string> = {
    ...(allowDev ? { [DEV_ED25519_KEY_ID]: DEV_ED25519_RAW_PUBLIC_B64 } : {}),
    ...(params.publicKeysByKeyId || {}),
  };
  const pubStr = keyMap[lease.keyId];
  if (!pubStr) return false;

  try {
    const pubKey = normalizePublicKeyInput(pubStr);
    const canonical = buildCanonicalOfflineLeasePayload({
      keyId: lease.keyId,
      businessId: params.expectedBusinessId,
      status: params.status,
      planSlug: params.planSlug,
      entitlementVersion: lease.entitlementVersion,
      issuedAt: lease.issuedAt,
      offlineGraceUntil: lease.offlineGraceUntil,
    });
    const sigBytes = Buffer.from(lease.signature, "base64url");
    return crypto.verify(null, Buffer.from(canonical, "utf8"), pubKey, sigBytes);
  } catch {
    return false;
  }
}

export async function supersedeOtherActiveSubscriptionsInTx(
  tx: Prisma.TransactionClient | PrismaClient,
  businessId: string,
  keepSubscriptionId: string | null | undefined,
  reason: string,
  now: Date = new Date()
) {
  return tx.businessSubscription.updateMany({
    where: {
      businessId,
      ...(keepSubscriptionId ? { id: { not: keepSubscriptionId } } : {}),
      status: {
        in: [
          SubscriptionStatus.ACTIVE,
          SubscriptionStatus.TRIALING,
          SubscriptionStatus.GRACE_PERIOD,
          SubscriptionStatus.PAST_DUE,
        ],
      },
    },
    data: {
      status: SubscriptionStatus.SUPERSEDED,
      cancelledAt: now,
      notes: reason,
    },
  });
}

/**
 * Retrieves the current active or trialing subscription for a business.
 */
export async function getBusinessSubscription(
  businessId: string,
  dbClient: Prisma.TransactionClient | PrismaClient = prisma
) {
  let sub = await dbClient.businessSubscription.findFirst({
    where: {
      businessId,
      status: {
        in: [
          SubscriptionStatus.ACTIVE,
          SubscriptionStatus.TRIALING,
          SubscriptionStatus.GRACE_PERIOD,
          SubscriptionStatus.PAST_DUE,
        ],
      },
    },
    include: {
      plan: {
        include: { entitlements: true },
      },
      addons: true,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!sub) {
    sub = await dbClient.businessSubscription.findFirst({
      where: { businessId, status: { not: SubscriptionStatus.SUPERSEDED } },
      include: {
        plan: { include: { entitlements: true } },
        addons: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  if (!sub) {
    sub = await dbClient.businessSubscription.findFirst({
      where: { businessId },
      include: {
        plan: { include: { entitlements: true } },
        addons: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  if (!sub) {
    // If no subscription exists, auto-provision an evaluation trial respecting configured trialDays
    const trialPlan = await dbClient.plan.findUnique({
      where: { slug: "trial" },
      include: { entitlements: true },
    });
    if (trialPlan) {
      const now = new Date();
      const trialDays = Math.max(1, trialPlan.trialDays || 14);
      const trialEndsAt = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);
      try {
        const snap = await snapshotPlanVersionForTx(dbClient, trialPlan.id);
        const newSub = await dbClient.businessSubscription.create({
          data: {
            businessId,
            planId: trialPlan.id,
            planVersionId: snap.planVersionId,
            entitlementsSnapshot: snap.entitlementsSnapshot as any,
            status: SubscriptionStatus.TRIALING,
            trialEndsAt,
            currentPeriodStart: now,
            currentPeriodEnd: trialEndsAt,
            agreedPrice: trialPlan.monthlyPrice,
            notes: `Automatic ${trialDays}-day evaluation trial initialized`,
          } as any,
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
          orderBy: { createdAt: "desc" },
        });
      }
    }
    return null;
  }

  // Auto-evaluate trial, grace, cancelAtPeriodEnd, and scheduled downgrade lifecycle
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

  if (sub.status === SubscriptionStatus.ACTIVE && sub.currentPeriodEnd && now > sub.currentPeriodEnd) {
    if (sub.cancelAtPeriodEnd) {
      try {
        await dbClient.businessSubscription.update({
          where: { id: sub.id },
          data: { status: SubscriptionStatus.CANCELLED, cancelledAt: sub.cancelledAt || now },
        });
      } catch {}
      return { ...sub, status: SubscriptionStatus.CANCELLED, cancelledAt: sub.cancelledAt || now };
    }

    const graceEnd = sub.graceEndsAt || new Date(sub.currentPeriodEnd.getTime() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000);
    const nextStatus = now > graceEnd ? SubscriptionStatus.EXPIRED : SubscriptionStatus.GRACE_PERIOD;
    try {
      await dbClient.businessSubscription.update({
        where: { id: sub.id },
        data: { status: nextStatus, graceEndsAt: graceEnd },
      });
    } catch {}
    return { ...sub, status: nextStatus, graceEndsAt: graceEnd };
  }

  if (
    (sub.status === SubscriptionStatus.PAST_DUE || sub.status === SubscriptionStatus.GRACE_PERIOD) &&
    sub.graceEndsAt &&
    now > sub.graceEndsAt
  ) {
    try {
      await dbClient.businessSubscription.update({
        where: { id: sub.id },
        data: { status: SubscriptionStatus.EXPIRED },
      });
    } catch {}
    return { ...sub, status: SubscriptionStatus.EXPIRED };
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
  // 0. Server-enforced Launch Gate F-01 check (returns 403 via caller)
  const flagGate = assertFeatureKeyLaunchFlag(featureKey);
  if (!flagGate.allowed) {
    return {
      allowed: false,
      featureKey,
      reason: flagGate.reason,
    };
  }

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

  // Expired / Cancelled / Paused / Superseded / Pending Payment enter read-only or restricted mode
  if (
    sub.status === SubscriptionStatus.EXPIRED ||
    sub.status === SubscriptionStatus.CANCELLED ||
    sub.status === SubscriptionStatus.PAUSED ||
    sub.status === SubscriptionStatus.SUPERSEDED ||
    sub.status === SubscriptionStatus.PENDING_PAYMENT
  ) {
    return {
      allowed: false,
      featureKey,
      reason: `Subscription is ${sub.status.toLowerCase().replace("_", " ")}. Historical records remain accessible in read-only mode.`,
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

  // 3. Check Frozen Subscription Snapshot (or fallback to Plan Entitlement)
  const ent = resolveSubscriptionEntitlements(sub).find((e) => e.featureKey === featureKey);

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
  if (typeof (dbClient as any).$executeRaw === "function") {
    try {
      const lockKey = `quota:${businessId}:${metricKey}`;
      await (dbClient as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
    } catch {}
  }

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
  const planEnt = resolveSubscriptionEntitlements(sub).find((e) => e.featureKey === metricKey);

  let limit = override?.limitValue ?? planEnt?.limitValue ?? 0;
  const unit = planEnt?.unit || "units";

  if (!sub || sub.status === SubscriptionStatus.SUSPENDED) {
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

  if (isSubscriptionStatusBlocked(sub.status)) {
    return {
      allowed: false,
      metricKey,
      current: 0,
      limit: 0,
      remaining: 0,
      unit,
      reason: `Subscription is ${sub.status.toLowerCase().replace("_", " ")}. Resource creation blocked.`,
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
      select: { id: true, name: true, entitlementVersion: true },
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

  const isSubBlocked = !sub || isSubscriptionStatusBlocked(sub.status);

  const overrideMap = new Map<string, typeof activeOverrides[number]>();
  for (const ov of activeOverrides) {
    if (!overrideMap.has(ov.featureKey)) {
      overrideMap.set(ov.featureKey, ov);
    }
  }

  const entMap = new Map<string, { enabled: boolean; limitValue: number | null; unit: string | null }>();
  for (const ent of resolveSubscriptionEntitlements(sub)) {
    entMap.set(ent.featureKey, ent);
  }

  const features: Record<string, boolean> = {};
  for (const f of commonFeatures) {
    if (!assertFeatureKeyLaunchFlag(f).allowed) {
      features[f] = false;
      continue;
    }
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

  let scheduledPlan: BusinessEntitlementSummary["scheduledPlan"] = null;
  if ((sub as any)?.scheduledPlanId) {
    const sp = await dbClient.plan.findUnique({
      where: { id: String((sub as any).scheduledPlanId) },
      select: { id: true, slug: true, name: true },
    });
    if (sp) {
      scheduledPlan = {
        planId: sp.id,
        planSlug: sp.slug,
        planName: sp.name,
        billingInterval: String((sub as any).scheduledInterval || sub?.billingInterval || "MONTHLY"),
        effectiveAt: (sub as any).scheduledEffectiveAt?.toISOString() || sub?.currentPeriodEnd?.toISOString() || null,
      };
    }
  }

  const periodOrGraceEnd =
    sub?.status === SubscriptionStatus.GRACE_PERIOD || sub?.status === SubscriptionStatus.PAST_DUE
      ? sub.graceEndsAt
      : sub?.status === SubscriptionStatus.TRIALING
      ? sub.trialEndsAt
      : sub?.currentPeriodEnd;

  const offlineLease = sub
    ? issueSignedEntitlementLease({
        businessId,
        status: sub.status,
        planSlug: sub.plan.slug,
        entitlementVersion: Number(biz?.entitlementVersion || 1),
        periodOrGraceEnd: periodOrGraceEnd ? new Date(periodOrGraceEnd) : null,
        now,
      })
    : null;

  const addonList = (sub?.addons || []).map((a) => ({
    id: a.id,
    addonType: a.addonType,
    quantity: a.quantity,
    totalPrice: Number(a.totalPrice || 0),
  }));

  const normalizedScheduled = scheduledPlan
    ? {
        id: scheduledPlan.planId,
        slug: scheduledPlan.planSlug,
        name: scheduledPlan.planName,
        billingInterval: scheduledPlan.billingInterval,
        effectiveAt: scheduledPlan.effectiveAt,
      }
    : null;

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
          graceEndsAt: sub.graceEndsAt?.toISOString() || null,
          cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd),
          isTrial: sub.status === SubscriptionStatus.TRIALING,
          daysRemaining,
          scheduledPlan: normalizedScheduled,
          addons: addonList,
        }
      : null,
    scheduledPlan,
    addons: addonList,
    offlineLease,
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
    if (typeof (tx as any).$executeRaw === "function") {
      try {
        await (tx as any).$executeRaw`SELECT id FROM "businesses" WHERE id = ${businessId} FOR UPDATE`;
      } catch {}
    }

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

    const { taxAmount, netAmount } = computeSaasGstTotals(basePrice, discountAmount);

    // 4. Find latest subscription for lineage & atomically supersede ALL prior active/trialing rows
    const currentSub = await tx.businessSubscription.findFirst({
      where: {
        businessId,
        status: {
          in: [
            SubscriptionStatus.ACTIVE,
            SubscriptionStatus.TRIALING,
            SubscriptionStatus.GRACE_PERIOD,
            SubscriptionStatus.PAST_DUE,
          ],
        },
      },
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

    await supersedeOtherActiveSubscriptionsInTx(
      tx,
      businessId,
      null,
      `Superseded by transition to ${plan.name} (${billingInterval}) on ${now.toISOString()}`,
      now
    );

    // Create fresh active subscription record bound to current PlanVersion snapshot
    const snap = await snapshotPlanVersionForTx(tx, plan.id);
    const activeSub = await tx.businessSubscription.create({
      data: {
        businessId,
        planId: plan.id,
        planVersionId: snap.planVersionId,
        entitlementsSnapshot: snap.entitlementsSnapshot as any,
        status: SubscriptionStatus.ACTIVE,
        billingInterval,
        agreedPrice: new Prisma.Decimal(netAmount),
        startedAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        notes: `Contract for ${plan.name} (${billingInterval})${promoCode ? ` with promo ${promoCode}` : ""}`,
      } as any,
    });

    // 5. Generate Formal Rule 46(b) GST Subscription Invoice / Payment Receipt
    const invoiceNumber = await generateNextSaasInvoiceNumberInTx(tx, now);
    const payment = await tx.subscriptionPayment.create({
      data: {
        subscriptionId: activeSub.id,
        invoiceNumber,
        amount: new Prisma.Decimal(basePrice),
        discountAmount: new Prisma.Decimal(discountAmount),
        taxAmount: new Prisma.Decimal(taxAmount),
        netPaid: new Prisma.Decimal(netAmount),
        currency: "INR",
        paymentMethod,
        gatewayPaymentId: referenceNumber || `TXN_${Date.now()}`,
        status: "COMPLETED",
        paidAt: now,
        promoCodeId: promoRecordId || null,
        notes: JSON.stringify({
          targetPlanId: plan.id,
          targetPlanSlug: plan.slug,
          billingInterval,
          sacCode: "998314",
          gstRate: 0.18,
          taxAmount,
          netAmount,
        }),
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

export const ADDON_CATALOG: Record<
  string,
  { label: string; unitPriceInr: number; unitLabel: string; metricKey: string }
> = {
  EXTRA_BRANCH: { label: "Extra Showroom Branch", unitPriceInr: 999, unitLabel: "branch / month", metricKey: "limit.branches" },
  EXTRA_STAFF: { label: "Extra Staff Seat", unitPriceInr: 249, unitLabel: "seat / month", metricKey: "limit.staff_seats" },
  EXTRA_STORAGE: { label: "Extra Media Vault (+1 GB)", unitPriceInr: 499, unitLabel: "GB / month", metricKey: "limit.storage_mb" },
  SMS_PACK: { label: "WhatsApp / SMS Alert Pack (+500)", unitPriceInr: 399, unitLabel: "500 msgs", metricKey: "limit.sms_monthly" },
};

export async function scheduleSubscriptionCancellation(params: {
  businessId: string;
  cancelAtPeriodEnd: boolean;
  reason?: string;
  actorId?: string;
}) {
  const sub = await getBusinessSubscription(params.businessId);
  if (!sub) throw new Error("No subscription found for business.");

  const now = new Date();
  const updated = await prisma.businessSubscription.update({
    where: { id: sub.id },
    data: {
      cancelAtPeriodEnd: params.cancelAtPeriodEnd,
      cancelledAt: params.cancelAtPeriodEnd ? now : null,
      notes: params.cancelAtPeriodEnd
        ? `Cancellation scheduled at period end (${params.reason || "Merchant request"})`
        : "Scheduled cancellation withdrawn by owner",
    },
  });

  await executeAndPropagateEvent({
    eventType: "SUBSCRIPTION_CANCELLED",
    businessId: params.businessId,
    aggregateType: "Subscription",
    aggregateId: sub.id,
    idempotencyKey: `cancel_${sub.id}_${params.cancelAtPeriodEnd}_${now.getTime()}`,
    payload: {
      cancelAtPeriodEnd: params.cancelAtPeriodEnd,
      reason: params.reason || "Merchant billing preference",
      actorId: params.actorId,
    },
  });

  return updated;
}

export async function schedulePlanDowngrade(params: {
  businessId: string;
  targetPlanSlug: string;
  billingInterval?: BillingInterval;
  actorId?: string;
}) {
  const [sub, targetPlan] = await Promise.all([
    getBusinessSubscription(params.businessId),
    prisma.plan.findUnique({ where: { slug: params.targetPlanSlug } }),
  ]);
  if (!sub) throw new Error("No subscription found.");
  if (!targetPlan) throw new Error(`Target plan '${params.targetPlanSlug}' not found.`);

  const now = new Date();
  const effectiveAt = sub.currentPeriodEnd || sub.trialEndsAt || now;
  const interval = params.billingInterval || sub.billingInterval;

  const updated = await prisma.businessSubscription.update({
    where: { id: sub.id },
    data: {
      scheduledPlanId: targetPlan.id,
      scheduledInterval: interval,
      scheduledEffectiveAt: effectiveAt,
      cancelAtPeriodEnd: false,
      notes: `Downgrade scheduled to ${targetPlan.name} (${interval}) on ${effectiveAt.toISOString()}`,
    } as any,
  });

  await executeAndPropagateEvent({
    eventType: "DOWNGRADE_SCHEDULED",
    businessId: params.businessId,
    aggregateType: "Subscription",
    aggregateId: sub.id,
    idempotencyKey: `downgrade_sched_${sub.id}_${targetPlan.id}_${now.getTime()}`,
    payload: {
      previousPlanId: sub.planId,
      targetPlanId: targetPlan.id,
      targetPlanName: targetPlan.name,
      effectiveAt: effectiveAt.toISOString(),
      actorId: params.actorId,
    },
  });

  return updated;
}

export async function purchaseSubscriptionAddon(params: {
  businessId: string;
  addonType: string;
  quantity: number;
  paymentMethod?: string;
  referenceNumber?: string;
  actorId?: string;
}) {
  const cleanType = params.addonType.toUpperCase();
  const spec = ADDON_CATALOG[cleanType];
  if (!spec) throw new Error(`Unsupported add-on '${params.addonType}'.`);
  const qty = Math.max(1, Math.min(50, Math.floor(params.quantity || 1)));
  const totalBase = spec.unitPriceInr * qty;
  const { taxAmount, netAmount } = computeSaasGstTotals(totalBase, 0);

  return await prisma.$transaction(async (tx) => {
    const sub = await tx.businessSubscription.findFirst({
      where: { businessId: params.businessId },
      orderBy: { createdAt: "desc" },
    });
    if (!sub || sub.status === SubscriptionStatus.SUSPENDED) {
      throw new Error("Active or trialing subscription required before adding capacity.");
    }

    const addon = await tx.subscriptionAddon.create({
      data: {
        subscriptionId: sub.id,
        addonType: cleanType,
        quantity: qty,
        pricePerUnit: new Prisma.Decimal(spec.unitPriceInr),
        totalPrice: new Prisma.Decimal(netAmount),
      },
    });

    const now = new Date();
    const invoiceNumber = await generateNextSaasInvoiceNumberInTx(tx, now);
    const payment = await tx.subscriptionPayment.create({
      data: {
        subscriptionId: sub.id,
        invoiceNumber,
        amount: new Prisma.Decimal(totalBase),
        discountAmount: new Prisma.Decimal(0),
        taxAmount: new Prisma.Decimal(taxAmount),
        netPaid: new Prisma.Decimal(netAmount),
        currency: "INR",
        paymentMethod: params.paymentMethod || "UPI",
        gatewayPaymentId: params.referenceNumber || `ADDON_${Date.now()}`,
        status: "COMPLETED",
        paidAt: now,
        notes: JSON.stringify({
          addonId: addon.id,
          addonType: cleanType,
          quantity: qty,
          sacCode: "998314",
          gstRate: 0.18,
          taxAmount,
          netAmount,
        }),
      },
    });

    await tx.business.update({
      where: { id: params.businessId },
      data: { entitlementVersion: { increment: 1 } },
    });

    await executeAndPropagateEvent(
      {
        eventType: "ADDON_ACTIVATED",
        businessId: params.businessId,
        aggregateType: "Subscription",
        aggregateId: sub.id,
        idempotencyKey: `addon_${addon.id}_${now.getTime()}`,
        payload: {
          addonType: cleanType,
          quantity: qty,
          invoiceNumber,
          netAmount,
          actorId: params.actorId,
        },
      },
      tx
    );

    return { addon, payment, invoiceNumber };
  });
}

/**
 * Scheduled lifecycle sweep (invoked by /api/cron/outbox):
 * transitions expired trials, expired periods into grace/cancelled/downgraded states, and expires grace windows.
 */
export async function runSubscriptionLifecycleSweep(now: Date = new Date()) {
  let trialsExpired = 0;
  let graceEntered = 0;
  let cancelledAtEnd = 0;
  let graceExpired = 0;

  const expiredTrials = await prisma.businessSubscription.findMany({
    where: { status: SubscriptionStatus.TRIALING, trialEndsAt: { lt: now } },
    take: 100,
  });
  for (const sub of expiredTrials) {
    await prisma.businessSubscription.update({
      where: { id: sub.id },
      data: { status: SubscriptionStatus.EXPIRED },
    });
    trialsExpired++;
  }

  const overdueActive = await prisma.businessSubscription.findMany({
    where: { status: SubscriptionStatus.ACTIVE, currentPeriodEnd: { lt: now } },
    take: 100,
  });
  for (const sub of overdueActive) {
    if (sub.cancelAtPeriodEnd) {
      await prisma.businessSubscription.update({
        where: { id: sub.id },
        data: { status: SubscriptionStatus.CANCELLED, cancelledAt: sub.cancelledAt || now },
      });
      cancelledAtEnd++;
    } else if ((sub as any).scheduledPlanId) {
      const targetPlan = await prisma.plan.findUnique({ where: { id: String((sub as any).scheduledPlanId) } });
      if (targetPlan) {
        const nextInterval = ((sub as any).scheduledInterval || sub.billingInterval) as BillingInterval;
        const nextPrice =
          nextInterval === BillingInterval.YEARLY && targetPlan.yearlyPrice
            ? Number(targetPlan.yearlyPrice)
            : Number(targetPlan.monthlyPrice);
        const nextEnd = new Date(now);
        if (nextInterval === BillingInterval.YEARLY) nextEnd.setFullYear(nextEnd.getFullYear() + 1);
        else nextEnd.setMonth(nextEnd.getMonth() + 1);
        await prisma.$transaction(async (tx) => {
          const snap = await snapshotPlanVersionForTx(tx, targetPlan.id);
          await supersedeOtherActiveSubscriptionsInTx(
            tx,
            sub.businessId,
            null,
            `Superseded by scheduled downgrade to ${targetPlan.name} on ${now.toISOString()}`,
            now
          );
          await tx.businessSubscription.create({
            data: {
              businessId: sub.businessId,
              planId: targetPlan.id,
              planVersionId: snap.planVersionId,
              entitlementsSnapshot: snap.entitlementsSnapshot as any,
              status: SubscriptionStatus.ACTIVE,
              billingInterval: nextInterval,
              agreedPrice: new Prisma.Decimal(nextPrice),
              startedAt: now,
              currentPeriodStart: now,
              currentPeriodEnd: nextEnd,
              notes: `Applied scheduled downgrade to ${targetPlan.name}`,
            } as any,
          });
        });
      }
    } else {
      const graceEnd = sub.graceEndsAt || new Date(now.getTime() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000);
      await prisma.businessSubscription.update({
        where: { id: sub.id },
        data: { status: SubscriptionStatus.GRACE_PERIOD, graceEndsAt: graceEnd },
      });
      graceEntered++;
    }
  }

  const endedGrace = await prisma.businessSubscription.findMany({
    where: {
      status: { in: [SubscriptionStatus.GRACE_PERIOD, SubscriptionStatus.PAST_DUE] },
      graceEndsAt: { lt: now },
    },
    take: 100,
  });
  for (const sub of endedGrace) {
    await prisma.businessSubscription.update({
      where: { id: sub.id },
      data: { status: SubscriptionStatus.EXPIRED },
    });
    graceExpired++;
  }

  return { trialsExpired, graceEntered, cancelledAtEnd, graceExpired };
}
