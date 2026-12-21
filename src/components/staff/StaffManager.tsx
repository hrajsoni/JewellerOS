"use client";

import React, { useState } from "react";
import {
  StaffMember,
  StaffPaymentRecord,
  StaffRole,
  StaffSalaryPeriodRecord,
  AddStaffInput,
  IssueAdvanceInput,
  PaySalaryInput,
  UpdateStaffInput,
  ReverseStaffPaymentInput,
} from "../../modules/staff/types";
import { formatINR } from "../../lib/formatters";
import { toIstDateString } from "../../lib/datePolicy";
import { GlassPanel } from "../glass/GlassPanel";
import { GlassButton } from "../glass/GlassButton";
import { GlassBadge } from "../glass/GlassBadge";
import { GlassInput } from "../glass/GlassInput";
import { GlassSelect } from "../glass/GlassSelect";
import { GlassDialog } from "../glass/GlassDialog";
import {
  Users,
  Plus,
  Search,
  Phone,
  Edit3,
  RotateCcw,
  AlertCircle,
} from "lucide-react";

export interface StaffManagerProps {
  staffList: StaffMember[];
  paymentRecords: StaffPaymentRecord[];
  salaryPeriods?: StaffSalaryPeriodRecord[];
  onAddStaff: (input: AddStaffInput) => Promise<void> | void;
  onUpdateStaff?: (input: UpdateStaffInput) => Promise<void> | void;
  onIssueAdvance: (input: IssueAdvanceInput) => Promise<void> | void;
  onPaySalary: (input: PaySalaryInput) => Promise<void> | void;
  onReversePayment?: (input: ReverseStaffPaymentInput) => Promise<void> | void;
  shopName: string;
}

const ROLE_OPTIONS = [
  { value: "Counter Salesman", label: "Counter Salesman (काउंटर विक्रेता)" },
  { value: "Senior Sales Executive", label: "Senior Sales Executive" },
  { value: "Safe & Vault Custodian", label: "Safe & Vault Custodian (तिजोरी रक्षक)" },
  { value: "Billing Accountant", label: "Billing Accountant (मुनीम / एकाउंटेंट)" },
  { value: "Store Manager", label: "Store Manager (दुकान प्रबंधक)" },
  { value: "Karigar Supervisor", label: "Karigar Supervisor" },
];

const CATEGORY_LABELS: Record<string, { label: string; badge: "coral" | "emerald" | "gold" | "neutral" }> = {
  ADVANCE: { label: "Advance (पेशगी)", badge: "coral" },
  LOAN: { label: "Staff Loan (ऋण)", badge: "coral" },
  KHARCHA: { label: "Daily Kharcha (दुकान खर्च)", badge: "gold" },
  PART_SALARY: { label: "Part Salary (आंशिक वेतन)", badge: "emerald" },
  SALARY_SETTLEMENT: { label: "Salary Settlement (वेतन)", badge: "emerald" },
  INCENTIVE: { label: "Incentive / Bonus", badge: "emerald" },
  DEDUCTION: { label: "Deduction (कटौती)", badge: "gold" },
  RESIGNATION_SETTLEMENT: { label: "Final Settlement", badge: "emerald" },
  REVERSAL: { label: "Reversed (रद्द)", badge: "neutral" },
};

function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const StaffManager: React.FC<StaffManagerProps> = ({
  staffList,
  paymentRecords,
  salaryPeriods = [],
  onAddStaff,
  onUpdateStaff,
  onIssueAdvance,
  onPaySalary,
  onReversePayment,
  shopName,
}) => {
  const istToday = toIstDateString();
  const currentIstMonth = istToday.slice(0, 7);

  const [activeTab, setActiveTab] = useState<"directory" | "payments">("directory");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isAdvanceModalOpen, setIsAdvanceModalOpen] = useState(false);
  const [isSalaryModalOpen, setIsSalaryModalOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<StaffPaymentRecord | null>(null);
  const [reverseReason, setReverseReason] = useState("Wrong entry correction");
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);

  // Add Staff State
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+91 ");
  const [role, setRole] = useState<StaffRole>("Counter Salesman");
  const [salary, setSalary] = useState("25000");
  const [aadhaar, setAadhaar] = useState("");
  const [notes, setNotes] = useState("");

  // Edit Staff State
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editRole, setEditRole] = useState<StaffRole>("Counter Salesman");
  const [editSalary, setEditSalary] = useState("");
  const [editStatus, setEditStatus] = useState<StaffMember["status"]>("active");

  // Issue Advance / Loan / Kharcha State
  const [advCategory, setAdvCategory] = useState<"ADVANCE" | "LOAN" | "KHARCHA">("ADVANCE");
  const [advAmount, setAdvAmount] = useState("");
  const [advDate, setAdvDate] = useState(istToday);
  const [advMethod, setAdvMethod] = useState<"Cash" | "UPI" | "Bank Transfer">("Cash");
  const [advNotes, setAdvNotes] = useState("Cash counter advance");

  // Payroll / Salary / Incentive / Deduction State
  const [salaryAction, setSalaryAction] = useState<
    "PART_SALARY" | "SALARY_SETTLEMENT" | "INCENTIVE" | "DEDUCTION" | "RESIGNATION_SETTLEMENT"
  >("PART_SALARY");
  const [salaryMonth, setSalaryMonth] = useState(currentIstMonth);
  const [salPaymentDate, setSalPaymentDate] = useState(istToday);
  const [deductAdvance, setDeductAdvance] = useState("0");
  const [salPaidAmount, setSalPaidAmount] = useState("");
  const [salMethod, setSalMethod] = useState<"Cash" | "UPI" | "Bank Transfer">("Bank Transfer");
  const [salNotes, setSalNotes] = useState("");

  // Aggregates
  const totalMonthlyPayroll = staffList
    .filter((s) => s.status === "active")
    .reduce((sum, s) => sum + s.monthlySalary, 0);

  const totalOutstandingAdvances = staffList.reduce((sum, s) => sum + s.advanceBalance, 0);

  const reversedIds = new Set(
    paymentRecords.map((p) => p.reversedPaymentId).filter((id): id is string => Boolean(id))
  );

  const getPeriodForStaff = (staffId: string, monthYear: string) =>
    salaryPeriods.find((p) => p.staffId === staffId && p.monthYear === monthYear);

  const filteredStaff = staffList.filter((s) => {
    const q = searchQuery.toLowerCase();
    return s.name.toLowerCase().includes(q) || s.phone.includes(q) || s.role.toLowerCase().includes(q);
  });

  const filteredPayments = paymentRecords.filter((p) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      p.staffName.toLowerCase().includes(q) ||
      (p.voucherNumber || p.id).toLowerCase().includes(q) ||
      (p.notes || "").toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (categoryFilter === "ALL") return true;
    const cat = p.transactionCategory || (p.type === "advance" ? "ADVANCE" : "SALARY_SETTLEMENT");
    if (categoryFilter === "ADVANCES") return cat === "ADVANCE" || cat === "LOAN" || cat === "KHARCHA";
    if (categoryFilter === "SALARY")
      return cat === "PART_SALARY" || cat === "SALARY_SETTLEMENT" || cat === "RESIGNATION_SETTLEMENT";
    if (categoryFilter === "ADJUSTMENTS")
      return cat === "INCENTIVE" || cat === "DEDUCTION" || cat === "REVERSAL";
    return true;
  });

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await onAddStaff({
        name,
        phone,
        role,
        monthlySalary: parseFloat(salary) || 0,
        aadhaar: aadhaar || undefined,
        notes: notes || undefined,
      });
      setIsAddModalOpen(false);
      setName("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save employee");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff || !onUpdateStaff) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await onUpdateStaff({
        staffId: selectedStaff.id,
        name: editName.trim(),
        phone: editPhone.trim(),
        role: editRole,
        monthlySalary: parseFloat(editSalary) || selectedStaff.monthlySalary,
        status: editStatus,
      });
      setIsEditModalOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update employee");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdvanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff || !advAmount) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await onIssueAdvance({
        staffId: selectedStaff.id,
        amount: parseFloat(advAmount) || 0,
        transactionCategory: advCategory,
        paymentMethod: advMethod,
        paymentDate: advDate,
        notes: advNotes,
        idempotencyKey: makeIdempotencyKey("staff-adv"),
      });
      setIsAdvanceModalOpen(false);
      setAdvAmount("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to record staff payment");
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedPeriod = selectedStaff ? getPeriodForStaff(selectedStaff.id, salaryMonth) : undefined;
  const activeBaseRemaining = selectedStaff
    ? selectedPeriod
      ? selectedPeriod.remainingPayable
      : selectedStaff.monthlySalary
    : 0;

  const handleSalarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;
    setActionError(null);
    setIsSubmitting(true);
    const advDed =
      salaryAction === "INCENTIVE" || salaryAction === "DEDUCTION"
        ? 0
        : Math.min(selectedStaff.advanceBalance, Math.max(0, parseFloat(deductAdvance) || 0));
    const enteredAmount = Math.max(0, parseFloat(salPaidAmount) || 0);

    try {
      await onPaySalary({
        staffId: selectedStaff.id,
        salaryMonth,
        baseSalary: selectedStaff.monthlySalary,
        deductAdvance: advDed,
        netPaid: salaryAction === "INCENTIVE" || salaryAction === "DEDUCTION" ? 0 : enteredAmount,
        amount: salaryAction === "INCENTIVE" || salaryAction === "DEDUCTION" ? enteredAmount : enteredAmount,
        transactionCategory: salaryAction,
        paymentMethod: salMethod,
        paymentDate: salPaymentDate,
        notes: salNotes,
        idempotencyKey: makeIdempotencyKey("staff-sal"),
      });
      setIsSalaryModalOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to post salary transaction");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReverseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || !onReversePayment) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await onReversePayment({
        paymentId: reverseTarget.id,
        reason: reverseReason.trim() || "Reversal requested",
        idempotencyKey: makeIdempotencyKey("staff-rev"),
      });
      setReverseTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to reverse transaction");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold-text)] border border-[var(--accent-gold-border)]">
              <Users size={18} />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Staff &amp; Payroll (स्टाफ व वेतन खाता)
            </h1>
          </div>
          <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] mt-1">
            Showroom sales associates, vault custodians, cash advance (रोखड़ पेशगी) &amp; monthly salary register for {shopName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="primary"
            size="sm"
            icon={<Plus size={15} />}
            onClick={() => setIsAddModalOpen(true)}
          >
            + Add Staff (नया कर्मचारी)
          </GlassButton>
        </div>
      </div>

      {/* Error Banner */}
      {actionError && (
        <div className="p-3 rounded-xl bg-[var(--accent-coral)]/15 border border-[var(--accent-coral)]/40 text-xs text-[var(--accent-coral)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-[11px] underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Aggregate Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Total Staff (कुल कर्मचारी)
          </span>
          <div className="text-2xl font-semibold text-[var(--text-primary)] num-tabular">
            {staffList.filter((s) => s.status === "active").length} Active
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Counter sales & custodians
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Monthly Payroll (मासिक वेतन दायित्व)
          </span>
          <div className="text-2xl font-semibold text-[#DFC488] num-tabular">
            {formatINR(totalMonthlyPayroll)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Base salaries liability
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Active Cash Advances (रोखड़ पेशगी)
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-coral)] num-tabular">
            {formatINR(totalOutstandingAdvances)}
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            To deduct from upcoming salary
          </span>
        </div>

        <div className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] space-y-1">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)] uppercase tracking-wider">
            Vault Keyholders (तिजोरी रक्षक)
          </span>
          <div className="text-2xl font-semibold text-[var(--accent-emerald)] num-tabular">
            {staffList.filter((s) => s.role.includes("Custodian") || s.role.includes("Manager")).length} Assigned
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] block">
            Custody verified
          </span>
        </div>
      </div>

      {/* Tabs & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06]">
        <div className="inline-flex p-1 rounded-lg bg-black/20 border border-white/[0.04] text-xs">
          <button
            onClick={() => setActiveTab("directory")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "directory"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Staff Directory & Balances ({staffList.length})
          </button>
          <button
            onClick={() => setActiveTab("payments")}
            className={`px-3 py-1 rounded text-xs transition-colors ${
              activeTab === "payments"
                ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Advances & Salary Payouts ({paymentRecords.length})
          </button>
        </div>

        <div className="relative flex-1 max-w-xs">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] pointer-events-none"
          />
          <input
            type="text"
            placeholder="Search employee name, role..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-black/30 border border-white/[0.08] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-[#C5A059]/60"
          />
        </div>
      </div>

      {/* View: Directory */}
      {activeTab === "directory" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredStaff.map((s) => {
            const curPeriod = getPeriodForStaff(s.id, currentIstMonth);
            const monthRemaining = curPeriod ? curPeriod.remainingPayable : s.monthlySalary;
            const monthPaid = curPeriod ? curPeriod.paidCashOrBankTotal + curPeriod.advanceRecoveredTotal : 0;

            return (
              <div
                key={s.id}
                className="p-5 rounded-xl bg-[var(--surface-primary)] border border-white/[0.06] hover:border-[#C5A059]/30 transition-all space-y-4"
              >
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <h3 className="font-semibold text-sm text-[var(--text-primary)]">
                      {s.name}
                    </h3>
                    <div className="text-[11px] text-[#DFC488] font-medium mt-0.5">
                      {s.role}
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)] flex items-center gap-1 mt-1">
                      <Phone size={10} /> {s.phone} · Joined {new Date(s.joiningDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {onUpdateStaff && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStaff(s);
                          setEditName(s.name);
                          setEditPhone(s.phone);
                          setEditRole(s.role);
                          setEditSalary(String(s.monthlySalary));
                          setEditStatus(s.status);
                          setActionError(null);
                          setIsEditModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[var(--text-secondary)] hover:text-[#DFC488] transition-colors"
                        title="Edit profile, salary or status"
                      >
                        <Edit3 size={12} />
                      </button>
                    )}
                    <GlassBadge variant={s.status === "active" ? "emerald" : "neutral"} size="sm">
                      {s.status}
                    </GlassBadge>
                  </div>
                </div>

                {/* Financial Status Box */}
                <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-black/40 border border-white/[0.04]">
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">
                      Monthly Salary
                    </span>
                    <div className="text-sm font-bold font-mono text-[var(--text-primary)]">
                      {formatINR(s.monthlySalary)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-tertiary)] block">
                      Advance / Loan (पेशगी)
                    </span>
                    <div className={`text-sm font-bold font-mono ${s.advanceBalance > 0 ? "text-[var(--accent-coral)]" : "text-[var(--text-secondary)]"}`}>
                      {formatINR(s.advanceBalance)}
                    </div>
                  </div>
                  <div className="col-span-2 pt-2 mt-1 border-t border-white/[0.05] flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-tertiary)]">
                      {currentIstMonth} Due ({curPeriod?.status || "OPEN"}):
                    </span>
                    <span className="font-mono font-semibold text-[#DFC488]">
                      {formatINR(monthRemaining)} {monthPaid > 0 ? `(Paid ${formatINR(monthPaid)})` : ""}
                    </span>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <GlassButton
                    variant="gold-outline"
                    size="sm"
                    className="text-[11px] py-1 font-medium"
                    onClick={() => {
                      setSelectedStaff(s);
                      setAdvCategory("ADVANCE");
                      setAdvAmount("");
                      setAdvDate(istToday);
                      setAdvNotes("Cash counter advance");
                      setActionError(null);
                      setIsAdvanceModalOpen(true);
                    }}
                    title="Issue advance, loan or shop kharcha"
                  >
                    + Cash / Advance
                  </GlassButton>
                  <GlassButton
                    variant="secondary"
                    size="sm"
                    className="text-[11px] py-1 font-medium"
                    onClick={() => {
                      setSelectedStaff(s);
                      const period = getPeriodForStaff(s.id, salaryMonth);
                      const rem = period ? period.remainingPayable : s.monthlySalary;
                      const sugDed = Math.min(s.advanceBalance, rem);
                      setSalaryAction("PART_SALARY");
                      setSalPaymentDate(istToday);
                      setDeductAdvance(String(sugDed));
                      setSalPaidAmount(String(Math.max(0, rem - sugDed)));
                      setSalNotes("");
                      setActionError(null);
                      setIsSalaryModalOpen(true);
                    }}
                    title="Pay part salary, settle month, incentive or deduction"
                  >
                    Payroll / Settle
                  </GlassButton>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* View: Payments History */}
      {activeTab === "payments" && (
        <GlassPanel className="p-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-1.5 p-3 border-b border-white/[0.06] bg-white/[0.01]">
            {[
              { id: "ALL", label: "All Entries" },
              { id: "ADVANCES", label: "Advances, Loans & Kharcha" },
              { id: "SALARY", label: "Part & Final Salary" },
              { id: "ADJUSTMENTS", label: "Incentives, Deductions & Reversals" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCategoryFilter(f.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] transition-colors ${
                  categoryFilter === f.id
                    ? "bg-[#C5A059]/20 text-[#DFC488] font-semibold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-[var(--text-secondary)] uppercase tracking-wider text-[11px] bg-white/[0.01]">
                  <th className="py-3 px-4 font-semibold">Date & Voucher</th>
                  <th className="py-3 px-4 font-semibold">Employee</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  <th className="py-3 px-4 font-semibold text-right">Amount</th>
                  <th className="py-3 px-4 font-semibold text-center">Mode</th>
                  <th className="py-3 px-4 font-semibold">Remarks</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-[var(--text-tertiary)]">
                      No payroll records recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map((r) => {
                    const cat = r.transactionCategory || (r.type === "advance" ? "ADVANCE" : "SALARY_SETTLEMENT");
                    const meta = CATEGORY_LABELS[cat] || { label: cat, badge: "neutral" as const };
                    const isReversal = cat === "REVERSAL" || Boolean(r.reversedPaymentId);
                    const isAlreadyReversed = reversedIds.has(r.id);

                    return (
                      <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-4 font-mono">
                          <div>{new Date(r.paymentDate || r.date).toLocaleDateString("en-IN")}</div>
                          <div className="text-[10px] text-[var(--text-tertiary)]">
                            {r.voucherNumber || r.id.slice(0, 12)}
                            {r.monthYear ? ` · ${r.monthYear}` : ""}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-semibold text-[var(--text-primary)]">
                          {r.staffName}
                        </td>
                        <td className="py-3 px-4">
                          <GlassBadge variant={meta.badge} size="sm">
                            {meta.label}
                          </GlassBadge>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-sm text-[var(--text-primary)]">
                          <div>{formatINR(r.amount)}</div>
                          {(r.advanceDeducted || 0) > 0 && (
                            <div className="text-[10px] font-normal text-[var(--accent-coral)]">
                              Adv Ded: {formatINR(r.advanceDeducted || 0)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2 py-0.5 rounded bg-white/[0.04] text-[var(--text-secondary)]">
                            {r.paymentMethod}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[11px] text-[var(--text-tertiary)] max-w-xs truncate">
                          {r.notes || "—"}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {onReversePayment && !isReversal && !isAlreadyReversed ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReverseTarget(r);
                                setReverseReason("Wrong entry correction");
                                setActionError(null);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--accent-coral)]/10 text-[var(--accent-coral)] hover:bg-[var(--accent-coral)]/20 text-[11px]"
                            >
                              <RotateCcw size={11} /> Reverse
                            </button>
                          ) : (
                            <span className="text-[10px] text-[var(--text-tertiary)]">
                              {isAlreadyReversed ? "Reversed" : isReversal ? "Reversal" : "Locked"}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="block md:hidden divide-y divide-white/[0.05]">
            {filteredPayments.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-tertiary)]">
                No payroll records recorded yet.
              </div>
            ) : (
              filteredPayments.map((r) => {
                const cat = r.transactionCategory || (r.type === "advance" ? "ADVANCE" : "SALARY_SETTLEMENT");
                const meta = CATEGORY_LABELS[cat] || { label: cat, badge: "neutral" as const };
                const isReversal = cat === "REVERSAL" || Boolean(r.reversedPaymentId);
                const isAlreadyReversed = reversedIds.has(r.id);

                return (
                  <div key={r.id} className="p-4 space-y-2 hover:bg-white/[0.01]">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-xs text-[var(--text-primary)]">
                          {r.staffName}
                        </div>
                        <div className="text-[10px] text-[var(--text-tertiary)] font-mono">
                          {new Date(r.paymentDate || r.date).toLocaleDateString("en-IN")} · {r.voucherNumber || r.id.slice(0, 10)}
                        </div>
                      </div>
                      <GlassBadge variant={meta.badge} size="sm">
                        {meta.label}
                      </GlassBadge>
                    </div>

                    <div className="flex items-center justify-between p-2.5 rounded-lg bg-black/30 border border-white/[0.04]">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {r.paymentMethod}{r.monthYear ? ` · ${r.monthYear}` : ""}
                      </span>
                      <span className="text-sm font-bold font-mono text-[#DFC488]">
                        {formatINR(r.amount)}
                      </span>
                    </div>

                    {r.notes && (
                      <div className="text-[10px] text-[var(--text-tertiary)] italic">
                        Note: {r.notes}
                      </div>
                    )}

                    {onReversePayment && !isReversal && !isAlreadyReversed && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setReverseTarget(r);
                            setReverseReason("Wrong entry correction");
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-coral)]/10 text-[var(--accent-coral)] text-[11px]"
                        >
                          <RotateCcw size={11} /> Reverse Entry
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </GlassPanel>
      )}

      {/* Modal 1: Add New Staff */}
      {isAddModalOpen && (
        <GlassDialog
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          title="Add Showroom Employee (नया कर्मचारी खाता)"
          description="Register counter salesman, vault custodian, or accounts associate."
          maxWidth="md"
        >
          <form onSubmit={handleAddSubmit} className="space-y-4 text-xs">
            <GlassInput
              label="Staff Full Name *"
              placeholder="e.g. Ramesh Soni"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Contact Phone *"
                placeholder="+91 94140 12345"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
              <GlassSelect
                label="Showroom Role *"
                value={role}
                onChange={(val) => setRole(val as any)}
                options={ROLE_OPTIONS}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Monthly Salary (₹) *"
                type="number"
                prefixSymbol="₹"
                value={salary}
                onChange={(e) => setSalary(e.target.value)}
                required
              />
              <GlassInput
                label="Aadhaar / ID Card"
                placeholder="XXXX-XXXX-1234"
                value={aadhaar}
                onChange={(e) => setAadhaar(e.target.value)}
              />
            </div>
            <GlassInput
              label="Internal Notes"
              placeholder="Emergency contact, guarantor in bazaar..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsAddModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit">
                Save Employee
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 2: Issue Advance / Loan / Kharcha */}
      {isAdvanceModalOpen && selectedStaff && (
        <GlassDialog
          isOpen={isAdvanceModalOpen}
          onClose={() => setIsAdvanceModalOpen(false)}
          title={`Cash / Advance / Kharcha for ${selectedStaff.name}`}
          description="Record dated advance, staff loan (tracked against salary) or daily shop kharcha."
          maxWidth="sm"
        >
          <form onSubmit={handleAdvanceSubmit} className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06] flex justify-between items-center">
              <span className="text-[var(--text-secondary)]">Current Advance Balance:</span>
              <span className="font-mono font-bold text-[var(--accent-coral)]">
                {formatINR(selectedStaff.advanceBalance)}
              </span>
            </div>

            <GlassSelect
              label="Transaction Category *"
              value={advCategory}
              onChange={(val) => {
                const next = val as "ADVANCE" | "LOAN" | "KHARCHA";
                setAdvCategory(next);
                if (next === "KHARCHA" && advNotes === "Cash counter advance") {
                  setAdvNotes("Daily staff kharcha / tea");
                }
              }}
              options={[
                { value: "ADVANCE", label: "Salary Advance / पेशगी (Recoverable)" },
                { value: "LOAN", label: "Staff Loan / ऋण (Recoverable)" },
                { value: "KHARCHA", label: "Daily Kharcha / खर्च (Shop Expense 4010)" },
              ]}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Amount (₹) *"
                type="number"
                prefixSymbol="₹"
                placeholder="2000"
                value={advAmount}
                onChange={(e) => setAdvAmount(e.target.value)}
                required
              />
              <GlassInput
                label="Transaction Date *"
                type="date"
                value={advDate}
                onChange={(e) => setAdvDate(e.target.value)}
                required
              />
            </div>

            <GlassSelect
              label="Disbursement Mode"
              value={advMethod}
              onChange={(val) => setAdvMethod(val as any)}
              options={[
                { value: "Cash", label: "Cash (तिजोरी से रोकड़)", dotColor: "#1B7F46" },
                { value: "UPI", label: "UPI / PhonePe / GPay", dotColor: "#4F8FF7" },
                { value: "Bank Transfer", label: "Bank Transfer", dotColor: "#9B6CF6" },
              ]}
            />

            <GlassInput
              label="Reason / Notes"
              placeholder="e.g. Took ₹2000 on 5th..."
              value={advNotes}
              onChange={(e) => setAdvNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsAdvanceModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Saving..." : "Record Entry"}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 3: Payroll / Part Salary / Settlement / Incentive / Deduction */}
      {isSalaryModalOpen && selectedStaff && (
        <GlassDialog
          isOpen={isSalaryModalOpen}
          onClose={() => setIsSalaryModalOpen(false)}
          title={`Payroll Ledger: ${selectedStaff.name}`}
          description="Accrual-tracked part salary, final settlement, incentives or deductions."
          maxWidth="md"
        >
          <form onSubmit={handleSalarySubmit} className="space-y-4 text-xs">
            <GlassSelect
              label="Payroll Operation *"
              value={salaryAction}
              onChange={(val) => {
                const next = val as typeof salaryAction;
                setSalaryAction(next);
                if (next === "SALARY_SETTLEMENT" || next === "RESIGNATION_SETTLEMENT") {
                  const rem = selectedPeriod ? selectedPeriod.remainingPayable : selectedStaff.monthlySalary;
                  const ded = Math.min(selectedStaff.advanceBalance, rem);
                  setDeductAdvance(String(ded));
                  setSalPaidAmount(String(Math.max(0, rem - ded)));
                } else if (next === "INCENTIVE" || next === "DEDUCTION") {
                  setDeductAdvance("0");
                  setSalPaidAmount("");
                }
              }}
              options={[
                { value: "PART_SALARY", label: "Part Salary Payment (आंशिक वेतन)" },
                { value: "SALARY_SETTLEMENT", label: "Final Monthly Settlement (वेतन समाप्ति)" },
                { value: "INCENTIVE", label: "Add Incentive / Bonus (प्रोत्साहन)" },
                { value: "DEDUCTION", label: "Record Absence / Fine Deduction (कटौती)" },
                { value: "RESIGNATION_SETTLEMENT", label: "Resignation Final Settlement" },
              ]}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Payroll Month (YYYY-MM) *"
                type="month"
                value={salaryMonth}
                onChange={(e) => {
                  const m = e.target.value;
                  setSalaryMonth(m);
                  const p = getPeriodForStaff(selectedStaff.id, m);
                  const rem = p ? p.remainingPayable : selectedStaff.monthlySalary;
                  const ded = Math.min(selectedStaff.advanceBalance, rem);
                  setDeductAdvance(String(ded));
                  if (salaryAction !== "INCENTIVE" && salaryAction !== "DEDUCTION") {
                    setSalPaidAmount(String(Math.max(0, rem - ded)));
                  }
                }}
                required
              />
              <GlassInput
                label="Payment / Entry Date *"
                type="date"
                value={salPaymentDate}
                onChange={(e) => setSalPaymentDate(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-white/[0.06]">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Earned Salary ({salaryMonth}):</span>
                <span className="font-mono font-bold text-[var(--text-primary)]">
                  {formatINR(selectedPeriod?.grossEarnedSalary ?? selectedStaff.monthlySalary)}
                </span>
              </div>
              {selectedPeriod && (
                <>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-tertiary)]">Incentives / Deductions:</span>
                    <span className="font-mono">
                      +{formatINR(selectedPeriod.incentivesTotal)} / -{formatINR(selectedPeriod.deductionsTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-tertiary)]">Already Paid / Adv Recovered:</span>
                    <span className="font-mono">
                      {formatINR(selectedPeriod.paidCashOrBankTotal)} / {formatINR(selectedPeriod.advanceRecoveredTotal)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Remaining Payable in {salaryMonth}:</span>
                <span className="font-mono font-bold text-[#DFC488]">
                  {formatINR(activeBaseRemaining)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Outstanding Advance / Loan Balance:</span>
                <span className="font-mono font-bold text-[var(--accent-coral)]">
                  {formatINR(selectedStaff.advanceBalance)}
                </span>
              </div>
            </div>

            {salaryAction !== "INCENTIVE" && salaryAction !== "DEDUCTION" && (
              <GlassInput
                label="Advance to Recover (₹)"
                type="number"
                prefixSymbol="₹"
                value={deductAdvance}
                onChange={(e) => setDeductAdvance(e.target.value)}
              />
            )}

            <GlassInput
              label={
                salaryAction === "INCENTIVE"
                  ? "Incentive Amount (₹) *"
                  : salaryAction === "DEDUCTION"
                  ? "Deduction Amount (₹) *"
                  : "Cash / Bank Net Paid Now (₹) *"
              }
              type="number"
              prefixSymbol="₹"
              placeholder="10000"
              value={salPaidAmount}
              onChange={(e) => setSalPaidAmount(e.target.value)}
              required
            />

            {salaryAction !== "INCENTIVE" && salaryAction !== "DEDUCTION" && (
              <GlassSelect
                label="Payout Mode"
                value={salMethod}
                onChange={(val) => setSalMethod(val as any)}
                options={[
                  { value: "Bank Transfer", label: "Bank Transfer (NEFT/IMPS)", dotColor: "#9B6CF6" },
                  { value: "UPI", label: "UPI / GPay", dotColor: "#4F8FF7" },
                  { value: "Cash", label: "Cash (तिजोरी से रोकड़)", dotColor: "#1B7F46" },
                ]}
              />
            )}

            <GlassInput
              label="Notes / Remarks"
              placeholder="e.g. Part salary on 18th Dec..."
              value={salNotes}
              onChange={(e) => setSalNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsSalaryModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Posting..." : "Confirm & Post Journal"}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 4: Edit Staff Profile / Salary / Status */}
      {isEditModalOpen && selectedStaff && (
        <GlassDialog
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          title={`Edit Employee: ${selectedStaff.name}`}
          description="Update contact details, role, monthly salary revision or status."
          maxWidth="md"
        >
          <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
            <GlassInput
              label="Full Name *"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Phone *"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                required
              />
              <GlassSelect
                label="Role *"
                value={editRole}
                onChange={(val) => setEditRole(val as StaffRole)}
                options={ROLE_OPTIONS}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GlassInput
                label="Revised Monthly Salary (₹) *"
                type="number"
                prefixSymbol="₹"
                value={editSalary}
                onChange={(e) => setEditSalary(e.target.value)}
                required
              />
              <GlassSelect
                label="Employment Status *"
                value={editStatus}
                onChange={(val) => setEditStatus(val as StaffMember["status"])}
                options={[
                  { value: "active", label: "Active" },
                  { value: "on_leave", label: "On Leave" },
                  { value: "resigned", label: "Resigned" },
                ]}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setIsEditModalOpen(false)}>
                Cancel
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Updating..." : "Save Changes"}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}

      {/* Modal 5: Immutable Reversal Confirmation */}
      {reverseTarget && (
        <GlassDialog
          isOpen={Boolean(reverseTarget)}
          onClose={() => setReverseTarget(null)}
          title="Reverse Staff Ledger Entry"
          description="Creates an immutable offsetting REVERSAL voucher and restores staff & period balances."
          maxWidth="sm"
        >
          <form onSubmit={handleReverseSubmit} className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06] space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">{reverseTarget.staffName}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Voucher: {reverseTarget.voucherNumber || reverseTarget.id} · {formatINR(reverseTarget.amount)}
              </div>
            </div>
            <GlassInput
              label="Reversal Reason *"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2 pt-2">
              <GlassButton variant="ghost" type="button" onClick={() => setReverseTarget(null)}>
                Keep Entry
              </GlassButton>
              <GlassButton variant="primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Reversing..." : "Post Reversal Voucher"}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      )}
    </div>
  );
};
