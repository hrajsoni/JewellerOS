import {
  generateOpaquePublicToken,
  hashPublicToken,
} from "@/lib/catalogue/shareService";

export class ExternalPortalError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "EXTERNAL_PORTAL_ERROR") {
    super(message);
    this.name = "ExternalPortalError";
    this.status = status;
    this.code = code;
  }
}

export async function issueRepairTrackingTokenInTx(
  tx: any,
  input: { businessId: string; repairJobId: string; publicNotes?: string }
) {
  const repair = await tx.repairJob.findFirst({
    where: { id: input.repairJobId, businessId: input.businessId },
  });
  if (!repair) {
    throw new ExternalPortalError("Repair job not found.", 404, "NOT_FOUND");
  }
  const { rawToken, tokenHash } = generateOpaquePublicToken();
  const updated = await tx.repairJob.update({
    where: { id: repair.id },
    data: {
      trackingTokenHash: tokenHash,
      ...(input.publicNotes !== undefined ? { publicNotes: input.publicNotes } : {}),
    },
  });
  return { repair: updated, trackingToken: rawToken };
}

export async function getPublicRepairStatusInTx(tx: any, rawToken: string) {
  const tokenHash = hashPublicToken(rawToken);
  const repair = await tx.repairJob.findFirst({
    where: { trackingTokenHash: tokenHash },
    include: {
      business: { select: { name: true, city: true, phone: true } },
    },
  });
  if (!repair) {
    throw new ExternalPortalError("Repair tracking link not found or revoked.", 404, "NOT_FOUND");
  }

  const rawPhone = String(repair.customerPhone || "");
  const maskedPhone =
    rawPhone.length >= 4 ? `${"*".repeat(Math.max(2, rawPhone.length - 4))}${rawPhone.slice(-4)}` : "****";

  return {
    repairNumber: repair.repairNumber,
    ornamentName: repair.ornamentName,
    intakeGrossWeight: Number(repair.intakeGrossWeight),
    status: repair.status,
    intakeDate: repair.intakeDate,
    deliveryPromiseDate: repair.deliveryPromiseDate,
    deliveredAt: repair.deliveredAt,
    estimatedCostInr: Number(repair.estimatedCost),
    advancePaidInr: Number(repair.advancePaid),
    publicNotes: repair.publicNotes || repair.agreedServices || null,
    customerFirstName: String(repair.customerName || "Customer").split(" ")[0],
    maskedPhone,
    showroom: {
      name: repair.business?.name || "Showroom",
      city: repair.business?.city || "",
      phone: repair.business?.phone || "",
    },
  };
}

export async function issueKarigarPortalTokenInTx(
  tx: any,
  input: {
    businessId: string;
    karigarId: string;
    label?: string;
    expiresInDays?: number;
    createdById?: string | null;
  }
) {
  const karigar = await tx.karigar.findFirst({
    where: { id: input.karigarId, businessId: input.businessId },
  });
  if (!karigar) {
    throw new ExternalPortalError("Karigar artisan not found.", 404, "NOT_FOUND");
  }

  const { rawToken, tokenHash } = generateOpaquePublicToken();
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 86400000)
      : new Date(Date.now() + 90 * 86400000);

  const tokenRecord = await tx.karigarPortalToken.create({
    data: {
      businessId: input.businessId,
      karigarId: karigar.id,
      tokenHash,
      label: String(input.label || `${karigar.name} Workshop Portal`).slice(0, 100),
      expiresAt,
      createdById: input.createdById || null,
    },
  });

  return { tokenRecord, portalToken: rawToken };
}

export async function resolveKarigarPortalSessionInTx(tx: any, rawToken: string, now = new Date()) {
  const tokenHash = hashPublicToken(rawToken);
  const tok = await tx.karigarPortalToken.findFirst({
    where: { tokenHash },
    include: {
      business: { select: { name: true, city: true } },
    },
  });

  if (!tok) {
    throw new ExternalPortalError("Invalid Karigar portal token.", 401, "UNAUTHORIZED");
  }
  if (tok.isRevoked) {
    throw new ExternalPortalError("Karigar portal access has been revoked.", 403, "FORBIDDEN");
  }
  if (tok.expiresAt && new Date(tok.expiresAt).getTime() <= now.getTime()) {
    throw new ExternalPortalError("Karigar portal link has expired.", 401, "UNAUTHORIZED");
  }

  const karigar = await tx.karigar.findFirst({
    where: { id: tok.karigarId, businessId: tok.businessId },
    select: {
      id: true,
      name: true,
      workshopCity: true,
      specialty: true,
      pureGoldBalanceGrams: true,
      pureSilverBalance: true,
    },
  });
  if (!karigar) {
    throw new ExternalPortalError("Linked artisan profile not found.", 404, "NOT_FOUND");
  }

  const jobCards = await tx.jobCard.findMany({
    where: { businessId: tok.businessId, karigarId: tok.karigarId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      jobNumber: true,
      title: true,
      category: true,
      metal: true,
      targetPurity: true,
      expectedNetWeightGrams: true,
      issuedFineWeightGrams: true,
      returnedFineWeightGrams: true,
      dueDate: true,
      status: true,
      notes: true,
    },
  });

  const updates = tx.karigarJobProgressUpdate?.findMany
    ? await tx.karigarJobProgressUpdate.findMany({
        where: { businessId: tok.businessId, karigarId: tok.karigarId },
        orderBy: { createdAt: "desc" },
        take: 40,
      })
    : [];

  return {
    showroomName: tok.business?.name || "Showroom",
    karigar: {
      id: karigar.id,
      name: karigar.name,
      workshopCity: karigar.workshopCity,
      specialty: karigar.specialty,
      pureGoldBalanceGrams: Number(karigar.pureGoldBalanceGrams),
      pureSilverBalance: Number(karigar.pureSilverBalance),
    },
    jobCards,
    updates,
    businessId: tok.businessId,
  };
}

export async function submitKarigarPortalProgressInTx(
  tx: any,
  input: {
    rawToken: string;
    jobCardId: string;
    stage: "casting" | "filing_polishing" | "stone_setting" | "hallmarking_ready" | "ready_for_pickup";
    note?: string;
  },
  now = new Date()
) {
  const ctx = await resolveKarigarPortalSessionInTx(tx, input.rawToken, now);

  // Strict artisan & tenant ownership check — cannot update another karigar's or showroom's job card!
  const jobCard = await tx.jobCard.findFirst({
    where: {
      id: input.jobCardId,
      businessId: ctx.businessId,
      karigarId: ctx.karigar.id,
    },
  });
  if (!jobCard) {
    throw new ExternalPortalError(
      "Forbidden: Job card does not belong to this artisan workshop.",
      403,
      "FORBIDDEN"
    );
  }

  const updateRow = await tx.karigarJobProgressUpdate.create({
    data: {
      businessId: ctx.businessId,
      karigarId: ctx.karigar.id,
      jobCardId: jobCard.id,
      stage: input.stage,
      note: input.note ? String(input.note).trim().slice(0, 400) : null,
      updatedByActor: `Karigar Portal (${ctx.karigar.name})`,
    },
  });

  if (jobCard.status === "created") {
    await tx.jobCard.update({
      where: { id: jobCard.id },
      data: { status: "in_production" },
    });
  }

  return updateRow;
}
