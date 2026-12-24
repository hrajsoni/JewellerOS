"use client";

import React, { useState } from "react";
import {
  RepairJob,
  RepairStatus,
  RepairType,
  CreateRepairInput,
  UpdateRepairStatusInput,
  CustomBookingOrder,
  CreateBookingInput,
  BookingStatus,
  IntakePhotoRef,
  NotificationConsent,
  isOverdueDelivery,
  getDaysOverdue,
  evaluateNotificationConsent,
  generateRepairReadyWhatsAppNotification,
  generateBookingWhatsAppReceipt,
  buildRepairEmailReadinessAlert,
  buildBookingEmailReadinessAlert,
  buildConsentAwareWhatsAppUrl,
} from "../../modules/repairs/types";
import {
  createRepairJob as storeCreateRepair,
  updateRepairStatus as storeUpdateRepair,
  createBookingOrder as storeCreateBooking,
  updateBookingStatus as storeUpdateBooking,
} from "../../modules/repairs/store";
import { formatINR, formatGrams } from "../../lib/formatters";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassInput } from "../glass/GlassInput";
import { GlassDialog } from "../glass/GlassDialog";
import { PrintableServiceReceipt } from "./PrintableServiceReceipt";
import {
  Wrench,
  Plus,
  Search,
  MessageCircle,
  CheckCircle2,
  Gem,
  AlertCircle,
  Printer,
  Mail,
  ShieldCheck,
  XCircle,
  Camera,
  IndianRupee,
} from "lucide-react";

export interface RepairsManagerProps {
  repairs: RepairJob[];
  bookings: CustomBookingOrder[];
  onCreateRepair?: (input: CreateRepairInput) => Promise<void> | void;
  onUpdateRepairStatus?: (input: UpdateRepairStatusInput) => Promise<void> | void;
  onCreateBooking?: (input: CreateBookingInput) => Promise<void> | void;
  onUpdateBookingStatus?: (
    bookingId: string,
    status: BookingStatus,
    extra?: {
      paymentAmount?: number;
      paymentMode?: string;
      cancelReason?: string;
      refundAmount?: number;
      refundMode?: string;
      action?: string;
    }
  ) => Promise<void> | void;
  shopName: string;
  tenantId?: string;
}

export const RepairsManager: React.FC<RepairsManagerProps> = ({
  repairs: initialRepairs,
  bookings: initialBookings,
  onCreateRepair,
  onUpdateRepairStatus,
  onCreateBooking,
  onUpdateBookingStatus,
  shopName,
  tenantId,
}) => {
  const [activeTab, setActiveTab] = useState<"repairs" | "bookings">("repairs");
  const [searchQuery, setSearchQuery] = useState("");
  const [showOverdueOnly, setShowOverdueOnly] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [alertStatusMsg, setAlertStatusMsg] = useState<string | null>(null);

  const [repairs, setRepairs] = useState<RepairJob[]>(initialRepairs);
  const [bookings, setBookings] = useState<CustomBookingOrder[]>(initialBookings);

  React.useEffect(() => {
    setRepairs(initialRepairs);
  }, [initialRepairs]);
  React.useEffect(() => {
    setBookings(initialBookings);
  }, [initialBookings]);

  // Modals
  const [isRepairModalOpen, setIsRepairModalOpen] = useState(false);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [receiptTarget, setReceiptTarget] = useState<{
    repair?: RepairJob;
    booking?: CustomBookingOrder;
  } | null>(null);

  // Handover / Settlement Modal
  const [settlementTarget, setSettlementTarget] = useState<{
    kind: "repair" | "booking";
    repair?: RepairJob;
    booking?: CustomBookingOrder;
  } | null>(null);
  const [settleWeight, setSettleWeight] = useState("");
  const [settleFinalCharges, setSettleFinalCharges] = useState("");
  const [settlePayAmount, setSettlePayAmount] = useState("");
  const [settlePayMode, setSettlePayMode] = useState("UPI");

  // Deposit Modal
  const [depositTarget, setDepositTarget] = useState<{
    kind: "repair" | "booking";
    id: string;
    number: string;
  } | null>(null);
  const [depositAmount, setDepositAmount] = useState("5000");
  const [depositMode, setDepositMode] = useState("UPI");

  // Cancel & Refund Modal
  const [cancelTarget, setCancelTarget] = useState<{
    kind: "repair" | "booking";
    id: string;
    number: string;
    maxRefundable: number;
  } | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRefundAmount, setCancelRefundAmount] = useState("0");
  const [cancelRefundMode, setCancelRefundMode] = useState("Cash");

  // Consent Prompt Modal
  const [consentPrompt, setConsentPrompt] = useState<{
    kind: "repair" | "booking";
    channel: "whatsapp" | "email";
    record: RepairJob | CustomBookingOrder;
    emailInput: string;
  } | null>(null);

  // New Repair Form State
  const [repCustomerName, setRepCustomerName] = useState("");
  const [repCustomerPhone, setRepCustomerPhone] = useState("+91 ");
  const [repCustomerEmail, setRepCustomerEmail] = useState("");
  const [repDesc, setRepDesc] = useState("");
  const [repMetal, setRepMetal] = useState<"gold" | "silver">("gold");
  const [repIntakeGross, setRepIntakeGross] = useState("10.0");
  const [repIntakeNet, setRepIntakeNet] = useState("10.0");
  const [repCondition, setRepCondition] = useState("Broken clasp / hook joint");
  const [repAgreedServices, setRepAgreedServices] = useState(
    "Solder joint repair & ultrasonic polish"
  );
  const [repPhotoInput, setRepPhotoInput] = useState("");
  const [repPhotos, setRepPhotos] = useState<IntakePhotoRef[]>([]);
  const [repType, setRepType] = useState<RepairType>("solder_joint");
  const [repCharges, setRepCharges] = useState("500");
  const [repAdvancePaid, setRepAdvancePaid] = useState("0");
  const [repAdvanceMode, setRepAdvanceMode] = useState("Cash");
  const [repDeliveryDate, setRepDeliveryDate] = useState(() =>
    new Date(Date.now() + 3 * 86400000).toISOString().split("T")[0]
  );
  const [repKarigar, setRepKarigar] = useState("Gopal Babu");
  const [repConsentWa, setRepConsentWa] = useState(true);
  const [repConsentEmail, setRepConsentEmail] = useState(false);

  // New Booking Form State
  const [bookCustomerName, setBookCustomerName] = useState("");
  const [bookCustomerPhone, setBookCustomerPhone] = useState("+91 ");
  const [bookCustomerEmail, setBookCustomerEmail] = useState("");
  const [bookTitle, setBookTitle] = useState("");
  const [bookCategory, setBookCategory] = useState("Necklace");
  const [bookTargetWeight, setBookTargetWeight] = useState("45.0");
  const [bookPurity, setBookPurity] = useState("22K (916)");
  const [bookRateMode, setBookRateMode] = useState<
    "rate_fixed_at_booking" | "market_rate_on_delivery"
  >("rate_fixed_at_booking");
  const [bookFixedRate, setBookFixedRate] = useState("150000");
  const [bookEstTotal, setBookEstTotal] = useState("350000");
  const [bookAdvance, setBookAdvance] = useState("50000");
  const [bookAdvanceMode, setBookAdvanceMode] = useState<"Cash" | "UPI" | "Bank" | "OldGold">(
    "UPI"
  );
  const [bookDueDate, setBookDueDate] = useState(() =>
    new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0]
  );
  const [bookNotes, setBookNotes] = useState("");
  const [bookConsentWa, setBookConsentWa] = useState(true);
  const [bookConsentEmail, setBookConsentEmail] = useState(false);

  // Aggregates
  const activeRepairsCount = repairs.filter(
    (r) => r.status === "received" || r.status === "in_repair" || r.status === "in_workshop"
  ).length;
  const readyRepairsCount = repairs.filter(
    (r) => r.status === "ready_for_delivery" || r.status === "ready"
  ).length;
  const activeBookingsCount = bookings.filter(
    (b) => b.status === "booked" || b.status === "in_crafting" || b.status === "ready"
  ).length;
  const overdueRepairsCount = repairs.filter((r) =>
    isOverdueDelivery(r.expectedDeliveryDate, r.status)
  ).length;
  const overdueBookingsCount = bookings.filter((b) =>
    isOverdueDelivery(b.dueDate, b.status)
  ).length;
  const totalOverdueCount = overdueRepairsCount + overdueBookingsCount;
  const totalAdvancesCollected = bookings.reduce(
    (sum, b) =>
      sum + Math.max(0, b.advanceReceivedAmount - (b.refundedAmount ?? 0)),
    0
  );

  const runAsync = async (fn: () => Promise<void> | void) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Operation failed.");
    }
  };

  // Actions
  const handleAddIntakePhoto = () => {
    const trimmed = repPhotoInput.trim();
    if (!trimmed) return;
    setRepPhotos((prev) => [
      ...prev,
      {
        url: trimmed,
        capturedAt: new Date().toISOString(),
      },
    ]);
    setRepPhotoInput("");
  };

  const handleRepairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repCustomerName.trim() || !repDesc.trim()) return;

    const consent: NotificationConsent = {
      whatsapp: repConsentWa,
      email: repConsentEmail,
      capturedAt: new Date().toISOString(),
      source: "intake_form",
    };

    const input: CreateRepairInput = {
      customerName: repCustomerName.trim(),
      customerPhone: repCustomerPhone.trim(),
      customerEmail: repCustomerEmail.trim() || undefined,
      ornamentDescription: repDesc.trim(),
      metal: repMetal,
      intakeGrossWeight: parseFloat(repIntakeGross) || 0,
      intakeNetWeight: parseFloat(repIntakeNet) || 0,
      conditionNotes: repCondition.trim(),
      agreedServices: repAgreedServices.trim() || undefined,
      intakePhotos: repPhotos,
      repairType: repType,
      estimatedCharges: parseFloat(repCharges) || 0,
      advancePaid: parseFloat(repAdvancePaid) || 0,
      paymentMode: repAdvanceMode,
      assignedKarigarName: repKarigar.trim(),
      expectedDeliveryDate: repDeliveryDate,
      notificationConsent: consent,
    };

    await runAsync(async () => {
      if (onCreateRepair) {
        await onCreateRepair(input);
      } else {
        const created = storeCreateRepair(input, tenantId);
        setRepairs((prev) => [created, ...prev]);
      }
      setIsRepairModalOpen(false);
      setRepCustomerName("");
      setRepCustomerEmail("");
      setRepDesc("");
      setRepPhotos([]);
      setRepAdvancePaid("0");
    });
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookCustomerName.trim() || !bookTitle.trim()) return;

    const consent: NotificationConsent = {
      whatsapp: bookConsentWa,
      email: bookConsentEmail,
      capturedAt: new Date().toISOString(),
      source: "booking_form",
    };

    const pricingPolicy =
      bookRateMode === "rate_fixed_at_booking" ? "LOCKED_RATE" : "DELIVERY_DATE_RATE";

    const input: CreateBookingInput = {
      customerName: bookCustomerName.trim(),
      customerPhone: bookCustomerPhone.trim(),
      customerEmail: bookCustomerEmail.trim() || undefined,
      title: bookTitle.trim(),
      category: bookCategory,
      targetWeightGrams: parseFloat(bookTargetWeight) || 0,
      purity: bookPurity,
      pricingPolicy,
      agreedRateMode: bookRateMode,
      fixedGoldRate:
        bookRateMode === "rate_fixed_at_booking" ? parseFloat(bookFixedRate) || 0 : undefined,
      estimatedTotal: parseFloat(bookEstTotal) || 0,
      advanceReceivedAmount: parseFloat(bookAdvance) || 0,
      advancePaymentMode: bookAdvanceMode,
      dueDate: bookDueDate,
      notes: bookNotes.trim() || undefined,
      notificationConsent: consent,
    };

    await runAsync(async () => {
      if (onCreateBooking) {
        await onCreateBooking(input);
      } else {
        const created = storeCreateBooking(input, tenantId);
        setBookings((prev) => [created, ...prev]);
      }
      setIsBookingModalOpen(false);
      setBookCustomerName("");
      setBookCustomerEmail("");
      setBookTitle("");
    });
  };

  const handleAdvanceRepairStatus = async (repair: RepairJob, nextStatus: RepairStatus) => {
    const isReadyTarget = nextStatus === "ready_for_delivery" || nextStatus === "ready";
    let deliveredGrossWeight = repair.deliveredGrossWeight;
    if (isReadyTarget && !deliveredGrossWeight) {
      deliveredGrossWeight = repair.intakeGrossWeight;
    }

    const updateData: UpdateRepairStatusInput = {
      repairId: repair.id,
      status: nextStatus,
      deliveredGrossWeight,
      finalCharges: repair.finalCharges,
    };

    await runAsync(async () => {
      if (onUpdateRepairStatus) {
        await onUpdateRepairStatus(updateData);
      } else {
        const updated = storeUpdateRepair(updateData, tenantId);
        if (updated) {
          setRepairs((prev) => prev.map((r) => (r.id === repair.id ? updated : r)));
        }
      }
    });
  };

  const openRepairSettlement = (repair: RepairJob) => {
    const due = Math.max(0, repair.finalCharges - (repair.advancePaid ?? 0));
    setSettleWeight(String(repair.deliveredGrossWeight ?? repair.intakeGrossWeight));
    setSettleFinalCharges(String(repair.finalCharges));
    setSettlePayAmount(String(due));
    setSettlePayMode("UPI");
    setSettlementTarget({ kind: "repair", repair });
  };

  const openBookingSettlement = (booking: CustomBookingOrder) => {
    const netAdv = Math.max(0, booking.advanceReceivedAmount - (booking.refundedAmount ?? 0));
    const due = Math.max(0, booking.estimatedTotal - netAdv);
    setSettlePayAmount(String(due));
    setSettlePayMode("UPI");
    setSettlementTarget({ kind: "booking", booking });
  };

  const handleSettlementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlementTarget) return;

    await runAsync(async () => {
      if (settlementTarget.kind === "repair" && settlementTarget.repair) {
        const repair = settlementTarget.repair;
        const input: UpdateRepairStatusInput = {
          repairId: repair.id,
          status: "delivered",
          deliveredGrossWeight: parseFloat(settleWeight) || repair.intakeGrossWeight,
          finalCharges: parseFloat(settleFinalCharges) || repair.finalCharges,
          paymentAmount: parseFloat(settlePayAmount) || 0,
          paymentMode: settlePayMode,
        };
        if (onUpdateRepairStatus) {
          await onUpdateRepairStatus(input);
        } else {
          const updated = storeUpdateRepair(input, tenantId);
          if (updated) setRepairs((prev) => prev.map((r) => (r.id === repair.id ? updated : r)));
        }
      } else if (settlementTarget.kind === "booking" && settlementTarget.booking) {
        const booking = settlementTarget.booking;
        const payAmt = parseFloat(settlePayAmount) || 0;
        if (onUpdateBookingStatus) {
          await onUpdateBookingStatus(booking.id, "delivered", {
            paymentAmount: payAmt,
            paymentMode: settlePayMode,
          });
        } else {
          const updated = storeUpdateBooking(booking.id, "delivered", tenantId);
          if (updated) setBookings((prev) => prev.map((b) => (b.id === booking.id ? updated : b)));
        }
      }
      setSettlementTarget(null);
    });
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositTarget) return;
    const amt = parseFloat(depositAmount) || 0;
    if (amt <= 0) return;

    await runAsync(async () => {
      if (depositTarget.kind === "repair") {
        const input: UpdateRepairStatusInput = {
          repairId: depositTarget.id,
          paymentAmount: amt,
          paymentMode: depositMode,
        };
        if (onUpdateRepairStatus) {
          await onUpdateRepairStatus(input);
        } else {
          const updated = storeUpdateRepair(input, tenantId);
          if (updated) {
            setRepairs((prev) =>
              prev.map((r) =>
                r.id === depositTarget.id ? { ...updated, advancePaid: (r.advancePaid ?? 0) + amt } : r
              )
            );
          }
        }
      } else {
        const b = bookings.find((x) => x.id === depositTarget.id);
        if (onUpdateBookingStatus && b) {
          await onUpdateBookingStatus(b.id, b.status, {
            action: "record_booking_deposit",
            paymentAmount: amt,
            paymentMode: depositMode,
          });
        } else if (b) {
          setBookings((prev) =>
            prev.map((item) =>
              item.id === b.id
                ? { ...item, advanceReceivedAmount: item.advanceReceivedAmount + amt }
                : item
            )
          );
        }
      }
      setDepositTarget(null);
    });
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    const reason = cancelReason.trim() || "Cancelled at showroom counter";
    const refundAmt = Math.max(0, parseFloat(cancelRefundAmount) || 0);

    await runAsync(async () => {
      if (cancelTarget.kind === "repair") {
        const input: UpdateRepairStatusInput = {
          repairId: cancelTarget.id,
          status: "cancelled",
          cancelReason: reason,
          refundAmount: refundAmt,
          refundMode: cancelRefundMode,
        };
        if (onUpdateRepairStatus) {
          await onUpdateRepairStatus(input);
        } else {
          const updated = storeUpdateRepair(input, tenantId);
          if (updated) {
            setRepairs((prev) => prev.map((r) => (r.id === cancelTarget.id ? updated : r)));
          }
        }
      } else {
        if (onUpdateBookingStatus) {
          await onUpdateBookingStatus(cancelTarget.id, "cancelled", {
            action: "cancel_booking",
            cancelReason: reason,
            refundAmount: refundAmt,
            refundMode: cancelRefundMode,
          });
        } else {
          const updated = storeUpdateBooking(cancelTarget.id, "cancelled", tenantId, {
            cancelReason: reason,
            refundAmount: refundAmt,
          });
          if (updated) {
            setBookings((prev) => prev.map((b) => (b.id === cancelTarget.id ? updated : b)));
          }
        }
      }
      setCancelTarget(null);
      setCancelReason("");
    });
  };

  const dispatchConsentAwareAlert = (
    kind: "repair" | "booking",
    channel: "whatsapp" | "email",
    record: RepairJob | CustomBookingOrder
  ) => {
    setAlertStatusMsg(null);
    const check = evaluateNotificationConsent(record, channel);
    if (!check.allowed) {
      setConsentPrompt({
        kind,
        channel,
        record,
        emailInput: record.customerEmail || "",
      });
      return;
    }

    if (channel === "whatsapp") {
      const text =
        kind === "repair"
          ? generateRepairReadyWhatsAppNotification(record as RepairJob, shopName)
          : generateBookingWhatsAppReceipt(record as CustomBookingOrder, shopName);
      const url = buildConsentAwareWhatsAppUrl(record, text);
      if (url && typeof window !== "undefined") {
        window.open(url, "_blank");
        setAlertStatusMsg(
          `WhatsApp readiness alert prepared for ${record.customerName} (consent verified).`
        );
      }
    } else {
      const emailData =
        kind === "repair"
          ? buildRepairEmailReadinessAlert(record as RepairJob, shopName)
          : buildBookingEmailReadinessAlert(record as CustomBookingOrder, shopName);
      if (emailData.mailtoUrl && typeof window !== "undefined") {
        window.open(emailData.mailtoUrl, "_blank");
        setAlertStatusMsg(
          `Email readiness alert opened for ${record.customerEmail} (consent verified).`
        );
      }
    }
  };

  const confirmAndSendConsentAlert = () => {
    if (!consentPrompt) return;
    const { kind, channel, record, emailInput } = consentPrompt;
    const updatedConsent: NotificationConsent = {
      ...record.notificationConsent,
      [channel]: true,
      capturedAt: new Date().toISOString(),
      source: "readiness_alert_confirmation",
    };

    const updatedRecord = {
      ...record,
      customerEmail: channel === "email" ? emailInput.trim() : record.customerEmail,
      notificationConsent: updatedConsent,
    };

    if (kind === "repair") {
      setRepairs((prev) =>
        prev.map((r) => (r.id === record.id ? (updatedRecord as RepairJob) : r))
      );
    } else {
      setBookings((prev) =>
        prev.map((b) => (b.id === record.id ? (updatedRecord as CustomBookingOrder) : b))
      );
    }

    const recheck = evaluateNotificationConsent(updatedRecord, channel);
    if (!recheck.allowed) {
      setActionError(recheck.reason || "Valid contact information is required.");
      return;
    }

    setConsentPrompt(null);
    dispatchConsentAwareAlert(kind, channel, updatedRecord);
  };

  return (
    <div className="w-full space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]">
              <Wrench size={18} />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Repairs &amp; Custom Orders (मरम्मत व बुकिंग)
            </h1>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Customer-owned repair custody slips, rate-locked bookings, printable receipts &amp; consent-aware alerts for {shopName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="secondary"
            size="sm"
            icon={<Gem size={14} />}
            onClick={() => setIsBookingModalOpen(true)}
          >
            + New Custom Booking (ऑर्डर बुकिंग)
          </GlassButton>
          <GlassButton
            variant="primary"
            size="sm"
            icon={<Plus size={14} />}
            onClick={() => setIsRepairModalOpen(true)}
          >
            + Intake Repair (मरम्मत पर्ची)
          </GlassButton>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle size={14} /> {actionError}
          </span>
          <button
            onClick={() => setActionError(null)}
            className="text-[11px] underline hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {alertStatusMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={14} /> {alertStatusMsg}
          </span>
          <button
            onClick={() => setAlertStatusMsg(null)}
            className="text-[11px] underline hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Aggregate Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            In Workshop (मरम्मत चल रही है)
          </span>
          <div className="text-2xl font-semibold text-[#DFC488] num-tabular">
            {activeRepairsCount} Articles
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Customer custody · Excluded from StockItem
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Ready for Pickup (गहना तैयार है)
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-emerald)] num-tabular">
            {readyRepairsCount} Repaired
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Polished &amp; sealed in counter vault
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Active Custom Bookings (कस्टम ऑर्डर)
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular">
            {activeBookingsCount} Orders
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Net advances held: {formatINR(totalAdvancesCollected)}
          </span>
        </div>

        <div
          className={`p-5 rounded-xl border space-y-1 ${
            totalOverdueCount > 0
              ? "bg-rose-950/20 border-rose-500/40"
              : "bg-[var(--surface-primary)] border-white/[0.06]"
          }`}
        >
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Overdue Deliveries (विलंबित)
          </span>
          <div
            className={`text-2xl font-semibold num-tabular ${
              totalOverdueCount > 0 ? "text-rose-400" : "text-[var(--accent-emerald)]"
            }`}
          >
            {totalOverdueCount} Due
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            {overdueRepairsCount} repairs · {overdueBookingsCount} bookings past promise date
          </span>
        </div>
      </div>

      {/* Tabs and Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06]">
        <div className="inline-flex p-1 rounded-lg bg-black/20 border border-white/[0.04] text-xs">
          <button
            onClick={() => setActiveTab("repairs")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "repairs"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Repair Slips / मरम्मत पर्ची ({repairs.length})
          </button>
          <button
            onClick={() => setActiveTab("bookings")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "bookings"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Custom Ornament Bookings / ग्राहक बुकिंग ({bookings.length})
          </button>
        </div>

        <div className="flex items-center gap-2 flex-1 max-w-md justify-end">
          <button
            type="button"
            onClick={() => setShowOverdueOnly((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
              showOverdueOnly
                ? "bg-rose-500/20 border-rose-500/50 text-rose-300"
                : "bg-black/20 border-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Overdue Only ({totalOverdueCount})
          </button>

          <div className="relative flex-1 max-w-xs">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none"
            />
            <input
              type="text"
              placeholder="Search customer, slip #, ornament..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-black/30 border border-white/[0.08] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]/60"
            />
          </div>
        </div>
      </div>

      {/* Tab 1: Repair Slips */}
      {activeTab === "repairs" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {repairs.length === 0 ? (
              <div className="col-span-full py-12 text-center text-xs text-[var(--text-tertiary)] bg-[var(--surface-primary)] rounded-xl border border-white/[0.06]">
                No repair slips found. Click &quot;+ Intake Repair&quot; to issue a repair voucher.
              </div>
            ) : (
              repairs
                .filter((r) => {
                  if (showOverdueOnly && !isOverdueDelivery(r.expectedDeliveryDate, r.status)) {
                    return false;
                  }
                  const q = searchQuery.toLowerCase();
                  return (
                    r.repairNumber.toLowerCase().includes(q) ||
                    r.customerName.toLowerCase().includes(q) ||
                    r.ornamentDescription.toLowerCase().includes(q) ||
                    r.customerPhone.includes(q)
                  );
                })
                .map((r) => {
                  const overdue = isOverdueDelivery(r.expectedDeliveryDate, r.status);
                  const daysLate = getDaysOverdue(r.expectedDeliveryDate, r.status);
                  const isInWorkshop = r.status === "in_repair" || r.status === "in_workshop";
                  const isReady = r.status === "ready_for_delivery" || r.status === "ready";
                  const isTerminal = r.status === "delivered" || r.status === "cancelled";

                  const statusVariant: "gold" | "emerald" | "coral" | "neutral" =
                    r.status === "delivered" || isReady
                      ? "emerald"
                      : r.status === "cancelled"
                      ? "coral"
                      : isInWorkshop
                      ? "gold"
                      : "neutral";

                  return (
                    <div
                      key={r.id}
                      className={`p-5 rounded-xl border transition-all space-y-3 text-xs ${
                        overdue
                          ? "bg-rose-950/15 border-rose-500/50 hover:border-rose-400/70"
                          : "bg-[var(--surface-primary)] border-white/[0.06] hover:border-[#C5A059]/30"
                      }`}
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-xs text-[#DFC488]">
                              {r.repairNumber}
                            </span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[9px] font-semibold">
                              <ShieldCheck size={10} /> CUSTOMER CUSTODY
                            </span>
                          </div>
                          <h4 className="font-semibold text-sm text-[var(--text-primary)] mt-1">
                            {r.ornamentDescription}
                          </h4>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            Customer: <strong>{r.customerName}</strong> · 📞 {r.customerPhone}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <GlassBadge variant={statusVariant} size="sm">
                            {r.status.replace(/_/g, " ").toUpperCase()}
                          </GlassBadge>
                          {overdue && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-semibold">
                              <AlertCircle size={10} /> OVERDUE ({daysLate}d)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-black/40 border border-white/[0.04] space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-[var(--text-tertiary)]">Intake Weight:</span>
                          <span className="font-mono font-bold text-[#DFC488]">
                            {formatGrams(r.intakeGrossWeight)}
                          </span>
                        </div>
                        {r.deliveredGrossWeight !== undefined && (
                          <div className="flex justify-between">
                            <span className="text-[var(--text-tertiary)]">Delivered Weight:</span>
                            <span className="font-mono font-bold text-[var(--text-primary)]">
                              {formatGrams(r.deliveredGrossWeight)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-[var(--text-tertiary)]">Repair Charges:</span>
                          <span className="font-mono font-bold text-[var(--accent-coral)]">
                            {formatINR(r.finalCharges)}
                          </span>
                        </div>
                        {(r.advancePaid ?? 0) > 0 && (
                          <div className="flex justify-between text-[var(--accent-emerald)]">
                            <span>Advance Paid:</span>
                            <span className="font-mono font-bold">{formatINR(r.advancePaid ?? 0)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-[10px]">
                          <span className="text-[var(--text-tertiary)]">Promised Date:</span>
                          <span className={overdue ? "text-rose-300 font-semibold" : "text-[var(--text-secondary)]"}>
                            {new Date(r.expectedDeliveryDate).toLocaleDateString("en-IN")}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1 text-[10px] text-[var(--text-tertiary)]">
                        <div>
                          <span className="font-semibold text-[var(--text-secondary)]">Condition:</span>{" "}
                          {r.conditionNotes || "—"}
                        </div>
                        {r.agreedServices && (
                          <div>
                            <span className="font-semibold text-[var(--text-secondary)]">Agreed Services:</span>{" "}
                            {r.agreedServices}
                          </div>
                        )}
                        {r.intakePhotos && r.intakePhotos.length > 0 && (
                          <div className="flex items-center gap-1 text-sky-300">
                            <Camera size={11} /> {r.intakePhotos.length} intake photo ref(s) attached
                          </div>
                        )}
                      </div>

                      {/* Utility Row: Print & Consent-Aware Alerts */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.04]">
                        <button
                          type="button"
                          onClick={() => setReceiptTarget({ repair: r })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-white/[0.05] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.1]"
                        >
                          <Printer size={11} /> Print Receipt
                        </button>

                        {isReady && (
                          <>
                            <button
                              type="button"
                              onClick={() => dispatchConsentAwareAlert("repair", "whatsapp", r)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-[#25D366]/10 text-[#25D366] hover:bg-[#25D366]/20"
                            >
                              <MessageCircle size={11} /> WhatsApp Ready
                            </button>
                            <button
                              type="button"
                              onClick={() => dispatchConsentAwareAlert("repair", "email", r)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
                            >
                              <Mail size={11} /> Email Alert
                            </button>
                          </>
                        )}
                      </div>

                      {/* State Machine Action Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                        {!isTerminal && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setDepositTarget({
                                  kind: "repair",
                                  id: r.id,
                                  number: r.repairNumber,
                                })
                              }
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <IndianRupee size={10} /> Deposit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const maxRef = r.advancePaid ?? 0;
                                setCancelRefundAmount(String(maxRef));
                                setCancelReason("");
                                setCancelTarget({
                                  kind: "repair",
                                  id: r.id,
                                  number: r.repairNumber,
                                  maxRefundable: maxRef,
                                });
                              }}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-[10px] font-medium bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                            >
                              <XCircle size={10} /> Cancel
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5 ml-auto">
                          {r.status === "received" && (
                            <button
                              onClick={() => handleAdvanceRepairStatus(r, "in_repair")}
                              className="px-2.5 py-1 rounded text-[10px] font-medium bg-[#C5A059]/20 text-[#DFC488] hover:bg-[#C5A059]/30"
                            >
                              Start Repair →
                            </button>
                          )}
                          {isInWorkshop && (
                            <button
                              onClick={() => handleAdvanceRepairStatus(r, "ready_for_delivery")}
                              className="px-2.5 py-1 rounded text-[10px] font-medium bg-[var(--accent-emerald)]/20 text-[var(--accent-emerald)] hover:bg-[var(--accent-emerald)]/30"
                            >
                              Mark Ready (तैयार है) ✓
                            </button>
                          )}
                          {isReady && (
                            <button
                              onClick={() => openRepairSettlement(r)}
                              className="px-2.5 py-1 rounded text-[10px] font-medium bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                            >
                              Handover &amp; Settle
                            </button>
                          )}
                          {r.status === "delivered" && (
                            <span className="text-[10px] text-[var(--accent-emerald)] font-semibold flex items-center gap-1">
                              <CheckCircle2 size={11} /> Delivered
                            </span>
                          )}
                          {r.status === "cancelled" && (
                            <span className="text-[10px] text-rose-400 font-semibold">
                              Cancelled{(r.refundedAmount ?? 0) > 0 ? ` · Refunded ${formatINR(r.refundedAmount ?? 0)}` : ""}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Custom Ornament Bookings */}
      {activeTab === "bookings" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {bookings.length === 0 ? (
              <div className="col-span-full py-12 text-center text-xs text-[var(--text-tertiary)] bg-[var(--surface-primary)] rounded-xl border border-white/[0.06]">
                No custom ornament bookings found. Click &quot;+ New Custom Booking&quot; above.
              </div>
            ) : (
              bookings
                .filter((b) => {
                  if (showOverdueOnly && !isOverdueDelivery(b.dueDate, b.status)) {
                    return false;
                  }
                  const q = searchQuery.toLowerCase();
                  return (
                    b.bookingNumber.toLowerCase().includes(q) ||
                    b.customerName.toLowerCase().includes(q) ||
                    b.title.toLowerCase().includes(q) ||
                    b.customerPhone.includes(q)
                  );
                })
                .map((b) => {
                  const overdue = isOverdueDelivery(b.dueDate, b.status);
                  const daysLate = getDaysOverdue(b.dueDate, b.status);
                  const netAdv = Math.max(0, b.advanceReceivedAmount - (b.refundedAmount ?? 0));
                  const balanceDue = Math.max(0, b.estimatedTotal - netAdv);
                  const isLocked =
                    b.pricingPolicy === "LOCKED_RATE" ||
                    b.agreedRateMode === "rate_fixed_at_booking";
                  const isTerminal = b.status === "delivered" || b.status === "cancelled";

                  return (
                    <div
                      key={b.id}
                      className={`p-5 rounded-xl border transition-all space-y-3 text-xs ${
                        overdue
                          ? "bg-rose-950/15 border-rose-500/50 hover:border-rose-400/70"
                          : "bg-[var(--surface-primary)] border-white/[0.06] hover:border-[#C5A059]/30"
                      }`}
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-xs text-[#DFC488]">
                              {b.bookingNumber}
                            </span>
                            <span className="text-[10px] text-[var(--text-tertiary)] font-mono">
                              {b.category}
                            </span>
                          </div>
                          <h4 className="font-semibold text-sm text-[var(--text-primary)] mt-0.5">
                            {b.title}
                          </h4>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            Customer: <strong>{b.customerName}</strong> · 📞 {b.customerPhone}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1">
                          <GlassBadge
                            variant={
                              b.status === "delivered" || b.status === "ready"
                                ? "emerald"
                                : b.status === "cancelled"
                                ? "coral"
                                : "gold"
                            }
                            size="sm"
                          >
                            {b.status.toUpperCase()}
                          </GlassBadge>
                          {overdue && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-semibold">
                              <AlertCircle size={10} /> OVERDUE ({daysLate}d)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-black/40 border border-white/[0.04] space-y-1.5 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-[var(--text-tertiary)]">Target Weight (Purity):</span>
                          <span className="font-mono font-bold text-[#DFC488]">
                            {b.targetWeightGrams.toFixed(3)}g ({b.purity})
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[var(--text-tertiary)]">Estimated Amount:</span>
                          <span className="font-mono font-medium text-[var(--text-primary)]">
                            {formatINR(b.estimatedTotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[var(--accent-emerald)]">
                          <span>Advance Received:</span>
                          <span className="font-mono font-bold">
                            {formatINR(b.advanceReceivedAmount)} ({b.advancePaymentMode})
                          </span>
                        </div>
                        {(b.refundedAmount ?? 0) > 0 && (
                          <div className="flex justify-between text-rose-400">
                            <span>Refunded:</span>
                            <span className="font-mono font-bold">{formatINR(b.refundedAmount ?? 0)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-[var(--accent-coral)] pt-1 border-t border-white/[0.04]">
                          <span>Balance on Delivery:</span>
                          <span className="font-mono font-bold">{formatINR(balanceDue)}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-[var(--text-tertiary)]">
                        <span>
                          {isLocked
                            ? `🔒 LOCKED_RATE @ ₹${b.fixedGoldRate?.toLocaleString("en-IN")}/10g`
                            : "📊 DELIVERY_DATE_RATE"}
                        </span>
                        <span className={overdue ? "text-rose-300 font-semibold" : ""}>
                          Due: {new Date(b.dueDate).toLocaleDateString("en-IN")}
                        </span>
                      </div>

                      {/* Utility Row */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.04]">
                        <button
                          type="button"
                          onClick={() => setReceiptTarget({ booking: b })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-white/[0.05] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/[0.1]"
                        >
                          <Printer size={11} /> Print Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() => dispatchConsentAwareAlert("booking", "whatsapp", b)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-[#25D366]/10 text-[#25D366] hover:bg-[#25D366]/20"
                        >
                          <MessageCircle size={11} /> WhatsApp
                        </button>
                        <button
                          type="button"
                          onClick={() => dispatchConsentAwareAlert("booking", "email", b)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
                        >
                          <Mail size={11} /> Email
                        </button>
                      </div>

                      {/* State Machine Actions */}
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-1.5">
                        {!isTerminal && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setDepositTarget({
                                  kind: "booking",
                                  id: b.id,
                                  number: b.bookingNumber,
                                })
                              }
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-[10px] font-medium bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <IndianRupee size={10} /> Deposit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancelRefundAmount(String(netAdv));
                                setCancelReason("");
                                setCancelTarget({
                                  kind: "booking",
                                  id: b.id,
                                  number: b.bookingNumber,
                                  maxRefundable: netAdv,
                                });
                              }}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-[10px] font-medium bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                            >
                              <XCircle size={10} /> Cancel
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5 ml-auto">
                          {b.status === "booked" && (
                            <button
                              onClick={() =>
                                runAsync(async () => {
                                  if (onUpdateBookingStatus) {
                                    await onUpdateBookingStatus(b.id, "in_crafting");
                                  } else {
                                    storeUpdateBooking(b.id, "in_crafting", tenantId);
                                    setBookings((prev) =>
                                      prev.map((item) =>
                                        item.id === b.id ? { ...item, status: "in_crafting" } : item
                                      )
                                    );
                                  }
                                })
                              }
                              className="px-2 py-1 rounded text-[10px] font-medium bg-[#C5A059]/20 text-[#DFC488] hover:bg-[#C5A059]/30"
                            >
                              Send to Karigar →
                            </button>
                          )}
                          {b.status === "in_crafting" && (
                            <button
                              onClick={() =>
                                runAsync(async () => {
                                  if (onUpdateBookingStatus) {
                                    await onUpdateBookingStatus(b.id, "ready");
                                  } else {
                                    storeUpdateBooking(b.id, "ready", tenantId);
                                    setBookings((prev) =>
                                      prev.map((item) =>
                                        item.id === b.id ? { ...item, status: "ready" } : item
                                      )
                                    );
                                  }
                                })
                              }
                              className="px-2 py-1 rounded text-[10px] font-medium bg-[var(--accent-emerald)]/20 text-[var(--accent-emerald)] hover:bg-[var(--accent-emerald)]/30"
                            >
                              Ready for Delivery ✓
                            </button>
                          )}
                          {b.status === "ready" && (
                            <button
                              onClick={() => openBookingSettlement(b)}
                              className="px-2 py-1 rounded text-[10px] font-medium bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                            >
                              Deliver &amp; Settle
                            </button>
                          )}
                          {b.status === "delivered" && (
                            <span className="text-[10px] text-[var(--accent-emerald)] font-semibold flex items-center gap-1">
                              <CheckCircle2 size={11} /> Delivered
                            </span>
                          )}
                          {b.status === "cancelled" && (
                            <span className="text-[10px] text-rose-400 font-semibold">
                              Cancelled
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}

      {/* Modal 1: Intake Repair Slip */}
      {isRepairModalOpen && (
        <GlassDialog
          isOpen={isRepairModalOpen}
          onClose={() => setIsRepairModalOpen(false)}
          title="Intake Ornament Repair Slip (मरम्मत पर्ची)"
          description="Customer-owned custody intake — never creates showcase StockItem inventory."
          maxWidth="lg"
        >
          <form onSubmit={handleRepairSubmit} className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[var(--text-tertiary)] mr-1">
                Quick Tap:
              </span>
              {[
                {
                  label: "Polish / Safai",
                  type: "rhodium_polish" as RepairType,
                  cond: "Cleaning & rhodium shine polish",
                  srv: "Ultrasonic clean + rhodium polish",
                  charge: "250",
                },
                {
                  label: "Kadi / Solder",
                  type: "solder_joint" as RepairType,
                  cond: "Broken clasp / solder joint",
                  srv: "Micro-solder joint & polish",
                  charge: "350",
                },
                {
                  label: "Ring Resize",
                  type: "resizing" as RepairType,
                  cond: "Ring size adjustment",
                  srv: "Resize band + inner finish polish",
                  charge: "400",
                },
                {
                  label: "Stone Fix",
                  type: "stone_setting" as RepairType,
                  cond: "Tighten / reset missing stone",
                  srv: "Re-tip prongs & stone setting",
                  charge: "500",
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setRepType(preset.type);
                    setRepCondition(preset.cond);
                    setRepAgreedServices(preset.srv);
                    setRepCharges(preset.charge);
                    if (!repDesc.trim()) setRepDesc(preset.label);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[var(--surface-secondary)] border border-[var(--border-subtle)] text-[11px] font-medium hover:border-[var(--accent-brand)]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <GlassInput
                label="Customer Name *"
                placeholder="e.g. Mrs. Suman Gupta"
                value={repCustomerName}
                onChange={(e) => setRepCustomerName(e.target.value)}
                required
              />
              <GlassInput
                label="Mobile Phone *"
                placeholder="+91 98290..."
                value={repCustomerPhone}
                onChange={(e) => setRepCustomerPhone(e.target.value)}
                required
              />
              <GlassInput
                label="Customer Email (Optional)"
                type="email"
                placeholder="customer@email.com"
                value={repCustomerEmail}
                onChange={(e) => setRepCustomerEmail(e.target.value)}
              />
            </div>

            <GlassInput
              label="Ornament Description *"
              placeholder="e.g. 22K Solid Gold Bangle (cracked hinge)"
              value={repDesc}
              onChange={(e) => setRepDesc(e.target.value)}
              required
            />

            <div className="grid grid-cols-3 gap-3">
              <GlassSelect
                label="Metal"
                value={repMetal}
                onChange={(val) => setRepMetal(val as "gold" | "silver")}
                options={[
                  { value: "gold", label: "Gold (सोना)", dotColor: "#D99B26" },
                  { value: "silver", label: "Silver (चांदी)", dotColor: "#94A3B8" },
                ]}
              />
              <GlassInput
                label="Intake Gross Wt (g) *"
                type="number"
                step="0.001"
                value={repIntakeGross}
                onChange={(e) => {
                  setRepIntakeGross(e.target.value);
                  setRepIntakeNet(e.target.value);
                }}
                required
              />
              <GlassInput
                label="Intake Net Wt (g) *"
                type="number"
                step="0.001"
                value={repIntakeNet}
                onChange={(e) => setRepIntakeNet(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <GlassSelect
                label="Repair Type *"
                value={repType}
                onChange={(val) => setRepType(val as RepairType)}
                options={[
                  { value: "solder_joint", label: "Solder Joint / Broken Link (टांका)" },
                  { value: "rhodium_polish", label: "Rhodium & Gold Polish (पॉलिश)" },
                  { value: "stone_setting", label: "Stone / Diamond Re-setting (नगीना जड़ाई)" },
                  { value: "resizing", label: "Ring Resizing / Bangle Size (साइज)" },
                  { value: "stringing_pearls", label: "Pearl / Bead Stringing (मोती पिरोना)" },
                  { value: "general_repair", label: "General Repair & Dent Removal" },
                ]}
              />
              <GlassInput
                label="Estimated Charges (₹) *"
                type="number"
                prefixSymbol="₹"
                value={repCharges}
                onChange={(e) => setRepCharges(e.target.value)}
                required
              />
              <div className="grid grid-cols-2 gap-1.5">
                <GlassInput
                  label="Advance (₹)"
                  type="number"
                  prefixSymbol="₹"
                  value={repAdvancePaid}
                  onChange={(e) => setRepAdvancePaid(e.target.value)}
                />
                <GlassSelect
                  label="Mode"
                  value={repAdvanceMode}
                  onChange={(v) => setRepAdvanceMode(v)}
                  options={[
                    { value: "Cash", label: "Cash" },
                    { value: "UPI", label: "UPI" },
                    { value: "Bank", label: "Bank" },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Defect & Condition Notes *"
                placeholder="e.g. Hook snapped, 2 stones missing..."
                value={repCondition}
                onChange={(e) => setRepCondition(e.target.value)}
                required
              />
              <GlassInput
                label="Agreed Services *"
                placeholder="e.g. Micro-solder + rhodium polish"
                value={repAgreedServices}
                onChange={(e) => setRepAgreedServices(e.target.value)}
              />
            </div>

            {/* Intake Photo References */}
            <div className="p-3 rounded-xl bg-black/30 border border-white/[0.06] space-y-2">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <GlassInput
                    label="Intake Photo Reference (URL / Media Key)"
                    placeholder="e.g. repairs/rep-intake-front.jpg or https://..."
                    value={repPhotoInput}
                    onChange={(e) => setRepPhotoInput(e.target.value)}
                  />
                </div>
                <GlassButton type="button" variant="secondary" size="sm" onClick={handleAddIntakePhoto}>
                  Add Photo Ref
                </GlassButton>
              </div>
              {repPhotos.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {repPhotos.map((p, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]"
                    >
                      <Camera size={10} /> {p.url}
                      <button
                        type="button"
                        onClick={() => setRepPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="ml-1 hover:text-white"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Assign Goldsmith / Karigar"
                placeholder="Gopal Babu"
                value={repKarigar}
                onChange={(e) => setRepKarigar(e.target.value)}
              />
              <GlassInput
                label="Promised Delivery Date *"
                type="date"
                value={repDeliveryDate}
                onChange={(e) => setRepDeliveryDate(e.target.value)}
                required
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 p-2.5 rounded-lg bg-black/25 border border-white/[0.05]">
              <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={repConsentWa}
                  onChange={(e) => setRepConsentWa(e.target.checked)}
                />
                WhatsApp Ready Alert Consent
              </label>
              <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={repConsentEmail}
                  onChange={(e) => setRepConsentEmail(e.target.checked)}
                />
                Email Ready Alert Consent
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsRepairModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Create Repair Slip &amp; Weighed Intake
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 2: New Custom Booking */}
      {isBookingModalOpen && (
        <GlassDialog
          isOpen={isBookingModalOpen}
          onClose={() => setIsBookingModalOpen(false)}
          title="New Custom Ornament Booking (कस्टम गहना बुकिंग)"
          description="Book a made-to-order ornament with LOCKED_RATE or DELIVERY_DATE_RATE pricing policy."
          maxWidth="lg"
        >
          <form onSubmit={handleBookingSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <GlassInput
                label="Customer Full Name *"
                placeholder="e.g. Mrs. Sunita Sharma"
                value={bookCustomerName}
                onChange={(e) => setBookCustomerName(e.target.value)}
                required
              />
              <GlassInput
                label="Mobile Phone *"
                placeholder="+91 98290..."
                value={bookCustomerPhone}
                onChange={(e) => setBookCustomerPhone(e.target.value)}
                required
              />
              <GlassInput
                label="Email (Optional)"
                type="email"
                placeholder="customer@email.com"
                value={bookCustomerEmail}
                onChange={(e) => setBookCustomerEmail(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Ornament Design Title *"
                placeholder="e.g. 22K Traditional Kundan Hasli"
                value={bookTitle}
                onChange={(e) => setBookTitle(e.target.value)}
                required
              />
              <GlassSelect
                label="Category"
                value={bookCategory}
                onChange={(val) => setBookCategory(val)}
                options={[
                  { value: "Necklace", label: "Necklace / Choker (हार)" },
                  { value: "Bangles", label: "Bangles & Kadas (कंगन)" },
                  { value: "Rings", label: "Ring (अंगूठी)" },
                  { value: "Earrings", label: "Earrings / Jhumka (झुमकी)" },
                  { value: "Chains", label: "Chains / Mangalsutra (मंगलसूत्र)" },
                ]}
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <GlassInput
                label="Target Weight (g) *"
                type="number"
                step="0.001"
                value={bookTargetWeight}
                onChange={(e) => setBookTargetWeight(e.target.value)}
                required
              />
              <GlassSelect
                label="Purity"
                value={bookPurity}
                onChange={(val) => setBookPurity(val)}
                options={[
                  { value: "22K (916)", label: "22K (916 BIS Hallmark)", dotColor: "#D99B26" },
                  { value: "18K (750)", label: "18K (750 Diamond Setting)", dotColor: "#E07A38" },
                  { value: "24K (999)", label: "24K (999 Pure Bullion)", dotColor: "#B67B14" },
                ]}
              />
              <GlassInput
                label="Estimated Total Amount (₹) *"
                type="number"
                prefixSymbol="₹"
                value={bookEstTotal}
                onChange={(e) => setBookEstTotal(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-black/40 border border-white/[0.06]">
              <GlassSelect
                label="Rate Policy (भाव तय नियम)"
                value={bookRateMode}
                onChange={(val) =>
                  setBookRateMode(val as "rate_fixed_at_booking" | "market_rate_on_delivery")
                }
                options={[
                  {
                    value: "rate_fixed_at_booking",
                    label: "LOCKED_RATE — Lock Today's Rate (भाव पक्का)",
                    dotColor: "#D99B26",
                  },
                  {
                    value: "market_rate_on_delivery",
                    label: "DELIVERY_DATE_RATE — Delivery Date Sarafa Rate",
                    dotColor: "#4F8FF7",
                  },
                ]}
              />
              {bookRateMode === "rate_fixed_at_booking" && (
                <GlassInput
                  label="Locked Gold Rate (₹/10g) *"
                  type="number"
                  value={bookFixedRate}
                  onChange={(e) => setBookFixedRate(e.target.value)}
                  required
                />
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <GlassInput
                label="Advance Deposit (₹) *"
                type="number"
                prefixSymbol="₹"
                value={bookAdvance}
                onChange={(e) => setBookAdvance(e.target.value)}
                required
              />
              <GlassSelect
                label="Advance Mode"
                value={bookAdvanceMode}
                onChange={(val) => setBookAdvanceMode(val as "Cash" | "UPI" | "Bank" | "OldGold")}
                options={[
                  { value: "UPI", label: "UPI / GPay / PhonePe", dotColor: "#4F8FF7" },
                  { value: "Cash", label: "Cash in Drawer (रोकड़)", dotColor: "#1B7F46" },
                  { value: "Bank", label: "Bank NEFT / IMPS", dotColor: "#9B6CF6" },
                  { value: "OldGold", label: "Old Gold Scrap Exchange", dotColor: "#D99B26" },
                ]}
              />
              <GlassInput
                label="Delivery Due Date *"
                type="date"
                value={bookDueDate}
                onChange={(e) => setBookDueDate(e.target.value)}
                required
              />
            </div>

            <GlassInput
              label="Design Instructions & Notes"
              placeholder="e.g. Red enamel meena on rear, safety chain lock..."
              value={bookNotes}
              onChange={(e) => setBookNotes(e.target.value)}
            />

            <div className="flex flex-wrap items-center gap-4 p-2.5 rounded-lg bg-black/25 border border-white/[0.05]">
              <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={bookConsentWa}
                  onChange={(e) => setBookConsentWa(e.target.checked)}
                />
                WhatsApp Alert Consent
              </label>
              <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={bookConsentEmail}
                  onChange={(e) => setBookConsentEmail(e.target.checked)}
                />
                Email Alert Consent
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsBookingModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Book Order &amp; Collect Advance
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 3: Handover Settlement */}
      {settlementTarget && (
        <GlassDialog
          isOpen={Boolean(settlementTarget)}
          onClose={() => setSettlementTarget(null)}
          title={
            settlementTarget.kind === "repair"
              ? `Handover & Settle ${settlementTarget.repair?.repairNumber}`
              : `Deliver & Settle ${settlementTarget.booking?.bookingNumber}`
          }
          description="Settles held GL 2030 advance and records final balance payment to Service Revenue (GL 3020)."
          maxWidth="md"
        >
          <form onSubmit={handleSettlementSubmit} className="space-y-4 text-xs">
            {settlementTarget.kind === "repair" && (
              <div className="grid grid-cols-2 gap-3">
                <GlassInput
                  label="Delivered Gross Wt (g)"
                  type="number"
                  step="0.001"
                  value={settleWeight}
                  onChange={(e) => setSettleWeight(e.target.value)}
                  required
                />
                <GlassInput
                  label="Final Repair Charges (₹)"
                  type="number"
                  prefixSymbol="₹"
                  value={settleFinalCharges}
                  onChange={(e) => setSettleFinalCharges(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label="Balance Collected Now (₹)"
                type="number"
                prefixSymbol="₹"
                value={settlePayAmount}
                onChange={(e) => setSettlePayAmount(e.target.value)}
                required
              />
              <GlassSelect
                label="Payment Mode"
                value={settlePayMode}
                onChange={(v) => setSettlePayMode(v)}
                options={[
                  { value: "UPI", label: "UPI (GL 1030)" },
                  { value: "Cash", label: "Cash (GL 1010)" },
                  { value: "Bank", label: "Bank / Card (GL 1020)" },
                ]}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setSettlementTarget(null)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Confirm Handover &amp; Post Settlement
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 4: Additional Deposit */}
      {depositTarget && (
        <GlassDialog
          isOpen={Boolean(depositTarget)}
          onClose={() => setDepositTarget(null)}
          title={`Record Deposit — ${depositTarget.number}`}
          description="Posts advance deposit to GL 2030 Customer Advances."
          maxWidth="sm"
        >
          <form onSubmit={handleDepositSubmit} className="space-y-4 text-xs">
            <GlassInput
              label="Deposit Amount (₹) *"
              type="number"
              prefixSymbol="₹"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              required
            />
            <GlassSelect
              label="Payment Mode"
              value={depositMode}
              onChange={(v) => setDepositMode(v)}
              options={[
                { value: "UPI", label: "UPI" },
                { value: "Cash", label: "Cash" },
                { value: "Bank", label: "Bank Transfer" },
              ]}
            />
            <div className="flex justify-end gap-2">
              <GlassButton variant="ghost" type="button" onClick={() => setDepositTarget(null)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Save Deposit
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 5: Cancel & Refund */}
      {cancelTarget && (
        <GlassDialog
          isOpen={Boolean(cancelTarget)}
          onClose={() => setCancelTarget(null)}
          title={`Cancel & Refund — ${cancelTarget.number}`}
          description="Records auditable cancellation, ServicePayment REFUND, and mirror GL reversal (Dr 2030 / Cr Cash-Bank)."
          maxWidth="md"
        >
          <form onSubmit={handleCancelSubmit} className="space-y-4 text-xs">
            <GlassInput
              label="Cancellation Reason *"
              placeholder="e.g. Customer postponed event / design changed"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <GlassInput
                label={`Refund Amount (Max ${formatINR(cancelTarget.maxRefundable)})`}
                type="number"
                prefixSymbol="₹"
                value={cancelRefundAmount}
                onChange={(e) => setCancelRefundAmount(e.target.value)}
                required
              />
              <GlassSelect
                label="Refund Mode"
                value={cancelRefundMode}
                onChange={(v) => setCancelRefundMode(v)}
                options={[
                  { value: "Cash", label: "Cash (GL 1010)" },
                  { value: "UPI", label: "UPI (GL 1030)" },
                  { value: "Bank", label: "Bank Transfer (GL 1020)" },
                ]}
              />
            </div>
            <div className="flex justify-end gap-2">
              <GlassButton variant="ghost" type="button" onClick={() => setCancelTarget(null)}>
                Keep Active
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Confirm Cancellation &amp; Refund
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 6: Consent Verification Prompt */}
      {consentPrompt && (
        <GlassDialog
          isOpen={Boolean(consentPrompt)}
          onClose={() => setConsentPrompt(null)}
          title="Customer Notification Consent Required"
          description="Verify customer opt-in before dispatching automated readiness alerts."
          maxWidth="sm"
        >
          <div className="space-y-4 text-xs">
            <p className="text-[var(--text-secondary)]">
              Customer <strong>{consentPrompt.record.customerName}</strong> does not yet have{" "}
              <strong className="uppercase">{consentPrompt.channel}</strong> consent recorded on this slip.
            </p>
            {consentPrompt.channel === "email" && (
              <GlassInput
                label="Customer Email Address *"
                type="email"
                placeholder="customer@email.com"
                value={consentPrompt.emailInput}
                onChange={(e) =>
                  setConsentPrompt((prev) =>
                    prev ? { ...prev, emailInput: e.target.value } : null
                  )
                }
                required
              />
            )}
            <div className="flex justify-end gap-2">
              <GlassButton variant="ghost" onClick={() => setConsentPrompt(null)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" onClick={confirmAndSendConsentAlert}>
                Confirm Consent &amp; Send
              </GlassButton>
            </div>
          </div>
        </GlassDialog>
      )}

      {/* Modal 7: Printable Intake & Delivery Receipt */}
      <PrintableServiceReceipt
        isOpen={Boolean(receiptTarget)}
        onClose={() => setReceiptTarget(null)}
        shopName={shopName}
        repair={receiptTarget?.repair}
        booking={receiptTarget?.booking}
      />
    </div>
  );
};
