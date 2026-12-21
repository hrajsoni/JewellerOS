export type StaffRole =
  | "Counter Salesman"
  | "Senior Sales Executive"
  | "Safe & Vault Custodian"
  | "Billing Accountant"
  | "Store Manager"
  | "Karigar Supervisor";

export type StaffTransactionCategory =
  | "ADVANCE"
  | "LOAN"
  | "KHARCHA"
  | "PART_SALARY"
  | "SALARY_SETTLEMENT"
  | "INCENTIVE"
  | "DEDUCTION"
  | "RESIGNATION_SETTLEMENT"
  | "REVERSAL";

export interface StaffMember {
  id: string;
  branchId?: string | null;
  name: string;
  phone: string;
  role: StaffRole;
  monthlySalary: number;
  advanceBalance: number; // ₹ cash advance currently owed
  joiningDate: string;
  aadhaar?: string;
  status: "active" | "on_leave" | "resigned";
  notes?: string;
}

export interface StaffSalaryPeriodRecord {
  id: string;
  staffId: string;
  monthYear: string; // Canonical YYYY-MM
  grossEarnedSalary: number;
  incentivesTotal: number;
  deductionsTotal: number;
  paidCashOrBankTotal: number;
  advanceRecoveredTotal: number;
  remainingPayable: number;
  status: "OPEN" | "PARTIAL" | "SETTLED";
}

export interface StaffPaymentRecord {
  id: string;
  staffId: string;
  staffName: string;
  date: string;
  paymentDate?: string;
  type: "advance" | "salary_payout" | "incentive";
  transactionCategory?: StaffTransactionCategory;
  amount: number;
  advanceDeducted?: number;
  monthYear?: string;
  paymentMethod: "Cash" | "UPI" | "Bank Transfer";
  voucherNumber?: string;
  reversedPaymentId?: string | null;
  salaryPeriodId?: string | null;
  notes?: string;
}

export interface AddStaffInput {
  name: string;
  phone: string;
  role: StaffRole;
  monthlySalary: number;
  branchId?: string | null;
  aadhaar?: string;
  notes?: string;
}

export interface IssueAdvanceInput {
  staffId: string;
  amount: number;
  transactionCategory?: "ADVANCE" | "LOAN" | "KHARCHA";
  paymentMethod: "Cash" | "UPI" | "Bank Transfer";
  paymentDate?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface PaySalaryInput {
  staffId: string;
  salaryMonth: string;
  baseSalary: number;
  deductAdvance: number;
  netPaid: number;
  amount?: number;
  grossSalaryOverride?: number;
  transactionCategory?: "PART_SALARY" | "SALARY_SETTLEMENT" | "INCENTIVE" | "DEDUCTION" | "RESIGNATION_SETTLEMENT";
  paymentMethod: "Cash" | "UPI" | "Bank Transfer";
  paymentDate?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface UpdateStaffInput {
  staffId: string;
  name?: string;
  phone?: string;
  role?: StaffRole;
  monthlySalary?: number;
  status?: "active" | "on_leave" | "resigned";
  branchId?: string | null;
}

export interface ReverseStaffPaymentInput {
  paymentId: string;
  reason?: string;
  idempotencyKey?: string;
}
