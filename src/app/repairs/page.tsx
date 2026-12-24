"use client";

import React from "react";
import { AppShell } from "../../components/layout/AppShell";
import { RepairsManager } from "../../components/repairs/RepairsManager";
import { useShowroom } from "../../context/ShowroomContext";
import {
  CreateRepairInput,
  UpdateRepairStatusInput,
  CreateBookingInput,
  BookingStatus,
} from "../../modules/repairs/types";
import {
  createRepairJob,
  updateRepairStatus,
  createBookingOrder,
  updateBookingStatus,
} from "../../modules/repairs/store";

async function callRepairsApi(
  method: "POST" | "PATCH",
  body: Record<string, unknown>
): Promise<{ ok: true; data: any } | { ok: false; offline: boolean; error: string }> {
  try {
    const res = await fetch("/api/repairs", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        offline: false,
        error: json?.error || `Request failed (${res.status})`,
      };
    }
    return { ok: true, data: json };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

function RepairsContent() {
  const { repairs, bookings, activeTenant, refreshData } = useShowroom();

  const handleCreateRepair = async (input: CreateRepairInput) => {
    const res = await callRepairsApi("POST", {
      businessId: activeTenant.id,
      action: "create_repair",
      payload: input,
    });
    if (!res.ok) {
      if (res.offline) {
        createRepairJob(input, activeTenant.id);
      } else {
        throw new Error(res.error);
      }
    }
    await refreshData();
  };

  const handleUpdateRepairStatus = async (input: UpdateRepairStatusInput) => {
    const action =
      input.status === "cancelled"
        ? "cancel_repair"
        : input.paymentAmount && !input.status
        ? "record_repair_deposit"
        : "update_repair";

    const res = await callRepairsApi("PATCH", {
      action,
      id: input.repairId,
      status: input.status,
      finalCharges: input.finalCharges,
      deliveredGrossWeight: input.deliveredGrossWeight,
      conditionNotes: input.conditionNotes,
      agreedServices: input.agreedServices,
      intakePhotos: input.intakePhotos,
      paymentAmount: input.paymentAmount,
      paymentMode: input.paymentMode,
      cancelReason: input.cancelReason,
      refundAmount: input.refundAmount,
      refundMode: input.refundMode,
      idempotencyKey: input.idempotencyKey,
    });

    if (!res.ok) {
      if (res.offline) {
        updateRepairStatus(input, activeTenant.id);
      } else {
        throw new Error(res.error);
      }
    }
    await refreshData();
  };

  const handleCreateBooking = async (input: CreateBookingInput) => {
    const res = await callRepairsApi("POST", {
      businessId: activeTenant.id,
      action: "create_booking",
      payload: input,
    });
    if (!res.ok) {
      if (res.offline) {
        createBookingOrder(input, activeTenant.id);
      } else {
        throw new Error(res.error);
      }
    }
    await refreshData();
  };

  const handleUpdateBookingStatus = async (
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
  ) => {
    const action =
      extra?.action || (status === "cancelled" ? "cancel_booking" : "update_booking");
    const res = await callRepairsApi("PATCH", {
      action,
      id: bookingId,
      ...(action === "record_booking_deposit" ? {} : { status }),
      paymentAmount: extra?.paymentAmount,
      paymentMode: extra?.paymentMode,
      cancelReason: extra?.cancelReason,
      refundAmount: extra?.refundAmount,
      refundMode: extra?.refundMode,
    });

    if (!res.ok) {
      if (res.offline) {
        updateBookingStatus(bookingId, status, activeTenant.id, extra);
      } else {
        throw new Error(res.error);
      }
    }
    await refreshData();
  };

  return (
    <div className="space-y-6">
      <RepairsManager
        repairs={repairs}
        bookings={bookings}
        onCreateRepair={handleCreateRepair}
        onUpdateRepairStatus={handleUpdateRepairStatus}
        onCreateBooking={handleCreateBooking}
        onUpdateBookingStatus={handleUpdateBookingStatus}
        shopName={activeTenant.businessName}
        tenantId={activeTenant.id}
      />
    </div>
  );
}

export default function RepairsPage() {
  return (
    <AppShell>
      <RepairsContent />
    </AppShell>
  );
}
