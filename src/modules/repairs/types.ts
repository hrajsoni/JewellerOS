export type RepairStatus =
  | "received"
  | "in_workshop"
  | "in_repair"
  | "ready"
  | "ready_for_delivery"
  | "delivered"
  | "cancelled";

export type CanonicalRepairStage =
  | "received"
  | "in_workshop"
  | "ready"
  | "delivered"
  | "cancelled";

export type RepairType =
  | "solder_joint"
  | "rhodium_polish"
  | "stone_setting"
  | "resizing"
  | "stringing_pearls"
  | "general_repair";

export type CustomerCustodyType = "CUSTOMER_OWNED";

export interface IntakePhotoRef {
  url: string;
  storageKey?: string;
  caption?: string;
  capturedAt?: string;
}

export interface NotificationConsent {
  whatsapp?: boolean;
  email?: boolean;
  capturedAt?: string;
  source?: string;
}

export interface ServicePaymentSummary {
  id: string;
  entityType: "REPAIR" | "BOOKING";
  amount: number;
  paymentMode: string;
  paymentType: "ADVANCE" | "FINAL" | "REFUND";
  voucherNumber?: string;
  paidAt: string;
  notes?: string;
}

export interface RepairJob {
  id: string;
  repairNumber: string; // e.g. "REP-2026-001"
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  ornamentDescription: string;
  metal: "gold" | "silver";
  intakeGrossWeight: number; // in grams
  intakeNetWeight: number;
  conditionNotes: string; // e.g. "Hook broken, 1 diamond missing, polish worn"
  agreedServices?: string;
  intakePhotos?: IntakePhotoRef[];
  repairType: RepairType;
  estimatedCharges: number; // ₹ Labour
  metalAddedGrams: number; // pure metal or solder added in repair
  metalCost: number; // ₹ cost of added metal
  finalCharges: number; // estimatedCharges + metalCost
  advancePaid?: number;
  refundedAmount?: number;
  deliveredGrossWeight?: number;
  assignedKarigarName?: string;
  expectedDeliveryDate: string; // YYYY-MM-DD
  status: RepairStatus;
  deliveryNotes?: string;
  cancelReason?: string;
  cancelledAt?: string;
  custodyType?: CustomerCustodyType;
  isStoreInventory?: false;
  notificationConsent?: NotificationConsent;
  payments?: ServicePaymentSummary[];
  createdAt: string;
  deliveredAt?: string;
}

export interface CreateRepairInput {
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  ornamentDescription: string;
  metal: "gold" | "silver";
  intakeGrossWeight: number;
  intakeNetWeight: number;
  conditionNotes: string;
  agreedServices?: string;
  intakePhotos?: Array<string | IntakePhotoRef>;
  repairType: RepairType;
  estimatedCharges: number;
  metalAddedGrams?: number;
  metalCost?: number;
  advancePaid?: number;
  paymentMode?: string;
  assignedKarigarName?: string;
  expectedDeliveryDate: string;
  notificationConsent?: NotificationConsent;
  idempotencyKey?: string;
}

export interface UpdateRepairStatusInput {
  repairId: string;
  status?: RepairStatus;
  deliveredGrossWeight?: number;
  finalCharges?: number;
  conditionNotes?: string;
  agreedServices?: string;
  intakePhotos?: Array<string | IntakePhotoRef>;
  expectedDeliveryDate?: string;
  deliveryNotes?: string;
  paymentAmount?: number;
  paymentMode?: string;
  cancelReason?: string;
  refundAmount?: number;
  refundMode?: string;
  idempotencyKey?: string;
}

export type BookingRateMode = "rate_fixed_at_booking" | "market_rate_on_delivery";
export type BookingPricingPolicy = "LOCKED_RATE" | "DELIVERY_DATE_RATE";
export type BookingStatus = "booked" | "in_crafting" | "ready" | "delivered" | "cancelled";

export interface CustomBookingOrder {
  id: string;
  bookingNumber: string; // e.g. "ORD-2026-001"
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  title: string;
  category: string;
  targetWeightGrams: number;
  purity: string;
  pricingPolicy?: BookingPricingPolicy;
  agreedRateMode: BookingRateMode;
  fixedGoldRate?: number; // Rate per 10g locked at time of booking
  estimatedTotal: number;
  advanceReceivedAmount: number;
  refundedAmount?: number;
  advancePaymentMode: "Cash" | "UPI" | "Bank" | "OldGold";
  oldGoldWeightCredit?: number; // grams of old gold accepted as advance
  dueDate: string;
  status: BookingStatus;
  notes?: string;
  cancelReason?: string;
  cancelledAt?: string;
  finalInvoiceId?: string;
  custodyType?: CustomerCustodyType;
  isStoreInventory?: false;
  notificationConsent?: NotificationConsent;
  payments?: ServicePaymentSummary[];
  createdAt: string;
  completedAt?: string;
}

export interface CreateBookingInput {
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  title: string;
  category: string;
  targetWeightGrams: number;
  purity: string;
  pricingPolicy?: BookingPricingPolicy;
  agreedRateMode: BookingRateMode;
  fixedGoldRate?: number;
  estimatedTotal: number;
  advanceReceivedAmount: number;
  advancePaymentMode: "Cash" | "UPI" | "Bank" | "OldGold";
  oldGoldWeightCredit?: number;
  dueDate: string;
  notes?: string;
  notificationConsent?: NotificationConsent;
  idempotencyKey?: string;
}

/**
 * Returns true if the repair or booking has passed its promised delivery date
 * while still in a non-terminal status.
 */
export function isOverdueDelivery(
  dueDate: string | Date | undefined | null,
  status: string,
  referenceDate: Date = new Date()
): boolean {
  if (!dueDate) return false;
  if (status === "delivered" || status === "cancelled") return false;
  const dueStr =
    dueDate instanceof Date
      ? dueDate.toISOString().split("T")[0]
      : String(dueDate).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueStr)) return false;
  const refStr = referenceDate.toISOString().split("T")[0];
  return dueStr < refStr;
}

export function getDaysOverdue(
  dueDate: string | Date | undefined | null,
  status: string,
  referenceDate: Date = new Date()
): number {
  if (!isOverdueDelivery(dueDate, status, referenceDate)) return 0;
  const dueStr =
    dueDate instanceof Date
      ? dueDate.toISOString().split("T")[0]
      : String(dueDate).trim().slice(0, 10);
  const refStr = referenceDate.toISOString().split("T")[0];
  const dueMs = Date.parse(`${dueStr}T00:00:00.000Z`);
  const refMs = Date.parse(`${refStr}T00:00:00.000Z`);
  return Math.max(0, Math.round((refMs - dueMs) / 86400000));
}

export function evaluateNotificationConsent(
  record: {
    customerPhone?: string;
    customerEmail?: string;
    notificationConsent?: NotificationConsent;
  },
  channel: "whatsapp" | "email"
): { allowed: boolean; reason?: string; destination?: string } {
  const consent = record.notificationConsent;
  if (channel === "whatsapp") {
    const cleanPhone = String(record.customerPhone || "").replace(/[^0-9]/g, "");
    if (!consent?.whatsapp) {
      return {
        allowed: false,
        reason: "Customer WhatsApp notification consent has not been granted.",
      };
    }
    if (cleanPhone.length < 10) {
      return {
        allowed: false,
        reason: "Valid customer phone number is required for WhatsApp alert.",
      };
    }
    return { allowed: true, destination: cleanPhone };
  }

  const email = String(record.customerEmail || "").trim();
  if (!consent?.email) {
    return {
      allowed: false,
      reason: "Customer email notification consent has not been granted.",
    };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      allowed: false,
      reason: "Valid customer email address is required for email alert.",
    };
  }
  return { allowed: true, destination: email };
}

/**
 * Generate 1-Click WhatsApp Ready for Pickup Notification (गहना तैयार है)
 */
export function generateRepairReadyWhatsAppNotification(
  repair: RepairJob,
  shopName: string
): string {
  const lines = [
    `✨ *${shopName.toUpperCase()} — REPAIR READY FOR PICKUP (गहना तैयार है)*`,
    `🔢 Repair Slip #: *${repair.repairNumber}*`,
    `👤 Customer: *${repair.customerName}*`,
    `💎 Article: *${repair.ornamentDescription}*`,
    `----------------------------------------`,
    `⚖️ Intake Weight: *${repair.intakeGrossWeight.toFixed(3)} g*`,
    repair.deliveredGrossWeight
      ? `⚖️ Delivered Weight: *${repair.deliveredGrossWeight.toFixed(3)} g*`
      : `🛠️ Status: *Repaired, Polished & Cleaned*`,
    `💵 Repair & Labour Charges: *₹${repair.finalCharges.toLocaleString("en-IN")}*`,
    `----------------------------------------`,
    `_Your ornament is safely kept in our counter vault and ready for pickup during showroom hours. Please present this slip at the counter. Thank you!_`,
  ];
  return lines.join("\n");
}

/**
 * Generate 1-Click WhatsApp Booking Order Receipt (कस्टम आभूषण बुकिंग रसीद)
 */
export function generateBookingWhatsAppReceipt(
  booking: CustomBookingOrder,
  shopName: string
): string {
  const balanceDue = Math.max(0, booking.estimatedTotal - booking.advanceReceivedAmount);
  const isLocked =
    booking.pricingPolicy === "LOCKED_RATE" ||
    booking.agreedRateMode === "rate_fixed_at_booking";
  const lines = [
    `💍 *${shopName.toUpperCase()} — CUSTOM ORDER BOOKING RECEIPT (आभूषण बुकिंग रसीद)*`,
    `🔢 Order #: *${booking.bookingNumber}*`,
    `👤 Customer: *${booking.customerName}*`,
    `💎 Ornament: *${booking.title}* [${booking.purity}]`,
    `⚖️ Target Weight: *${booking.targetWeightGrams.toFixed(3)} g*`,
    `📅 Due Date: *${new Date(booking.dueDate).toLocaleDateString("en-IN")}*`,
    `----------------------------------------`,
    `💰 Estimated Amount: *₹${booking.estimatedTotal.toLocaleString("en-IN")}*`,
    `💵 Advance Received: *₹${booking.advanceReceivedAmount.toLocaleString("en-IN")}* (${booking.advancePaymentMode})`,
    booking.oldGoldWeightCredit
      ? `🪙 Old Gold Advance Credit: *${booking.oldGoldWeightCredit.toFixed(3)} g*`
      : ``,
    `⚖️ Balance Payable on Delivery: *₹${balanceDue.toLocaleString("en-IN")}*`,
    isLocked
      ? `🔒 *Gold Rate Locked:* ₹${booking.fixedGoldRate?.toLocaleString("en-IN")}/10g (No price fluctuation risk)`
      : `📊 *Rate Term:* Sarafa market rate prevailing on delivery date`,
    `----------------------------------------`,
    `_We have dispatched the master work order to our goldsmiths. Thank you for placing your order with us!_`,
  ].filter(Boolean);
  return lines.join("\n");
}

export function buildRepairEmailReadinessAlert(
  repair: RepairJob,
  shopName: string
): { subject: string; body: string; mailtoUrl: string | null } {
  const consent = evaluateNotificationConsent(repair, "email");
  const subject = `${shopName}: Your Repair Ornament (${repair.repairNumber}) is Ready for Pickup`;
  const balance = Math.max(0, repair.finalCharges - (repair.advancePaid ?? 0));
  const body = [
    `Dear ${repair.customerName},`,
    ``,
    `Your ornament (${repair.ornamentDescription}) under Repair Slip #${repair.repairNumber} is ready for pickup at ${shopName}.`,
    ``,
    `Intake Weight: ${repair.intakeGrossWeight.toFixed(3)} g`,
    repair.deliveredGrossWeight ? `Delivered Weight: ${repair.deliveredGrossWeight.toFixed(3)} g` : null,
    repair.agreedServices ? `Agreed Services: ${repair.agreedServices}` : null,
    `Total Repair Charges: ₹${repair.finalCharges.toLocaleString("en-IN")}`,
    `Advance Paid: ₹${(repair.advancePaid ?? 0).toLocaleString("en-IN")}`,
    `Balance Due at Pickup: ₹${balance.toLocaleString("en-IN")}`,
    ``,
    `Please bring your repair receipt slip when collecting your ornament.`,
    `Warm regards,`,
    shopName,
  ]
    .filter((line) => line !== null)
    .join("\n");

  if (!consent.allowed || !consent.destination) {
    return { subject, body, mailtoUrl: null };
  }
  return {
    subject,
    body,
    mailtoUrl: `mailto:${encodeURIComponent(consent.destination)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`,
  };
}

export function buildBookingEmailReadinessAlert(
  booking: CustomBookingOrder,
  shopName: string
): { subject: string; body: string; mailtoUrl: string | null } {
  const consent = evaluateNotificationConsent(booking, "email");
  const subject = `${shopName}: Custom Order ${booking.bookingNumber} Update`;
  const balanceDue = Math.max(0, booking.estimatedTotal - booking.advanceReceivedAmount);
  const policyLabel =
    booking.pricingPolicy === "LOCKED_RATE" || booking.agreedRateMode === "rate_fixed_at_booking"
      ? `Locked Gold Rate (₹${booking.fixedGoldRate?.toLocaleString("en-IN")}/10g)`
      : "Delivery-Date Market Rate";
  const body = [
    `Dear ${booking.customerName},`,
    ``,
    `Your custom ornament order #${booking.bookingNumber} (${booking.title}, ${booking.purity}) at ${shopName} is currently: ${booking.status.toUpperCase()}.`,
    ``,
    `Target Weight: ${booking.targetWeightGrams.toFixed(3)} g`,
    `Pricing Policy: ${policyLabel}`,
    `Estimated Total: ₹${booking.estimatedTotal.toLocaleString("en-IN")}`,
    `Advance Paid: ₹${booking.advanceReceivedAmount.toLocaleString("en-IN")}`,
    `Balance Payable: ₹${balanceDue.toLocaleString("en-IN")}`,
    ``,
    `Warm regards,`,
    shopName,
  ].join("\n");

  if (!consent.allowed || !consent.destination) {
    return { subject, body, mailtoUrl: null };
  }
  return {
    subject,
    body,
    mailtoUrl: `mailto:${encodeURIComponent(consent.destination)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`,
  };
}

export function buildConsentAwareWhatsAppUrl(
  record: {
    customerPhone?: string;
    notificationConsent?: NotificationConsent;
  },
  message: string
): string | null {
  const consent = evaluateNotificationConsent(record, "whatsapp");
  if (!consent.allowed || !consent.destination) return null;
  return `https://api.whatsapp.com/send?phone=${consent.destination}&text=${encodeURIComponent(
    message
  )}`;
}
