import { Prisma, PrismaClient, SubscriptionStatus } from "@prisma/client";

export interface ReconciliationPaymentInput {
  id: string;
  status: string;
  invoiceNumber: string | null;
  gatewayPaymentId: string | null;
  netPaid: number;
  paidAt: string | null;
  createdAt: string;
}

export interface ReconciliationSubInput {
  id: string;
  businessId: string;
  planId: string;
  planSlug: string;
  status: SubscriptionStatus | string;
  billingInterval: string;
  agreedPrice: number;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  createdAt: string;
  notes: string | null;
  planVersionId: string | null;
  payments: ReconciliationPaymentInput[];
}

export interface ReconciledDecision {
  businessId: string;
  canonicalSubscriptionId: string | null;
  canonicalStatus: string | null;
  evidenceSummary: string;
  supersedeIds: string[];
  snapshotBackfillIds: string[];
}

const LIVE_STATUSES = new Set(["ACTIVE", "TRIALING", "GRACE_PERIOD", "PAST_DUE"]);

/**
 * Pure evidence-based reconciliation function:
 * Never picks a subscription blindly by newest createdAt; ranks candidates by verified COMPLETED
 * payment evidence (direct or predecessor invoice link), period validity, and absence of refunds.
 */
export function reconcileBusinessSubscriptions(
  businessId: string,
  subs: ReconciliationSubInput[]
): ReconciledDecision {
  const completedInvoices = new Map<string, ReconciliationPaymentInput>();
  for (const s of subs) {
    for (const p of s.payments) {
      if (p.status === "COMPLETED" && p.invoiceNumber) {
        completedInvoices.set(p.invoiceNumber, p);
      }
    }
  }

  const liveCandidates = subs.filter((s) => LIVE_STATUSES.has(String(s.status)));
  const nonLiveFallback = subs.filter((s) => s.status === "SUSPENDED");
  const candidates = liveCandidates.length > 0 ? liveCandidates : nonLiveFallback;

  let winner: ReconciliationSubInput | null = null;
  let winnerReason = "No live or suspended subscription candidates found.";

  if (candidates.length > 0) {
    const scored = candidates.map((s) => {
      const directCompleted = s.payments.filter((p) => p.status === "COMPLETED");
      const hasRefunded = s.payments.some((p) => p.status === "REFUNDED");
      const onlyRejectedOrFailed =
        s.payments.length > 0 &&
        s.payments.every((p) => p.status === "REJECTED" || p.status === "FAILED");

      // Match "Activated via verified payment JB-2627-XXXX" against actual COMPLETED payment row
      const noteMatch = s.notes?.match(/Activated via verified payment ([A-Z0-9-]+)/i);
      const linkedCompleted = noteMatch ? completedInvoices.get(noteMatch[1]) || null : null;

      let tier = 0;
      let proof = "Unverified status";
      if (hasRefunded) {
        tier = 0;
        proof = "Disqualified: attached refunded payment";
      } else if (directCompleted.length > 0) {
        tier = 4;
        const pay = directCompleted[0];
        proof = `Direct COMPLETED payment ${pay.invoiceNumber || pay.id} (ref=${pay.gatewayPaymentId || "n/a"}, net=₹${pay.netPaid})`;
      } else if (linkedCompleted) {
        tier = 3;
        proof = `Verified payment chain ${linkedCompleted.invoiceNumber} (ref=${linkedCompleted.gatewayPaymentId || "n/a"}, net=₹${linkedCompleted.netPaid})`;
      } else if (!onlyRejectedOrFailed && s.status === "ACTIVE") {
        tier = 2;
        proof = `Seeded/manual ACTIVE contract (plan=${s.planSlug}, agreed=₹${s.agreedPrice})`;
      } else if (s.status === "TRIALING" || s.status === "SUSPENDED") {
        tier = 1;
        proof = `${s.status} contract (${s.planSlug})`;
      }

      const paidEpoch = directCompleted[0]?.paidAt
        ? Date.parse(directCompleted[0].paidAt)
        : linkedCompleted?.paidAt
          ? Date.parse(linkedCompleted.paidAt)
          : 0;
      const createdEpoch = Date.parse(s.createdAt) || 0;
      const periodEndEpoch = s.currentPeriodEnd ? Date.parse(s.currentPeriodEnd) || 0 : 0;

      return { sub: s, tier, paidEpoch, periodEndEpoch, createdEpoch, proof };
    });

    scored.sort((a, b) => {
      if (b.tier !== a.tier) return b.tier - a.tier;
      if (b.paidEpoch !== a.paidEpoch) return b.paidEpoch - a.paidEpoch;
      if (b.periodEndEpoch !== a.periodEndEpoch) return b.periodEndEpoch - a.periodEndEpoch;
      return b.createdEpoch - a.createdEpoch;
    });

    winner = scored[0].sub;
    winnerReason = scored[0].proof;
  }

  const supersedeIds = liveCandidates
    .filter((s) => winner && s.id !== winner.id)
    .map((s) => s.id);

  const snapshotBackfillIds = subs
    .filter((s) => !s.planVersionId)
    .map((s) => s.id);

  return {
    businessId,
    canonicalSubscriptionId: winner?.id ?? null,
    canonicalStatus: winner ? String(winner.status) : null,
    evidenceSummary: winnerReason,
    supersedeIds,
    snapshotBackfillIds,
  };
}

export async function runSaasRepair(options: { apply: boolean; confirmReconciled: boolean }) {
  if (options.apply && !options.confirmReconciled) {
    throw new Error(
      "Refusing --apply without --confirm-reconciled. Inspect --dry-run output and test against staging copy first."
    );
  }

  const prisma = new PrismaClient();
  try {
    const inspectResult = await prisma.$transaction(
      async (tx) => {
        if (!options.apply) {
          await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        }

        const [plans, users, existingMemberships, existingVersions, subs] = await Promise.all([
          tx.plan.findMany({ include: { entitlements: true } }),
          tx.user.findMany({
            select: { id: true, businessId: true, role: true, isActive: true },
          }),
          (tx as any).businessMembership.findMany({
            select: { userId: true, businessId: true },
          }),
          (tx as any).planVersion.findMany({
            select: { id: true, planId: true, version: true, entitlementsJson: true },
            orderBy: { version: "desc" },
          }),
          tx.businessSubscription.findMany({
            include: {
              plan: { select: { id: true, slug: true } },
              payments: {
                select: {
                  id: true,
                  status: true,
                  invoiceNumber: true,
                  gatewayPaymentId: true,
                  netPaid: true,
                  paidAt: true,
                  createdAt: true,
                },
              },
            },
            orderBy: [{ businessId: "asc" }, { createdAt: "desc" }],
          }),
        ]);

        const versionByPlanId = new Map<string, { id: string; entitlements: any[] }>();
        for (const pv of existingVersions) {
          if (!versionByPlanId.has(pv.planId)) {
            versionByPlanId.set(pv.planId, {
              id: pv.id,
              entitlements: Array.isArray(pv.entitlementsJson) ? pv.entitlementsJson : [],
            });
          }
        }

        const planVersionsToCreate = plans.filter((p) => !versionByPlanId.has(p.id));
        if (options.apply) {
          for (const plan of planVersionsToCreate) {
            const ents = plan.entitlements.map((e) => ({
              featureKey: e.featureKey,
              enabled: Boolean(e.enabled),
              limitValue: e.limitValue !== null && e.limitValue !== undefined ? Number(e.limitValue) : null,
              unit: e.unit || null,
            }));
            const createdVer = await (tx as any).planVersion.create({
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
            versionByPlanId.set(plan.id, { id: createdVer.id, entitlements: ents });
          }
        }

        const memberKeys = new Set(existingMemberships.map((m: any) => `${m.userId}:${m.businessId}`));
        const missingMemberships = users.filter((u) => !memberKeys.has(`${u.id}:${u.businessId}`));
        if (options.apply && missingMemberships.length > 0) {
          await (tx as any).businessMembership.createMany({
            data: missingMemberships.map((u) => ({
              userId: u.id,
              businessId: u.businessId,
              role: u.role,
              isDefault: true,
              isActive: u.isActive,
            })),
            skipDuplicates: true,
          });
        }

        const subsByBiz = new Map<string, ReconciliationSubInput[]>();
        for (const s of subs) {
          const arr = subsByBiz.get(s.businessId) || [];
          arr.push({
            id: s.id,
            businessId: s.businessId,
            planId: s.planId,
            planSlug: s.plan.slug,
            status: s.status,
            billingInterval: s.billingInterval,
            agreedPrice: Number(s.agreedPrice || 0),
            currentPeriodEnd: s.currentPeriodEnd ? s.currentPeriodEnd.toISOString() : null,
            trialEndsAt: s.trialEndsAt ? s.trialEndsAt.toISOString() : null,
            createdAt: s.createdAt.toISOString(),
            notes: s.notes,
            planVersionId: (s as any).planVersionId || null,
            payments: s.payments.map((p) => ({
              id: p.id,
              status: p.status,
              invoiceNumber: p.invoiceNumber,
              gatewayPaymentId: p.gatewayPaymentId,
              netPaid: Number(p.netPaid || 0),
              paidAt: p.paidAt ? p.paidAt.toISOString() : null,
              createdAt: p.createdAt.toISOString(),
            })),
          });
          subsByBiz.set(s.businessId, arr);
        }

        const decisions: ReconciledDecision[] = [];
        const now = new Date();
        const planEntsById = new Map<string, any[]>();
        for (const plan of plans) {
          planEntsById.set(
            plan.id,
            plan.entitlements.map((e) => ({
              featureKey: e.featureKey,
              enabled: Boolean(e.enabled),
              limitValue: e.limitValue !== null && e.limitValue !== undefined ? Number(e.limitValue) : null,
              unit: e.unit || null,
            }))
          );
        }

        for (const [bizId, bizSubs] of subsByBiz.entries()) {
          const decision = reconcileBusinessSubscriptions(bizId, bizSubs);
          decisions.push(decision);

          if (options.apply) {
            if (decision.supersedeIds.length > 0) {
              await tx.businessSubscription.updateMany({
                where: { id: { in: decision.supersedeIds } },
                data: {
                  status: SubscriptionStatus.SUPERSEDED,
                  cancelledAt: now,
                  notes: `Reconciled duplicate ACTIVE/TRIALING row -> kept canonical ${decision.canonicalSubscriptionId}`,
                },
              });
            }

            for (const s of bizSubs) {
              const pv = versionByPlanId.get(s.planId);
              const ents = pv?.entitlements || planEntsById.get(s.planId) || [];
              if (!s.planVersionId || !(subs.find((x) => x.id === s.id) as any)?.entitlementsSnapshot) {
                await tx.businessSubscription.update({
                  where: { id: s.id },
                  data: {
                    ...(pv?.id ? { planVersionId: pv.id } : {}),
                    entitlementsSnapshot: ents as any,
                  } as any,
                });
              }
            }
          }
        }

        return {
          mode: options.apply ? "APPLIED" : "DRY_RUN",
          planVersionsMissing: planVersionsToCreate.length,
          businessMembershipsMissing: missingMemberships.length,
          totalSubscriptions: subs.length,
          businessesReconciled: decisions.length,
          decisions,
        };
      },
      { maxWait: 15000, timeout: 60000 }
    );

    return inspectResult;
  } finally {
    await prisma.$disconnect();
  }
}

if (typeof require !== "undefined" && require.main === module) {
  const args = new Set(process.argv.slice(2));
  const apply = args.has("--apply");
  const confirmReconciled = args.has("--confirm-reconciled");
  runSaasRepair({ apply, confirmReconciled })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      console.error("SAAS REPAIR FAILED:", err);
      process.exit(1);
    });
}
