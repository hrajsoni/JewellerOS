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
import { neonApi } from "../../lib/neonApi";

function RepairsContent() {
  const { repairs, bookings, activeTenant, refreshData } = useShowroom();

  const handleCreateRepair = async (input: CreateRepairInput) => {
    const res = await neonApi.createRepair(activeTenant.id, input);
    if (!res) {
      createRepairJob(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleUpdateRepairStatus = async (input: UpdateRepairStatusInput) => {
    const res = await neonApi.updateRepairStatus(input);
    if (!res) {
      updateRepairStatus(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleCreateBooking = async (input: CreateBookingInput) => {
    const res = await neonApi.createBooking(activeTenant.id, input);
    if (!res) {
      createBookingOrder(input, activeTenant.id);
    }
    await refreshData();
  };

  const handleUpdateBookingStatus = async (bookingId: string, status: BookingStatus) => {
    const res = await neonApi.updateBookingStatus(bookingId, status);
    if (!res) {
      updateBookingStatus(bookingId, status, activeTenant.id);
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
