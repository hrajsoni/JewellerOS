"use client";

import React from "react";
import { Printer, ShieldCheck } from "lucide-react";
import { GlassDialog } from "../glass/GlassDialog";
import { GlassButton } from "../glass/GlassButton";
import { formatGrams, formatINR } from "../../lib/formatters";
import type { CustomBookingOrder, RepairJob } from "../../modules/repairs/types";

export interface PrintableServiceReceiptProps {
  isOpen: boolean;
  onClose: () => void;
  shopName: string;
  repair?: RepairJob | null;
  booking?: CustomBookingOrder | null;
}

export const PrintableServiceReceipt: React.FC<PrintableServiceReceiptProps> = ({
  isOpen,
  onClose,
  shopName,
  repair,
  booking,
}) => {
  if (!isOpen || (!repair && !booking)) return null;

  const isRepair = Boolean(repair);
  const title = isRepair
    ? repair?.status === "delivered"
      ? `Repair Delivery Receipt — ${repair.repairNumber}`
      : `Repair Intake & Custody Slip — ${repair?.repairNumber}`
    : booking?.status === "delivered"
    ? `Custom Order Delivery Receipt — ${booking.bookingNumber}`
    : `Custom Order Booking Receipt — ${booking?.bookingNumber}`;

  return (
    <GlassDialog
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      description="Print-ready showroom counter voucher"
      maxWidth="lg"
    >
      <div className="space-y-4 text-xs">
        <div
          id="printable-service-receipt"
          className="rounded-xl bg-white text-slate-900 p-6 border border-slate-200 space-y-4 print:border-0 print:p-2"
        >
          {/* Header */}
          <div className="flex items-start justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-lg font-bold tracking-tight text-slate-900 uppercase">
                {shopName}
              </h3>
              <p className="text-[11px] font-semibold text-amber-700 mt-0.5 flex items-center gap-1">
                <ShieldCheck size={13} />
                {isRepair
                  ? "CUSTOMER-OWNED CUSTODY SLIP (EXCLUDED FROM STORE INVENTORY)"
                  : "CUSTOM ORDER BOOKING & ADVANCE RECEIPT"}
              </p>
            </div>
            <div className="text-right">
              <div className="font-mono font-bold text-sm text-slate-900">
                {isRepair ? repair!.repairNumber : booking!.bookingNumber}
              </div>
              <div className="text-[11px] text-slate-500">
                Status: <strong className="uppercase">{isRepair ? repair!.status.replace(/_/g, " ") : booking!.status}</strong>
              </div>
            </div>
          </div>

          {/* Customer & Dates */}
          <div className="grid grid-cols-2 gap-4 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Customer</div>
              <div className="font-semibold text-slate-900 text-sm">
                {isRepair ? repair!.customerName : booking!.customerName}
              </div>
              <div className="text-[11px] text-slate-600">
                Phone: {isRepair ? repair!.customerPhone : booking!.customerPhone}
              </div>
              {(isRepair ? repair!.customerEmail : booking!.customerEmail) && (
                <div className="text-[11px] text-slate-600">
                  Email: {isRepair ? repair!.customerEmail : booking!.customerEmail}
                </div>
              )}
            </div>
            <div className="text-right space-y-0.5">
              <div className="text-[11px] text-slate-600">
                Issued:{" "}
                <strong>
                  {new Date(
                    isRepair ? repair!.createdAt : booking!.createdAt
                  ).toLocaleDateString("en-IN")}
                </strong>
              </div>
              <div className="text-[11px] text-slate-600">
                Promised Delivery:{" "}
                <strong>
                  {new Date(
                    isRepair ? repair!.expectedDeliveryDate : booking!.dueDate
                  ).toLocaleDateString("en-IN")}
                </strong>
              </div>
              {isRepair && repair!.deliveredAt && (
                <div className="text-[11px] text-emerald-700 font-semibold">
                  Delivered: {new Date(repair!.deliveredAt).toLocaleDateString("en-IN")}
                </div>
              )}
              {!isRepair && booking!.cancelledAt && (
                <div className="text-[11px] text-rose-700 font-semibold">
                  Cancelled: {new Date(booking!.cancelledAt).toLocaleDateString("en-IN")}
                </div>
              )}
            </div>
          </div>

          {/* Ornament & Terms */}
          {isRepair && repair ? (
            <div className="space-y-2.5">
              <div className="border border-slate-200 rounded-lg p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer Ornament:</span>
                  <strong className="text-slate-900">{repair.ornamentDescription}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Intake Gross / Net Weight:</span>
                  <strong className="font-mono">
                    {formatGrams(repair.intakeGrossWeight)} / {formatGrams(repair.intakeNetWeight)}
                  </strong>
                </div>
                {repair.deliveredGrossWeight !== undefined && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Delivered Weight:</span>
                    <strong className="font-mono">{formatGrams(repair.deliveredGrossWeight)}</strong>
                  </div>
                )}
                {repair.assignedKarigarName && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Workshop Karigar:</span>
                    <span>{repair.assignedKarigarName}</span>
                  </div>
                )}
                <div className="pt-1 border-t border-slate-100">
                  <span className="text-slate-500 block text-[10px] uppercase">Condition Notes</span>
                  <p className="text-slate-800">{repair.conditionNotes || "—"}</p>
                </div>
                {repair.agreedServices && (
                  <div className="pt-1 border-t border-slate-100">
                    <span className="text-slate-500 block text-[10px] uppercase">Agreed Services</span>
                    <p className="text-slate-800">{repair.agreedServices}</p>
                  </div>
                )}
                {repair.intakePhotos && repair.intakePhotos.length > 0 && (
                  <div className="pt-1 border-t border-slate-100">
                    <span className="text-slate-500 block text-[10px] uppercase">
                      Intake Photo References ({repair.intakePhotos.length})
                    </span>
                    <ul className="list-disc pl-4 text-[10px] text-slate-600">
                      {repair.intakePhotos.map((p, idx) => (
                        <li key={idx}>{p.caption ? `${p.caption} — ` : ""}{p.url}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-lg p-3 space-y-1 bg-slate-50">
                <div className="flex justify-between">
                  <span className="text-slate-600">Estimated / Final Charges:</span>
                  <strong className="font-mono">{formatINR(repair.finalCharges)}</strong>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Advance Paid:</span>
                  <strong className="font-mono">{formatINR(repair.advancePaid ?? 0)}</strong>
                </div>
                {(repair.refundedAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-rose-700">
                    <span>Refunded on Cancellation:</span>
                    <strong className="font-mono">{formatINR(repair.refundedAmount ?? 0)}</strong>
                  </div>
                )}
                <div className="flex justify-between pt-1 border-t border-slate-200 font-bold text-slate-900">
                  <span>{repair.status === "delivered" ? "Settled Total:" : "Balance Due at Handover:"}</span>
                  <span className="font-mono">
                    {repair.status === "delivered"
                      ? formatINR(repair.finalCharges)
                      : formatINR(Math.max(0, repair.finalCharges - (repair.advancePaid ?? 0)))}
                  </span>
                </div>
                {repair.cancelReason && (
                  <div className="text-[11px] text-rose-700 pt-1">
                    Cancellation Reason: {repair.cancelReason}
                  </div>
                )}
              </div>
            </div>
          ) : booking ? (
            <div className="space-y-2.5">
              <div className="border border-slate-200 rounded-lg p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Custom Design Title:</span>
                  <strong className="text-slate-900">{booking.title}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Target Weight & Purity:</span>
                  <strong className="font-mono">
                    {booking.targetWeightGrams.toFixed(3)} g ({booking.purity})
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Rate Policy:</span>
                  <strong>
                    {booking.pricingPolicy === "LOCKED_RATE" ||
                    booking.agreedRateMode === "rate_fixed_at_booking"
                      ? `LOCKED_RATE @ ₹${booking.fixedGoldRate?.toLocaleString("en-IN")}/10g`
                      : "DELIVERY_DATE_RATE (Sarafa market rate on delivery)"}
                  </strong>
                </div>
                {booking.notes && (
                  <div className="pt-1 border-t border-slate-100">
                    <span className="text-slate-500 block text-[10px] uppercase">Design Notes</span>
                    <p className="text-slate-800">{booking.notes}</p>
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-lg p-3 space-y-1 bg-slate-50">
                <div className="flex justify-between">
                  <span className="text-slate-600">Estimated Total:</span>
                  <strong className="font-mono">{formatINR(booking.estimatedTotal)}</strong>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Advance Deposited ({booking.advancePaymentMode}):</span>
                  <strong className="font-mono">{formatINR(booking.advanceReceivedAmount)}</strong>
                </div>
                {(booking.refundedAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-rose-700">
                    <span>Refunded Amount:</span>
                    <strong className="font-mono">{formatINR(booking.refundedAmount ?? 0)}</strong>
                  </div>
                )}
                <div className="flex justify-between pt-1 border-t border-slate-200 font-bold text-slate-900">
                  <span>Balance on Delivery:</span>
                  <span className="font-mono">
                    {formatINR(
                      Math.max(
                        0,
                        booking.estimatedTotal -
                          Math.max(0, booking.advanceReceivedAmount - (booking.refundedAmount ?? 0))
                      )
                    )}
                  </span>
                </div>
                {booking.cancelReason && (
                  <div className="text-[11px] text-rose-700 pt-1">
                    Cancellation Reason: {booking.cancelReason}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* Signatures */}
          <div className="grid grid-cols-2 gap-6 pt-6 border-t border-dashed border-slate-300 text-[11px] text-slate-600">
            <div>
              <div className="h-8 border-b border-slate-300" />
              <div className="mt-1">Customer Signature (Weight & Condition Verified)</div>
            </div>
            <div className="text-right">
              <div className="h-8 border-b border-slate-300" />
              <div className="mt-1">Authorized Counter Signatory ({shopName})</div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 print:hidden">
          <GlassButton variant="ghost" onClick={onClose}>
            Close
          </GlassButton>
          <GlassButton
            variant="primary"
            icon={<Printer size={14} />}
            onClick={() => window.print()}
          >
            Print Receipt
          </GlassButton>
        </div>
      </div>
    </GlassDialog>
  );
};
