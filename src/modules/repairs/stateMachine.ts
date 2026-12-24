import type {
  BookingPricingPolicy,
  BookingRateMode,
  BookingStatus,
  CanonicalRepairStage,
  IntakePhotoRef,
  RepairStatus,
} from "./types";

export class RepairBookingValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  constructor(message: string) {
    super(`VALIDATION_ERROR: ${message}`);
    this.name = "RepairBookingValidationError";
  }
}

export class StateTransitionError extends Error {
  readonly code = "INVALID_STATE_TRANSITION";
  constructor(message: string) {
    super(`INVALID_STATE_TRANSITION: ${message}`);
    this.name = "StateTransitionError";
  }
}

export class DuplicateRedemptionError extends Error {
  readonly code = "DUPLICATE_REDEMPTION";
  constructor(message: string) {
    super(`DUPLICATE_REDEMPTION: ${message}`);
    this.name = "DuplicateRedemptionError";
  }
}

export const REPAIR_STAGE_MAP: Record<string, CanonicalRepairStage> = {
  received: "received",
  in_workshop: "in_workshop",
  in_repair: "in_workshop",
  ready: "ready",
  ready_for_delivery: "ready",
  delivered: "delivered",
  cancelled: "cancelled",
};

export const REPAIR_ALLOWED_TRANSITIONS: Record<CanonicalRepairStage, CanonicalRepairStage[]> = {
  received: ["in_workshop", "cancelled"],
  in_workshop: ["ready", "cancelled"],
  ready: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export const BOOKING_STAGE_MAP: Record<string, BookingStatus> = {
  placed: "booked",
  booked: "booked",
  in_crafting: "in_crafting",
  ready: "ready",
  delivered: "delivered",
  cancelled: "cancelled",
};

export const BOOKING_ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  booked: ["in_crafting", "cancelled"],
  in_crafting: ["ready", "cancelled"],
  ready: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};

export function normalizeRepairStage(status: string | undefined | null): CanonicalRepairStage {
  const key = String(status || "").trim().toLowerCase();
  const stage = REPAIR_STAGE_MAP[key];
  if (!stage) {
    throw new RepairBookingValidationError(`Unknown repair status '${status}'.`);
  }
  return stage;
}

export function isRepairTerminalStatus(status: string | undefined | null): boolean {
  const stage = REPAIR_STAGE_MAP[String(status || "").trim().toLowerCase()];
  return stage === "delivered" || stage === "cancelled";
}

export function assertValidRepairTransition(
  currentStatus: string,
  nextStatus: string
): { fromStage: CanonicalRepairStage; toStage: CanonicalRepairStage; persistedStatus: RepairStatus } {
  const fromStage = normalizeRepairStage(currentStatus);
  const toStage = normalizeRepairStage(nextStatus);

  if (fromStage === "delivered" || fromStage === "cancelled") {
    throw new StateTransitionError(
      `Repair job is already '${fromStage}' and cannot be reopened or transitioned to '${nextStatus}'.`
    );
  }

  const allowed = REPAIR_ALLOWED_TRANSITIONS[fromStage];
  if (!allowed.includes(toStage)) {
    throw new StateTransitionError(
      `Invalid repair transition '${currentStatus}' -> '${nextStatus}'. Allowed next stages: ${
        allowed.length ? allowed.join(", ") : "none (terminal)"
      }.`
    );
  }

  const persistedStatus = String(nextStatus).trim().toLowerCase() as RepairStatus;
  return { fromStage, toStage, persistedStatus };
}

export function normalizeBookingStage(status: string | undefined | null): BookingStatus {
  const key = String(status || "").trim().toLowerCase();
  const stage = BOOKING_STAGE_MAP[key];
  if (!stage) {
    throw new RepairBookingValidationError(`Unknown booking status '${status}'.`);
  }
  return stage;
}

export function isBookingTerminalStatus(status: string | undefined | null): boolean {
  const stage = BOOKING_STAGE_MAP[String(status || "").trim().toLowerCase()];
  return stage === "delivered" || stage === "cancelled";
}

export function assertValidBookingTransition(
  currentStatus: string,
  nextStatus: string
): { fromStage: BookingStatus; toStage: BookingStatus } {
  const fromStage = normalizeBookingStage(currentStatus);
  const toStage = normalizeBookingStage(nextStatus);

  if (fromStage === "delivered" || fromStage === "cancelled") {
    throw new StateTransitionError(
      `Booking order is already '${fromStage}' and cannot be reopened or transitioned to '${nextStatus}'.`
    );
  }

  const allowed = BOOKING_ALLOWED_TRANSITIONS[fromStage];
  if (!allowed.includes(toStage)) {
    throw new StateTransitionError(
      `Invalid booking transition '${currentStatus}' -> '${nextStatus}'. Allowed next stages: ${
        allowed.length ? allowed.join(", ") : "none (terminal)"
      }.`
    );
  }

  return { fromStage, toStage };
}

export function assertBookingRedeemable(booking: {
  orderNumber?: string;
  status: string;
  cancelledAt?: Date | string | null;
  finalInvoiceId?: string | null;
}): void {
  const stage = normalizeBookingStage(booking.status);
  if (stage === "delivered" || booking.finalInvoiceId) {
    throw new DuplicateRedemptionError(
      `Booking ${booking.orderNumber || ""} was already delivered & settled${
        booking.finalInvoiceId ? ` (Invoice ${booking.finalInvoiceId})` : ""
      }.`
    );
  }
  if (stage === "cancelled" || booking.cancelledAt) {
    throw new DuplicateRedemptionError(
      `Booking ${booking.orderNumber || ""} was cancelled and cannot be redeemed or settled.`
    );
  }
}

export function resolveBookingPricingPolicy(input: {
  pricingPolicy?: string | null;
  agreedRateMode?: string | null;
  lockedGoldRatePer10g?: number | string | null;
  fixedGoldRate?: number | string | null;
}): {
  pricingPolicy: BookingPricingPolicy;
  agreedRateMode: BookingRateMode;
  lockedGoldRatePer10g: number | null;
} {
  let policy: BookingPricingPolicy;
  if (input.pricingPolicy !== undefined && input.pricingPolicy !== null && String(input.pricingPolicy).trim() !== "") {
    const raw = String(input.pricingPolicy).trim().toUpperCase();
    if (raw === "LOCKED_RATE" || raw === "RATE_FIXED_AT_BOOKING") {
      policy = "LOCKED_RATE";
    } else if (raw === "DELIVERY_DATE_RATE" || raw === "MARKET_RATE_ON_DELIVERY") {
      policy = "DELIVERY_DATE_RATE";
    } else {
      throw new RepairBookingValidationError(
        `Unsupported pricingPolicy '${input.pricingPolicy}'. Expected LOCKED_RATE or DELIVERY_DATE_RATE.`
      );
    }
  } else if (input.agreedRateMode) {
    if (input.agreedRateMode === "rate_fixed_at_booking") {
      policy = "LOCKED_RATE";
    } else if (input.agreedRateMode === "market_rate_on_delivery") {
      policy = "DELIVERY_DATE_RATE";
    } else {
      throw new RepairBookingValidationError(
        `Unsupported agreedRateMode '${input.agreedRateMode}'.`
      );
    }
  } else {
    policy = "LOCKED_RATE";
  }

  const rawRate = input.lockedGoldRatePer10g ?? input.fixedGoldRate;
  const parsedRate =
    rawRate === undefined || rawRate === null || rawRate === "" ? null : Number(rawRate);

  if (parsedRate !== null && (!Number.isFinite(parsedRate) || parsedRate < 0)) {
    throw new RepairBookingValidationError("lockedGoldRatePer10g must be a valid non-negative number.");
  }

  if (policy === "LOCKED_RATE") {
    if (parsedRate === null || parsedRate <= 0) {
      throw new RepairBookingValidationError(
        "LOCKED_RATE booking policy requires a positive lockedGoldRatePer10g."
      );
    }
    return {
      pricingPolicy: "LOCKED_RATE",
      agreedRateMode: "rate_fixed_at_booking",
      lockedGoldRatePer10g: Number(parsedRate.toFixed(2)),
    };
  }

  if (parsedRate !== null && parsedRate > 0) {
    throw new RepairBookingValidationError(
      "DELIVERY_DATE_RATE booking policy cannot carry a lockedGoldRatePer10g."
    );
  }

  return {
    pricingPolicy: "DELIVERY_DATE_RATE",
    agreedRateMode: "market_rate_on_delivery",
    lockedGoldRatePer10g: null,
  };
}

export function computeBookingGoldEstimate(params: {
  pricingPolicy: BookingPricingPolicy;
  lockedGoldRatePer10g: number | null;
  deliveryDateRatePer10g: number;
  targetGrossWeight: number;
  makingCharges?: number;
}): { effectiveRatePer10g: number; goldValue: number; estimatedTotal: number } {
  const rate =
    params.pricingPolicy === "LOCKED_RATE"
      ? Number(params.lockedGoldRatePer10g || 0)
      : Number(params.deliveryDateRatePer10g || 0);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new RepairBookingValidationError("Effective gold rate per 10g must be positive.");
  }
  const weight = Number(params.targetGrossWeight || 0);
  if (!Number.isFinite(weight) || weight < 0) {
    throw new RepairBookingValidationError("Target gross weight cannot be negative.");
  }
  const goldValue = Number(((weight / 10) * rate).toFixed(2));
  const making = Number(params.makingCharges || 0);
  return {
    effectiveRatePer10g: Number(rate.toFixed(2)),
    goldValue,
    estimatedTotal: Number((goldValue + making).toFixed(2)),
  };
}

export function normalizeIntakePhotos(raw: unknown): IntakePhotoRef[] {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : [];
  const normalized: IntakePhotoRef[] = [];
  for (const item of arr) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) {
        normalized.push({ url: trimmed });
      }
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const url = typeof obj.url === "string" ? obj.url.trim() : "";
      const storageKey = typeof obj.storageKey === "string" ? obj.storageKey.trim() : undefined;
      if (url || storageKey) {
        normalized.push({
          url: url || storageKey || "",
          ...(storageKey ? { storageKey } : {}),
          ...(typeof obj.caption === "string" && obj.caption.trim()
            ? { caption: obj.caption.trim().slice(0, 200) }
            : {}),
          ...(typeof obj.capturedAt === "string" && obj.capturedAt.trim()
            ? { capturedAt: obj.capturedAt.trim() }
            : {}),
        });
      }
    }
  }
  return normalized;
}
