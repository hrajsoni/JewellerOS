import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";

export class CustomerCrmError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "CRM_ERROR") {
    super(message);
    this.name = "CustomerCrmError";
    this.status = status;
    this.code = code;
  }
}

export function normalizePhoneLast10(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function classifyCustomerSegment(input: {
  totalPurchased: number;
  invoiceCount: number;
  lastPurchaseAt?: Date | null;
  now?: Date;
}): "VIP_BRIDAL" | "REPEAT_BUYER" | "ACTIVE" | "AT_RISK" | "NEW" {
  const total = Number(input.totalPurchased || 0);
  const count = Number(input.invoiceCount || 0);
  const now = input.now || new Date();
  const daysSince = input.lastPurchaseAt
    ? Math.floor((now.getTime() - input.lastPurchaseAt.getTime()) / 86400000)
    : 9999;

  if (total >= 250000) return "VIP_BRIDAL";
  if (count >= 2 && daysSince <= 180) return "REPEAT_BUYER";
  if (count >= 1 && daysSince > 180) return "AT_RISK";
  if (count >= 1) return "ACTIVE";
  return "NEW";
}

export async function getCustomerTimelineInTx(tx: any, businessId: string, customerId: string) {
  const customer = await tx.customer.findFirst({
    where: { id: customerId, businessId },
  });
  if (!customer) {
    throw new CustomerCrmError("Customer not found.", 404, "NOT_FOUND");
  }

  const [invoices, repairs, bookings, girviLoans, followUps, loyaltyHistory] = await Promise.all([
    tx.invoice?.findMany
      ? tx.invoice.findMany({
          where: { businessId, customerId },
          orderBy: { invoiceDate: "desc" },
          take: 50,
          select: {
            id: true,
            invoiceNumber: true,
            invoiceDate: true,
            grandTotal: true,
            balanceDue: true,
            status: true,
          },
        })
      : [],
    tx.repairJob?.findMany
      ? tx.repairJob.findMany({
          where: { businessId, customerId },
          orderBy: { intakeDate: "desc" },
          take: 30,
          select: {
            id: true,
            repairNumber: true,
            ornamentName: true,
            status: true,
            intakeDate: true,
            deliveryPromiseDate: true,
          },
        })
      : [],
    tx.customBookingOrder?.findMany
      ? tx.customBookingOrder.findMany({
          where: { businessId, customerId },
          orderBy: { createdAt: "desc" },
          take: 30,
          select: {
            id: true,
            orderNumber: true,
            ornamentType: true,
            status: true,
            advanceAmountPaid: true,
            createdAt: true,
          },
        })
      : [],
    tx.girviLoan?.findMany
      ? tx.girviLoan.findMany({
          where: { businessId, customerId },
          orderBy: { startDate: "desc" },
          take: 20,
          select: {
            id: true,
            loanNumber: true,
            principalAmount: true,
            status: true,
            startDate: true,
          },
        })
      : [],
    tx.customerFollowUp?.findMany
      ? tx.customerFollowUp.findMany({
          where: { businessId, customerId },
          orderBy: { dueDate: "asc" },
          take: 30,
        })
      : [],
    tx.loyaltyPointTransaction?.findMany
      ? tx.loyaltyPointTransaction.findMany({
          where: { businessId, customerId },
          orderBy: { createdAt: "desc" },
          take: 50,
        })
      : [],
  ]);

  const timeline: Array<{
    id: string;
    eventType: "INVOICE" | "REPAIR" | "BOOKING" | "GIRVI" | "FOLLOW_UP" | "LOYALTY";
    timestamp: string;
    title: string;
    detail: string;
  }> = [];

  for (const inv of invoices) {
    timeline.push({
      id: `inv-${inv.id}`,
      eventType: "INVOICE",
      timestamp: new Date(inv.invoiceDate).toISOString(),
      title: `Invoice ${inv.invoiceNumber} (${inv.status})`,
      detail: `Grand Total ₹${Number(inv.grandTotal).toLocaleString("en-IN")} · Due ₹${Number(inv.balanceDue).toLocaleString("en-IN")}`,
    });
  }
  for (const rep of repairs) {
    timeline.push({
      id: `rep-${rep.id}`,
      eventType: "REPAIR",
      timestamp: new Date(rep.intakeDate).toISOString(),
      title: `Repair ${rep.repairNumber} (${rep.status})`,
      detail: rep.ornamentName,
    });
  }
  for (const bk of bookings) {
    timeline.push({
      id: `bk-${bk.id}`,
      eventType: "BOOKING",
      timestamp: new Date(bk.createdAt).toISOString(),
      title: `Custom Booking ${bk.orderNumber} (${bk.status})`,
      detail: `${bk.ornamentType} · Advance ₹${Number(bk.advanceAmountPaid).toLocaleString("en-IN")}`,
    });
  }
  for (const gl of girviLoans) {
    timeline.push({
      id: `gl-${gl.id}`,
      eventType: "GIRVI",
      timestamp: new Date(gl.startDate).toISOString(),
      title: `Girvi ${gl.loanNumber} (${gl.status})`,
      detail: `Principal ₹${Number(gl.principalAmount).toLocaleString("en-IN")}`,
    });
  }
  for (const fu of followUps) {
    timeline.push({
      id: `fu-${fu.id}`,
      eventType: "FOLLOW_UP",
      timestamp: new Date(fu.dueDate).toISOString(),
      title: `Follow-up: ${fu.title} (${fu.status})`,
      detail: fu.notes || "Scheduled reminder",
    });
  }
  for (const lp of loyaltyHistory) {
    timeline.push({
      id: `lp-${lp.id}`,
      eventType: "LOYALTY",
      timestamp: new Date(lp.createdAt).toISOString(),
      title: `Loyalty ${lp.txnType} (${lp.deltaPoints >= 0 ? "+" : ""}${lp.deltaPoints} pts)`,
      detail: lp.notes || "",
    });
  }

  timeline.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const segment = classifyCustomerSegment({
    totalPurchased: Number(customer.totalPurchased || 0),
    invoiceCount: invoices.length,
    lastPurchaseAt: invoices[0] ? new Date(invoices[0].invoiceDate) : null,
  });

  return {
    customer,
    segment,
    timeline,
    followUps,
    loyaltyHistory,
  };
}

export async function getUpcomingOccasionsInTx(
  tx: any,
  businessId: string,
  options?: { daysAhead?: number; now?: Date }
) {
  const daysAhead = Math.min(90, Math.max(1, Number(options?.daysAhead ?? 30)));
  const now = options?.now || new Date();

  const customers = await tx.customer.findMany({
    where: {
      businessId,
      isMerged: false,
      OR: [{ birthDate: { not: null } }, { anniversaryDate: { not: null } }],
    },
    select: {
      id: true,
      name: true,
      phone: true,
      birthDate: true,
      anniversaryDate: true,
      marketingConsent: true,
    },
  });

  const isWithinWindow = (d: Date | null): number | null => {
    if (!d) return null;
    const candidateThisYear = new Date(Date.UTC(now.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    let diffDays = Math.ceil((candidateThisYear.getTime() - now.getTime()) / 86400000);
    if (diffDays < 0) {
      const nextYear = new Date(Date.UTC(now.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate()));
      diffDays = Math.ceil((nextYear.getTime() - now.getTime()) / 86400000);
    }
    return diffDays <= daysAhead ? diffDays : null;
  };

  const occasions: Array<{
    customerId: string;
    name: string;
    phone: string;
    occasionType: "BIRTHDAY" | "ANNIVERSARY";
    daysUntil: number;
    marketingConsent: boolean;
    eligibleForCampaign: boolean;
  }> = [];

  for (const c of customers) {
    const bDays = isWithinWindow(c.birthDate ? new Date(c.birthDate) : null);
    if (bDays !== null) {
      occasions.push({
        customerId: c.id,
        name: c.name,
        phone: c.phone,
        occasionType: "BIRTHDAY",
        daysUntil: bDays,
        marketingConsent: Boolean(c.marketingConsent),
        eligibleForCampaign: Boolean(c.marketingConsent),
      });
    }
    const aDays = isWithinWindow(c.anniversaryDate ? new Date(c.anniversaryDate) : null);
    if (aDays !== null) {
      occasions.push({
        customerId: c.id,
        name: c.name,
        phone: c.phone,
        occasionType: "ANNIVERSARY",
        daysUntil: aDays,
        marketingConsent: Boolean(c.marketingConsent),
        eligibleForCampaign: Boolean(c.marketingConsent),
      });
    }
  }

  return occasions.sort((a, b) => a.daysUntil - b.daysUntil);
}

export async function findDuplicateCustomersInTx(tx: any, businessId: string) {
  const customers = await tx.customer.findMany({
    where: { businessId, isMerged: false },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      totalPurchased: true,
      outstandingDue: true,
    },
  });

  const phoneBuckets = new Map<string, any[]>();
  for (const c of customers) {
    const p10 = normalizePhoneLast10(c.phone);
    if (p10.length >= 8) {
      const list = phoneBuckets.get(p10) || [];
      list.push(c);
      phoneBuckets.set(p10, list);
    }
  }

  return Array.from(phoneBuckets.entries())
    .filter(([, group]) => group.length > 1)
    .map(([normalizedPhone, group]) => ({
      reason: "NORMALIZED_PHONE_MATCH",
      key: normalizedPhone,
      customers: group,
    }));
}

export async function mergeDuplicateCustomersInTx(
  tx: any,
  input: {
    businessId: string;
    primaryCustomerId: string;
    duplicateCustomerId: string;
    actorId?: string | null;
    actorRole?: string | null;
  }
) {
  const role = String(input.actorRole || "").toUpperCase();
  if (role && !["OWNER", "ADMIN", "MANAGER"].includes(role)) {
    throw new CustomerCrmError(
      `Forbidden: Role '${role}' cannot merge customer records.`,
      403,
      "FORBIDDEN"
    );
  }
  if (input.primaryCustomerId === input.duplicateCustomerId) {
    throw new CustomerCrmError("Cannot merge a customer record into itself.", 400, "VALIDATION_ERROR");
  }

  const [primary, duplicate] = await Promise.all([
    tx.customer.findFirst({ where: { id: input.primaryCustomerId, businessId: input.businessId, isMerged: false } }),
    tx.customer.findFirst({ where: { id: input.duplicateCustomerId, businessId: input.businessId, isMerged: false } }),
  ]);
  if (!primary || !duplicate) {
    throw new CustomerCrmError("Primary or duplicate customer record not found.", 404, "NOT_FOUND");
  }

  // Re-link all child operational history to primaryCustomerId
  await Promise.all([
    tx.invoice?.updateMany?.({
      where: { businessId: input.businessId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
    tx.girviLoan?.updateMany?.({
      where: { businessId: input.businessId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
    tx.repairJob?.updateMany?.({
      where: { businessId: input.businessId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
    tx.customBookingOrder?.updateMany?.({
      where: { businessId: input.businessId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
    tx.customerFollowUp?.updateMany?.({
      where: { businessId: input.businessId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
    tx.loyaltyPointTransaction?.updateMany?.({
      where: { businessId: input.businessId, customerId: duplicate.id },
      data: { customerId: primary.id },
    }),
  ]);

  const combinedPurchased = new Decimal(primary.totalPurchased.toString())
    .plus(duplicate.totalPurchased.toString())
    .toDecimalPlaces(2);
  const combinedDue = new Decimal(primary.outstandingDue.toString())
    .plus(duplicate.outstandingDue.toString())
    .toDecimalPlaces(2);
  const combinedPoints = Number(primary.loyaltyPoints || 0) + Number(duplicate.loyaltyPoints || 0);

  const updatedPrimary = await tx.customer.update({
    where: { id: primary.id },
    data: {
      totalPurchased: new Prisma.Decimal(combinedPurchased.toFixed(2)),
      outstandingDue: new Prisma.Decimal(combinedDue.toFixed(2)),
      loyaltyPoints: combinedPoints,
      email: primary.email || duplicate.email,
      address: primary.address || duplicate.address,
      gstin: primary.gstin || duplicate.gstin,
      panNumber: primary.panNumber || duplicate.panNumber,
      birthDate: primary.birthDate || duplicate.birthDate,
      anniversaryDate: primary.anniversaryDate || duplicate.anniversaryDate,
      marketingConsent: Boolean(primary.marketingConsent || duplicate.marketingConsent),
    },
  });

  await tx.customer.update({
    where: { id: duplicate.id },
    data: {
      isMerged: true,
      mergedIntoId: primary.id,
      phone: `${duplicate.phone}#merged#${duplicate.id.slice(-4)}`.slice(0, 20),
      totalPurchased: new Prisma.Decimal(0),
      outstandingDue: new Prisma.Decimal(0),
      loyaltyPoints: 0,
    },
  });

  if (typeof tx.auditLog?.create === "function") {
    await tx.auditLog.create({
      data: {
        userId: input.actorId || undefined,
        action: "CUSTOMER_RECORDS_MERGED",
        entityType: "Customer",
        entityId: primary.id,
        newData: {
          primaryCustomerId: primary.id,
          duplicateCustomerId: duplicate.id,
          combinedPurchased: combinedPurchased.toNumber(),
          combinedPoints,
        },
      },
    });
  }

  return updatedPrimary;
}

export async function adjustLoyaltyPointsInTx(
  tx: any,
  input: {
    businessId: string;
    customerId: string;
    deltaPoints: number;
    txnType: "EARN" | "REDEEM" | "REVERSAL" | "ADJUSTMENT";
    sourceType?: string;
    sourceId?: string;
    notes?: string;
    actorId?: string | null;
  }
) {
  const customer = await tx.customer.findFirst({
    where: { id: input.customerId, businessId: input.businessId, isMerged: false },
  });
  if (!customer) {
    throw new CustomerCrmError("Customer not found.", 404, "NOT_FOUND");
  }

  const delta = Math.trunc(Number(input.deltaPoints));
  if (!Number.isFinite(delta) || delta === 0) {
    throw new CustomerCrmError("deltaPoints must be a non-zero integer.", 400, "VALIDATION_ERROR");
  }

  const signedDelta = input.txnType === "REDEEM" ? -Math.abs(delta) : delta;
  const nextPoints = Number(customer.loyaltyPoints || 0) + signedDelta;
  if (nextPoints < 0) {
    throw new CustomerCrmError(
      `Insufficient loyalty points: available ${customer.loyaltyPoints}, requested change ${signedDelta}.`,
      409,
      "CONFLICT"
    );
  }

  const ledgerRow = await tx.loyaltyPointTransaction.create({
    data: {
      businessId: input.businessId,
      customerId: customer.id,
      deltaPoints: signedDelta,
      txnType: input.txnType,
      sourceType: input.sourceType || "MANUAL",
      sourceId: input.sourceId || null,
      notes: input.notes || null,
      actorId: input.actorId || null,
    },
  });

  const updatedCustomer = await tx.customer.update({
    where: { id: customer.id },
    data: { loyaltyPoints: nextPoints },
  });

  return { customer: updatedCustomer, ledgerEntry: ledgerRow };
}
