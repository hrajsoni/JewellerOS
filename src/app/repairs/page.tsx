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

function RepairsContent() {
  const { repairs, bookings, activeTenant, refreshData } = useShowroom();

  const handleCreateRepair = (input: CreateRepairInput) => {
    createRepairJob(input, activeTenant.id);
    void refreshData();
  };

  const handleUpdateRepairStatus = (input: UpdateRepairStatusInput) => {
    updateRepairStatus(input, activeTenant.id);
    void refreshData();
  };

  const handleCreateBooking = (input: CreateBookingInput) => {
    createBookingOrder(input, activeTenant.id);
    void refreshData();
  };

  const handleUpdateBookingStatus = (bookingId: string, status: BookingStatus) => {
    updateBookingStatus(bookingId, status, activeTenant.id);
    void refreshData();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Customer Repairs & Custom Orders</h1>
        <p className="text-xs text-[var(--text-tertiary)] mt-1">
          Intake weight, polish & stone resetting jobs, custom advance bookings, and automated WhatsApp delivery alerts.
        </p>
      </div>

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
