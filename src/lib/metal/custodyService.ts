import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { GOLD_PURITY_FACTORS, SILVER_PURITY_FACTORS } from "@/modules/pricing/engine";
import type { GoldPurityKey, SilverPurityKey } from "@/modules/pricing/types";

export type CustodyLocation =
  | "VAULT"
  | "SHOWCASE"
  | "KARIGAR"
  | "GIRVI_CUSTODY"
  | "REPAIR_BENCH"
  | "WHOLESALE_MEMO"
  | "MELTING_SCRAP"
  | "EXTERNAL_SOLD"
  | "SUPPLIER_RETURNED";

export type CustodyOwnershipType = "BUSINESS_OWNED" | "CUSTOMER_OWNED";

export type MetalKind =
  | "INWARD"
  | "TRANSFER"
  | "KARIGAR_ISSUE"
  | "KARIGAR_RETURN"
  | "SCRAP_CONVERSION"
  | "SALE"
  | "SALES_RETURN"
  | "OLD_GOLD_INTAKE"
  | "GIRVI_PLEDGE_IN"
  | "GIRVI_PLEDGE_RELEASE"
  | "REPAIR_IN"
  | "REPAIR_DELIVER"
  | "WHOLESALE_MEMO_OUT"
  | "WHOLESALE_MEMO_RETURN"
  | "WHOLESALE_MEMO_SALE"
  | "AUDIT_ADJUSTMENT"
  | "ASSAY_ADJUSTMENT"
  | "REVERSAL";

export const BUSINESS_CUSTODY_LOCATIONS: CustodyLocation[] = [
  "VAULT",
  "SHOWCASE",
  "KARIGAR",
  "WHOLESALE_MEMO",
  "MELTING_SCRAP",
];

export const CUSTOMER_CUSTODY_LOCATIONS: CustodyLocation[] = [
  "GIRVI_CUSTODY",
  "REPAIR_BENCH",
];

export class MetalCustodyError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "METAL_CUSTODY_ERROR") {
    super(message);
    this.name = "MetalCustodyError";
    this.status = status;
    this.code = code;
  }
}

export function dec3(val: any): Decimal {
  const d = new Decimal(val === null || val === undefined || val === "" ? 0 : String(val));
  if (!d.isFinite()) {
    throw new MetalCustodyError("Non-finite weight encountered in precious-metal ledger.", 400, "VALIDATION_ERROR");
  }
  return d.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function resolveFinenessRatio(metal: "GOLD" | "SILVER" | string, purityKey?: string | null): Decimal {
  const normMetal = String(metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
  const key = String(purityKey || (normMetal === "SILVER" ? "925" : "22K")).trim();

  if (normMetal === "GOLD" && key in GOLD_PURITY_FACTORS) {
    return GOLD_PURITY_FACTORS[key as GoldPurityKey].toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
  }
  if (normMetal === "SILVER" && key in SILVER_PURITY_FACTORS) {
    return SILVER_PURITY_FACTORS[key as SilverPurityKey].toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
  }

  // Handle percentage strings like "91.6%" or "75.5" or hallmark codes like "750"
  const cleaned = key.replace(/%/g, "").trim();
  const num = Number(cleaned);
  if (Number.isFinite(num) && num > 0) {
    if (num <= 1) {
      return new Decimal(num).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    }
    if (num <= 100) {
      return new Decimal(num).dividedBy(100).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    }
    if (num <= 1000) {
      return new Decimal(num).dividedBy(1000).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    }
  }

  return (normMetal === "SILVER" ? SILVER_PURITY_FACTORS["925"] : GOLD_PURITY_FACTORS["22K"]).toDecimalPlaces(
    6,
    Decimal.ROUND_HALF_UP
  );
}

export function computeFineWeightFromNet(
  netWeightGrams: number | string | Decimal,
  metal: "GOLD" | "SILVER" | string,
  purityKey?: string | null,
  explicitFineWeight?: number | string | Decimal | null
): { net: Decimal; fine: Decimal; finenessRatio: Decimal } {
  const net = dec3(netWeightGrams);
  const finenessRatio = resolveFinenessRatio(metal, purityKey);
  if (explicitFineWeight !== undefined && explicitFineWeight !== null && explicitFineWeight !== "") {
    const explicit = dec3(explicitFineWeight);
    if (explicit.abs().gt(0)) {
      return { net, fine: explicit, finenessRatio };
    }
  }
  const fine = net.times(finenessRatio).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  return { net, fine, finenessRatio };
}

export function inferCustodyLocationFromTray(
  status?: string | null,
  trayLocation?: string | null
): CustodyLocation {
  const st = String(status || "").toUpperCase();
  if (st === "WITH_KARIGAR") return "KARIGAR";
  if (st === "ON_MEMO") return "WHOLESALE_MEMO";
  if (st === "IN_REPAIR") return "REPAIR_BENCH";
  if (st === "SOLD") return "EXTERNAL_SOLD";
  if (st === "RETURNED_TO_SUPPLIER") return "SUPPLIER_RETURNED";
  if (st === "IN_VAULT") return "VAULT";

  const tray = String(trayLocation || "").toLowerCase();
  if (tray.includes("melt") || tray.includes("scrap")) return "MELTING_SCRAP";
  if (tray.includes("vault") || tray.includes("safe") || tray.includes("locker")) return "VAULT";
  return "SHOWCASE";
}

export interface RecordMetalMovementInput {
  businessId: string;
  branchId?: string | null;
  custodyLocation: CustodyLocation;
  ownershipType?: CustodyOwnershipType;
  metal: "GOLD" | "SILVER" | string;
  purityKey?: string | null;
  grossWeightDelta: number | string | Decimal;
  netWeightDelta: number | string | Decimal;
  fineWeightDelta?: number | string | Decimal | null;
  movementKind: MetalKind;
  pairGroupId?: string | null;
  stockItemId?: string | null;
  sourceType: string;
  sourceId: string;
  reversesMovementId?: string | null;
  actorId?: string | null;
  notes?: string | null;
  occurredAt?: Date;
}

function hasCustodyDelegate(tx: any): boolean {
  return Boolean(tx?.metalCustodyMovement && typeof tx.metalCustodyMovement.create === "function");
}

export async function recordMetalMovementInTx(
  tx: any,
  input: RecordMetalMovementInput
): Promise<any | null> {
  if (!hasCustodyDelegate(tx)) return null;

  const metalNorm: "GOLD" | "SILVER" =
    String(input.metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
  const purityKey = String(input.purityKey || (metalNorm === "SILVER" ? "925" : "22K")).slice(0, 20);
  const gross = dec3(input.grossWeightDelta);
  const { net, fine, finenessRatio } = computeFineWeightFromNet(
    input.netWeightDelta,
    metalNorm,
    purityKey,
    input.fineWeightDelta
  );

  if (gross.eq(0) && net.eq(0) && fine.eq(0)) {
    return null;
  }

  return tx.metalCustodyMovement.create({
    data: {
      businessId: input.businessId,
      branchId: input.branchId || null,
      custodyLocation: input.custodyLocation,
      ownershipType: input.ownershipType || "BUSINESS_OWNED",
      metal: metalNorm,
      purityKey,
      finenessRatio: new Prisma.Decimal(finenessRatio.toFixed(6)),
      grossWeightDelta: new Prisma.Decimal(gross.toFixed(3)),
      netWeightDelta: new Prisma.Decimal(net.toFixed(3)),
      fineWeightDelta: new Prisma.Decimal(fine.toFixed(3)),
      movementKind: input.movementKind,
      pairGroupId: input.pairGroupId || null,
      stockItemId: input.stockItemId || null,
      sourceType: String(input.sourceType).slice(0, 50),
      sourceId: String(input.sourceId).slice(0, 100),
      reversesMovementId: input.reversesMovementId || null,
      actorId: input.actorId || null,
      notes: input.notes || null,
      occurredAt: input.occurredAt || new Date(),
    },
  });
}

export interface RecordMetalTransferPairInput {
  businessId: string;
  branchId?: string | null;
  fromLocation: CustodyLocation;
  toLocation: CustodyLocation;
  fromOwnershipType?: CustodyOwnershipType;
  toOwnershipType?: CustodyOwnershipType;
  metal: "GOLD" | "SILVER" | string;
  purityKey?: string | null;
  grossWeight: number | string | Decimal;
  netWeight: number | string | Decimal;
  fineWeight?: number | string | Decimal | null;
  movementKind: MetalKind;
  stockItemId?: string | null;
  sourceType: string;
  sourceId: string;
  actorId?: string | null;
  notes?: string | null;
  occurredAt?: Date;
}

/**
 * Records a balanced atomic pair of precious-metal custody movements (Outflow from source,
 * Inflow into destination) with a shared pairGroupId so internal transfers never double-count metal.
 */
export async function recordMetalTransferPairInTx(
  tx: any,
  input: RecordMetalTransferPairInput
): Promise<{ pairGroupId: string; outflow: any; inflow: any } | null> {
  if (!hasCustodyDelegate(tx)) return null;

  const metalNorm: "GOLD" | "SILVER" =
    String(input.metal || "GOLD").toUpperCase() === "SILVER" ? "SILVER" : "GOLD";
  const purityKey = String(input.purityKey || (metalNorm === "SILVER" ? "925" : "22K")).slice(0, 20);
  const grossAbs = dec3(input.grossWeight).abs();
  const netAbsRaw = dec3(input.netWeight).abs();
  const { net: netAbs, fine: fineAbs, finenessRatio } = computeFineWeightFromNet(
    netAbsRaw,
    metalNorm,
    purityKey,
    input.fineWeight ? dec3(input.fineWeight).abs() : null
  );

  if (grossAbs.eq(0) && netAbs.eq(0) && fineAbs.eq(0)) {
    return null;
  }

  const pairGroupId = `pair-${input.sourceType}-${input.sourceId}-${Date.now()}-${Math.floor(
    Math.random() * 1000
  )}`.slice(0, 100);
  const occurredAt = input.occurredAt || new Date();

  const outflow = await tx.metalCustodyMovement.create({
    data: {
      businessId: input.businessId,
      branchId: input.branchId || null,
      custodyLocation: input.fromLocation,
      ownershipType: input.fromOwnershipType || "BUSINESS_OWNED",
      metal: metalNorm,
      purityKey,
      finenessRatio: new Prisma.Decimal(finenessRatio.toFixed(6)),
      grossWeightDelta: new Prisma.Decimal(grossAbs.negated().toFixed(3)),
      netWeightDelta: new Prisma.Decimal(netAbs.negated().toFixed(3)),
      fineWeightDelta: new Prisma.Decimal(fineAbs.negated().toFixed(3)),
      movementKind: input.movementKind,
      pairGroupId,
      stockItemId: input.stockItemId || null,
      sourceType: String(input.sourceType).slice(0, 50),
      sourceId: String(input.sourceId).slice(0, 100),
      actorId: input.actorId || null,
      notes: input.notes ? `[OUT ${input.fromLocation} -> ${input.toLocation}] ${input.notes}` : null,
      occurredAt,
    },
  });

  const inflow = await tx.metalCustodyMovement.create({
    data: {
      businessId: input.businessId,
      branchId: input.branchId || null,
      custodyLocation: input.toLocation,
      ownershipType: input.toOwnershipType || input.fromOwnershipType || "BUSINESS_OWNED",
      metal: metalNorm,
      purityKey,
      finenessRatio: new Prisma.Decimal(finenessRatio.toFixed(6)),
      grossWeightDelta: new Prisma.Decimal(grossAbs.toFixed(3)),
      netWeightDelta: new Prisma.Decimal(netAbs.toFixed(3)),
      fineWeightDelta: new Prisma.Decimal(fineAbs.toFixed(3)),
      movementKind: input.movementKind,
      pairGroupId,
      stockItemId: input.stockItemId || null,
      sourceType: String(input.sourceType).slice(0, 50),
      sourceId: String(input.sourceId).slice(0, 100),
      actorId: input.actorId || null,
      notes: input.notes ? `[IN ${input.fromLocation} -> ${input.toLocation}] ${input.notes}` : null,
      occurredAt,
    },
  });

  return { pairGroupId, outflow, inflow };
}

export async function reverseMetalMovementInTx(
  tx: any,
  input: {
    businessId: string;
    movementId: string;
    actorId?: string | null;
    reason: string;
  }
): Promise<{ reversedMovements: any[] }> {
  if (!hasCustodyDelegate(tx)) {
    throw new MetalCustodyError("Metal custody ledger unavailable.", 500);
  }

  const target = await tx.metalCustodyMovement.findFirst({
    where: { id: input.movementId, businessId: input.businessId },
  });
  if (!target) {
    throw new MetalCustodyError("Custody movement not found.", 404, "NOT_FOUND");
  }
  if (target.movementKind === "REVERSAL") {
    throw new MetalCustodyError("Cannot reverse a reversal entry; inspect the original movement.", 409, "CONFLICT");
  }

  const targetsToReverse = target.pairGroupId
    ? await tx.metalCustodyMovement.findMany({
        where: { businessId: input.businessId, pairGroupId: target.pairGroupId },
      })
    : [target];

  const targetIds = targetsToReverse.map((m: any) => m.id);
  const existingReversals = await tx.metalCustodyMovement.findMany({
    where: {
      businessId: input.businessId,
      reversesMovementId: { in: targetIds },
    },
    select: { reversesMovementId: true },
  });
  if (existingReversals.length > 0) {
    throw new MetalCustodyError("Metal custody movement was already reversed.", 409, "CONFLICT");
  }

  const reversedMovements: any[] = [];
  const revPairGroup = target.pairGroupId ? `rev-${target.pairGroupId}`.slice(0, 100) : null;

  for (const row of targetsToReverse) {
    const rev = await tx.metalCustodyMovement.create({
      data: {
        businessId: input.businessId,
        branchId: row.branchId,
        custodyLocation: row.custodyLocation,
        ownershipType: row.ownershipType,
        metal: row.metal,
        purityKey: row.purityKey,
        finenessRatio: row.finenessRatio,
        grossWeightDelta: new Prisma.Decimal(dec3(row.grossWeightDelta).negated().toFixed(3)),
        netWeightDelta: new Prisma.Decimal(dec3(row.netWeightDelta).negated().toFixed(3)),
        fineWeightDelta: new Prisma.Decimal(dec3(row.fineWeightDelta).negated().toFixed(3)),
        movementKind: "REVERSAL",
        pairGroupId: revPairGroup,
        stockItemId: row.stockItemId,
        sourceType: "REVERSAL",
        sourceId: row.id,
        reversesMovementId: row.id,
        actorId: input.actorId || null,
        notes: `Reversal of ${row.movementKind} (${row.sourceType}:${row.sourceId}): ${input.reason}`,
      },
    });
    reversedMovements.push(rev);
  }

  return { reversedMovements };
}

export interface CustodyBucketBalance {
  ownershipType: CustodyOwnershipType;
  custodyLocation: CustodyLocation;
  metal: "GOLD" | "SILVER";
  grossGrams: number;
  netGrams: number;
  fineGrams: number;
}

export interface CustodySummaryReport {
  buckets: CustodyBucketBalance[];
  businessOwnedTotals: {
    goldGrossGrams: number;
    goldNetGrams: number;
    goldFineGrams: number;
    silverGrossGrams: number;
    silverNetGrams: number;
    silverFineGrams: number;
  };
  customerOwnedTotals: {
    goldGrossGrams: number;
    goldNetGrams: number;
    goldFineGrams: number;
    silverGrossGrams: number;
    silverNetGrams: number;
    silverFineGrams: number;
  };
  externalFlowTotals: {
    soldGoldFineGrams: number;
    soldSilverFineGrams: number;
    supplierReturnedGoldFineGrams: number;
    supplierReturnedSilverFineGrams: number;
  };
}

export function computeCustodyBalances(
  movements: Array<{
    ownershipType: string;
    custodyLocation: string;
    metal: string;
    grossWeightDelta: any;
    netWeightDelta: any;
    fineWeightDelta: any;
  }>
): CustodySummaryReport {
  const map = new Map<
    string,
    {
      ownershipType: CustodyOwnershipType;
      custodyLocation: CustodyLocation;
      metal: "GOLD" | "SILVER";
      gross: Decimal;
      net: Decimal;
      fine: Decimal;
    }
  >();

  for (const m of movements) {
    const ownershipType: CustodyOwnershipType =
      m.ownershipType === "CUSTOMER_OWNED" ? "CUSTOMER_OWNED" : "BUSINESS_OWNED";
    const custodyLocation = m.custodyLocation as CustodyLocation;
    const metal: "GOLD" | "SILVER" = m.metal === "SILVER" ? "SILVER" : "GOLD";
    const key = `${ownershipType}::${custodyLocation}::${metal}`;

    const entry = map.get(key) || {
      ownershipType,
      custodyLocation,
      metal,
      gross: new Decimal(0),
      net: new Decimal(0),
      fine: new Decimal(0),
    };
    entry.gross = entry.gross.plus(dec3(m.grossWeightDelta));
    entry.net = entry.net.plus(dec3(m.netWeightDelta));
    entry.fine = entry.fine.plus(dec3(m.fineWeightDelta));
    map.set(key, entry);
  }

  const buckets: CustodyBucketBalance[] = Array.from(map.values())
    .map((b) => ({
      ownershipType: b.ownershipType,
      custodyLocation: b.custodyLocation,
      metal: b.metal,
      grossGrams: b.gross.toDecimalPlaces(3).toNumber(),
      netGrams: b.net.toDecimalPlaces(3).toNumber(),
      fineGrams: b.fine.toDecimalPlaces(3).toNumber(),
    }))
    .sort((a, b) =>
      `${a.ownershipType}:${a.custodyLocation}:${a.metal}`.localeCompare(
        `${b.ownershipType}:${b.custodyLocation}:${b.metal}`
      )
    );

  const sumBy = (
    pred: (b: CustodyBucketBalance) => boolean,
    field: "grossGrams" | "netGrams" | "fineGrams"
  ): number =>
    buckets
      .filter(pred)
      .reduce((acc, b) => acc.plus(b[field]), new Decimal(0))
      .toDecimalPlaces(3)
      .toNumber();

  const isBizActive = (b: CustodyBucketBalance) =>
    b.ownershipType === "BUSINESS_OWNED" &&
    BUSINESS_CUSTODY_LOCATIONS.includes(b.custodyLocation);

  const isCustActive = (b: CustodyBucketBalance) =>
    b.ownershipType === "CUSTOMER_OWNED" &&
    CUSTOMER_CUSTODY_LOCATIONS.includes(b.custodyLocation);

  return {
    buckets,
    businessOwnedTotals: {
      goldGrossGrams: sumBy((b) => isBizActive(b) && b.metal === "GOLD", "grossGrams"),
      goldNetGrams: sumBy((b) => isBizActive(b) && b.metal === "GOLD", "netGrams"),
      goldFineGrams: sumBy((b) => isBizActive(b) && b.metal === "GOLD", "fineGrams"),
      silverGrossGrams: sumBy((b) => isBizActive(b) && b.metal === "SILVER", "grossGrams"),
      silverNetGrams: sumBy((b) => isBizActive(b) && b.metal === "SILVER", "netGrams"),
      silverFineGrams: sumBy((b) => isBizActive(b) && b.metal === "SILVER", "fineGrams"),
    },
    customerOwnedTotals: {
      goldGrossGrams: sumBy((b) => isCustActive(b) && b.metal === "GOLD", "grossGrams"),
      goldNetGrams: sumBy((b) => isCustActive(b) && b.metal === "GOLD", "netGrams"),
      goldFineGrams: sumBy((b) => isCustActive(b) && b.metal === "GOLD", "fineGrams"),
      silverGrossGrams: sumBy((b) => isCustActive(b) && b.metal === "SILVER", "grossGrams"),
      silverNetGrams: sumBy((b) => isCustActive(b) && b.metal === "SILVER", "netGrams"),
      silverFineGrams: sumBy((b) => isCustActive(b) && b.metal === "SILVER", "fineGrams"),
    },
    externalFlowTotals: {
      soldGoldFineGrams: sumBy(
        (b) => b.custodyLocation === "EXTERNAL_SOLD" && b.metal === "GOLD",
        "fineGrams"
      ),
      soldSilverFineGrams: sumBy(
        (b) => b.custodyLocation === "EXTERNAL_SOLD" && b.metal === "SILVER",
        "fineGrams"
      ),
      supplierReturnedGoldFineGrams: sumBy(
        (b) => b.custodyLocation === "SUPPLIER_RETURNED" && b.metal === "GOLD",
        "fineGrams"
      ),
      supplierReturnedSilverFineGrams: sumBy(
        (b) => b.custodyLocation === "SUPPLIER_RETURNED" && b.metal === "SILVER",
        "fineGrams"
      ),
    },
  };
}

export interface CustodyReconciliationRow {
  bucket: string;
  metal: "GOLD" | "SILVER";
  ownershipType: CustodyOwnershipType;
  ledgerFineGrams: number;
  operationalFineGrams: number;
  varianceGrams: number;
  status: "MATCHED" | "VARIANCE";
}

export async function reconcileCustodyFromSourcesInTx(
  tx: any,
  businessId: string,
  branchId?: string | null
): Promise<CustodyReconciliationRow[]> {
  const movementWhere: any = { businessId };
  if (branchId) movementWhere.branchId = branchId;

  const movements = hasCustodyDelegate(tx)
    ? await tx.metalCustodyMovement.findMany({
        where: movementWhere,
        select: {
          ownershipType: true,
          custodyLocation: true,
          metal: true,
          grossWeightDelta: true,
          netWeightDelta: true,
          fineWeightDelta: true,
        },
      })
    : [];
  const summary = computeCustodyBalances(movements);

  const ledgerVal = (
    ownership: CustodyOwnershipType,
    locs: CustodyLocation[],
    metal: "GOLD" | "SILVER"
  ) =>
    summary.buckets
      .filter((b) => b.ownershipType === ownership && locs.includes(b.custodyLocation) && b.metal === metal)
      .reduce((acc, b) => acc.plus(b.fineGrams), new Decimal(0))
      .toDecimalPlaces(3)
      .toNumber();

  // Operational sources
  const stockWhere: any = {
    businessId,
    status: { in: ["IN_SHOWCASE", "IN_VAULT", "RESERVED", "DAMAGED"] },
  };
  if (branchId) stockWhere.branchId = branchId;
  const activeStock = tx.stockItem?.findMany
    ? await tx.stockItem.findMany({
        where: stockWhere,
        select: { metal: true, fineGoldEq: true, netWeight: true, purityKey: true },
      })
    : [];

  const karigars = tx.karigar?.findMany
    ? await tx.karigar.findMany({
        where: { businessId },
        select: { pureGoldBalanceGrams: true, pureSilverBalance: true },
      })
    : [];

  const memoItems = tx.consignmentMemoItem?.findMany
    ? await tx.consignmentMemoItem.findMany({
        where: { status: "on_memo", memo: { businessId } },
        select: { metal: true, fineWeight: true, netWeight: true, purity: true },
      })
    : [];

  const activeGirvis = tx.girviLoan?.findMany
    ? await tx.girviLoan.findMany({
        where: { businessId, status: "ACTIVE" },
        select: { pledgedOrnaments: { select: { metal: true, fineWeight: true, netWeight: true, purity: true } } },
      })
    : [];

  const activeRepairs = tx.repairJob?.findMany
    ? await tx.repairJob.findMany({
        where: { businessId, status: { notIn: ["delivered", "cancelled"] } },
        select: { intakeGrossWeight: true },
      })
    : [];

  const opStockFine = (metal: "GOLD" | "SILVER") =>
    activeStock
      .filter((s: any) => (s.metal === "SILVER" ? "SILVER" : "GOLD") === metal)
      .reduce((acc: Decimal, s: any) => {
        const { fine } = computeFineWeightFromNet(s.netWeight || 0, metal, s.purityKey, s.fineGoldEq);
        return acc.plus(fine);
      }, new Decimal(0))
      .toDecimalPlaces(3)
      .toNumber();

  const opKarigarFine = (metal: "GOLD" | "SILVER") =>
    karigars
      .reduce(
        (acc: Decimal, k: any) =>
          acc.plus(dec3(metal === "SILVER" ? k.pureSilverBalance : k.pureGoldBalanceGrams)),
        new Decimal(0)
      )
      .toDecimalPlaces(3)
      .toNumber();

  const opMemoFine = (metal: "GOLD" | "SILVER") =>
    memoItems
      .filter((it: any) => (it.metal === "SILVER" ? "SILVER" : "GOLD") === metal)
      .reduce((acc: Decimal, it: any) => {
        const { fine } = computeFineWeightFromNet(it.netWeight || 0, metal, it.purity, it.fineWeight);
        return acc.plus(fine);
      }, new Decimal(0))
      .toDecimalPlaces(3)
      .toNumber();

  const opGirviFine = (metal: "GOLD" | "SILVER") =>
    activeGirvis
      .flatMap((g: any) => g.pledgedOrnaments || [])
      .filter((o: any) => (o.metal === "SILVER" ? "SILVER" : "GOLD") === metal)
      .reduce((acc: Decimal, o: any) => {
        const { fine } = computeFineWeightFromNet(o.netWeight || 0, metal, o.purity, o.fineWeight);
        return acc.plus(fine);
      }, new Decimal(0))
      .toDecimalPlaces(3)
      .toNumber();

  const opRepairFineGold = activeRepairs
    .reduce((acc: Decimal, r: any) => acc.plus(dec3(r.intakeGrossWeight || 0)), new Decimal(0))
    .toDecimalPlaces(3)
    .toNumber();

  const rows: CustodyReconciliationRow[] = [];
  const pushRow = (
    bucket: string,
    metal: "GOLD" | "SILVER",
    ownershipType: CustodyOwnershipType,
    ledgerFineGrams: number,
    operationalFineGrams: number
  ) => {
    const varianceGrams = new Decimal(ledgerFineGrams)
      .minus(operationalFineGrams)
      .toDecimalPlaces(3)
      .toNumber();
    rows.push({
      bucket,
      metal,
      ownershipType,
      ledgerFineGrams,
      operationalFineGrams,
      varianceGrams,
      status: Math.abs(varianceGrams) <= 0.01 ? "MATCHED" : "VARIANCE",
    });
  };

  for (const metal of ["GOLD", "SILVER"] as const) {
    pushRow(
      "Showroom + Vault + Scrap Stock",
      metal,
      "BUSINESS_OWNED",
      ledgerVal("BUSINESS_OWNED", ["VAULT", "SHOWCASE", "MELTING_SCRAP"], metal),
      opStockFine(metal)
    );
    pushRow(
      "Karigar Metal Custody",
      metal,
      "BUSINESS_OWNED",
      ledgerVal("BUSINESS_OWNED", ["KARIGAR"], metal),
      opKarigarFine(metal)
    );
    pushRow(
      "Wholesale Dispatch Memos",
      metal,
      "BUSINESS_OWNED",
      ledgerVal("BUSINESS_OWNED", ["WHOLESALE_MEMO"], metal),
      opMemoFine(metal)
    );
    pushRow(
      "Girvi Pledged Customer Ornaments",
      metal,
      "CUSTOMER_OWNED",
      ledgerVal("CUSTOMER_OWNED", ["GIRVI_CUSTODY"], metal),
      opGirviFine(metal)
    );
  }
  pushRow(
    "Repair Workshop Customer Ornaments",
    "GOLD",
    "CUSTOMER_OWNED",
    ledgerVal("CUSTOMER_OWNED", ["REPAIR_BENCH"], "GOLD"),
    opRepairFineGold
  );

  return rows;
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportCustodyLedgerCsv(movements: any[]): string {
  const header = [
    "Occurred At",
    "Movement Kind",
    "Ownership Type",
    "Custody Location",
    "Metal",
    "Purity",
    "Fineness Ratio",
    "Gross Delta (g)",
    "Net Delta (g)",
    "Fine Delta (g)",
    "Source Type",
    "Source ID",
    "Pair Group",
    "Notes",
  ].join(",");

  const lines = movements.map((m) =>
    [
      m.occurredAt instanceof Date ? m.occurredAt.toISOString() : m.occurredAt,
      m.movementKind,
      m.ownershipType,
      m.custodyLocation,
      m.metal,
      m.purityKey,
      m.finenessRatio,
      m.grossWeightDelta,
      m.netWeightDelta,
      m.fineWeightDelta,
      m.sourceType,
      m.sourceId,
      m.pairGroupId || "",
      m.notes || "",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [header, ...lines].join("\n");
}
