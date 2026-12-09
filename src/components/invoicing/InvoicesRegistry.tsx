"use client";

import React, { useState } from "react";
import { FinalizedInvoice } from "../../modules/invoicing/types";
import { formatINR, formatGrams } from "../../lib/formatters";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import {
  Receipt,
  Search,
  Printer,
  Calendar,
  User,
  ArrowUpRight,
  CheckCircle2,
  Coins,
} from "lucide-react";

export interface InvoicesRegistryProps {
  invoices: FinalizedInvoice[];
  onSelectInvoice: (invoice: FinalizedInvoice) => void;
  onCreateNewBill: () => void;
}

export const InvoicesRegistry: React.FC<InvoicesRegistryProps> = ({
  invoices,
  onSelectInvoice,
  onCreateNewBill,
}) => {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredInvoices = invoices.filter((inv) => {
    const q = searchQuery.toLowerCase();
    return (
      inv.invoiceNumber.toLowerCase().includes(q) ||
      inv.customer.name.toLowerCase().includes(q) ||
      inv.customer.phone.includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Invoice Registry &amp; Counter Bills
          </h1>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Immutable transaction records with locked gold &amp; silver rate snapshots
          </p>
        </div>
        <GlassButton
          variant="primary"
          size="sm"
          onClick={onCreateNewBill}
          icon={<ArrowUpRight size={14} />}
        >
          New Counter Bill
        </GlassButton>
      </div>

      {/* Search Bar */}
      <div className="max-w-md">
        <GlassInput
          placeholder="Search by Invoice No, Customer, or Phone..."
          prefixSymbol={<Search size={14} />}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {/* Invoices Table */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)] uppercase tracking-wider text-[11px] bg-[var(--surface-secondary)]">
                <th className="py-3 px-4 font-semibold">Bill No.</th>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold">Customer</th>
                <th className="py-3 px-4 font-semibold">Items &amp; Net Wt</th>
                <th className="py-3 px-4 font-semibold text-right">Amount (₹)</th>
                <th className="py-3 px-4 font-semibold text-center">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-[var(--text-secondary)]">
                    No matching invoices found.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const totalGrams = inv.items.reduce(
                    (acc, item) => acc + item.netWeight,
                    0
                  );
                  return (
                    <tr
                      key={inv.id}
                      className="hover:bg-[var(--surface-secondary)]/60 transition-colors group cursor-pointer"
                      onClick={() => onSelectInvoice(inv)}
                    >
                      <td className="py-3.5 px-4 font-mono font-semibold text-[var(--text-primary)]">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                        {inv.invoiceDate}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {inv.customer.name}
                        </div>
                        {inv.customer.phone && (
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {inv.customer.phone}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-[var(--text-primary)]">
                          {inv.items.map((i) => i.name).join(", ")}
                        </div>
                        <div className="text-[11px] text-[var(--accent-gold-text)] font-mono font-medium">
                          {formatGrams(totalGrams)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-[var(--text-primary)] text-sm num-tabular">
                        {formatINR(inv.grandTotal)}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border border-[var(--accent-emerald-border)] capitalize">
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectInvoice(inv);
                          }}
                          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] transition-colors"
                          title="Print / View Invoice"
                        >
                          <Printer size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
