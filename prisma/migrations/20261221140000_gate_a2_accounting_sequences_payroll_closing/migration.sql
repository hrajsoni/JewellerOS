-- DropForeignKey
ALTER TABLE "karigar_transactions" DROP CONSTRAINT "karigar_transactions_karigarId_fkey";

-- DropForeignKey
ALTER TABLE "staff_payments" DROP CONSTRAINT "staff_payments_staffId_fkey";

-- DropIndex
DROP INDEX "daily_cash_closings_businessId_date_key";

-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" VARCHAR(100),
ADD COLUMN     "voucherNumber" VARCHAR(50);

-- AlterTable
ALTER TABLE "supplier_payments" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" VARCHAR(100),
ADD COLUMN     "voucherNumber" VARCHAR(50);

-- AlterTable
ALTER TABLE "karigar_transactions" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" VARCHAR(100),
ADD COLUMN     "paymentMode" VARCHAR(30),
ADD COLUMN     "voucherNumber" VARCHAR(50);

-- AlterTable
ALTER TABLE "girvi_loans" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" VARCHAR(100),
ADD COLUMN     "voucherNumber" VARCHAR(50);

-- AlterTable
ALTER TABLE "repair_jobs" ADD COLUMN     "finalCost" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "staff_members" ADD COLUMN     "branchId" TEXT;

-- AlterTable
ALTER TABLE "staff_payments" ADD COLUMN     "advanceDeducted" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" VARCHAR(100),
ADD COLUMN     "paymentDate" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "reversedPaymentId" TEXT,
ADD COLUMN     "salaryPeriodId" TEXT,
ADD COLUMN     "transactionCategory" VARCHAR(30) NOT NULL DEFAULT 'ADVANCE',
ADD COLUMN     "voucherNumber" VARCHAR(50);

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" VARCHAR(100),
ADD COLUMN     "reversedEntryId" TEXT,
ADD COLUMN     "reversesEntryId" TEXT,
ADD COLUMN     "status" VARCHAR(20) NOT NULL DEFAULT 'POSTED';

-- AlterTable
ALTER TABLE "shop_expenses" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" VARCHAR(100);

-- AlterTable
ALTER TABLE "daily_cash_closings" ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "branchId" TEXT,
ADD COLUMN     "branchScopeKey" VARCHAR(60) NOT NULL DEFAULT 'HEAD_OFFICE',
ADD COLUMN     "closingSequence" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "effectiveEndAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "effectiveStartAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "isLocked" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "reversedAt" TIMESTAMPTZ,
ADD COLUMN     "reversedById" TEXT,
ADD COLUMN     "reversesClosingId" TEXT,
ADD COLUMN     "shiftLabel" VARCHAR(30) NOT NULL DEFAULT 'FULL_DAY',
ADD COLUMN     "varianceReason" TEXT,
ALTER COLUMN "status" SET DEFAULT 'LOCKED';

-- CreateTable
CREATE TABLE "girvi_payments" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "girviLoanId" TEXT NOT NULL,
    "action" VARCHAR(20) NOT NULL DEFAULT 'repay',
    "principalPaid" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "interestPaid" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paymentMode" VARCHAR(30) NOT NULL DEFAULT 'Cash',
    "voucherNumber" VARCHAR(50),
    "idempotencyKey" VARCHAR(100),
    "paidAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdById" TEXT,

    CONSTRAINT "girvi_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_payments" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "entityType" VARCHAR(20) NOT NULL,
    "repairJobId" TEXT,
    "bookingOrderId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "paymentMode" VARCHAR(30) NOT NULL DEFAULT 'Cash',
    "paymentType" VARCHAR(30) NOT NULL DEFAULT 'ADVANCE',
    "voucherNumber" VARCHAR(50),
    "idempotencyKey" VARCHAR(100),
    "paidAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdById" TEXT,

    CONSTRAINT "service_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_salary_periods" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "monthYear" VARCHAR(20) NOT NULL,
    "grossEarnedSalary" DECIMAL(12,2) NOT NULL,
    "incentivesTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "deductionsTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "expenseJournalEntryId" TEXT,
    "paidCashOrBankTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "advanceRecoveredTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "idempotencyKey" VARCHAR(100),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "staff_salary_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_sequences" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "sequenceKey" VARCHAR(40) NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "business_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "girvi_payments_girviLoanId_paidAt_idx" ON "girvi_payments"("girviLoanId", "paidAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "girvi_payments_businessId_idempotencyKey_key" ON "girvi_payments"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "service_payments_businessId_paidAt_idx" ON "service_payments"("businessId", "paidAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "service_payments_businessId_idempotencyKey_key" ON "service_payments"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "staff_salary_periods_businessId_staffId_monthYear_key" ON "staff_salary_periods"("businessId", "staffId", "monthYear");

-- CreateIndex
CREATE UNIQUE INDEX "staff_salary_periods_businessId_idempotencyKey_key" ON "staff_salary_periods"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "business_sequences_businessId_sequenceKey_key" ON "business_sequences"("businessId", "sequenceKey");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_invoices_businessId_idempotencyKey_key" ON "purchase_invoices"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_businessId_idempotencyKey_key" ON "supplier_payments"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "karigar_transactions_karigarId_idempotencyKey_key" ON "karigar_transactions"("karigarId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "girvi_loans_businessId_idempotencyKey_key" ON "girvi_loans"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "staff_payments_staffId_date_idx" ON "staff_payments"("staffId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "staff_payments_businessId_idempotencyKey_key" ON "staff_payments"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reversedEntryId_key" ON "journal_entries"("reversedEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reversesEntryId_key" ON "journal_entries"("reversesEntryId");

-- CreateIndex
CREATE INDEX "journal_entries_businessId_date_idx" ON "journal_entries"("businessId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_businessId_voucherNumber_key" ON "journal_entries"("businessId", "voucherNumber");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_businessId_idempotencyKey_key" ON "journal_entries"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "shop_expenses_businessId_idempotencyKey_key" ON "shop_expenses"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "daily_cash_closings_businessId_branchScopeKey_date_idx" ON "daily_cash_closings"("businessId", "branchScopeKey", "date");

-- CreateIndex
CREATE UNIQUE INDEX "daily_cash_closings_businessId_branchScopeKey_closingSequen_key" ON "daily_cash_closings"("businessId", "branchScopeKey", "closingSequence");

-- AddForeignKey
ALTER TABLE "karigar_transactions" ADD CONSTRAINT "karigar_transactions_karigarId_fkey" FOREIGN KEY ("karigarId") REFERENCES "karigars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "girvi_payments" ADD CONSTRAINT "girvi_payments_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "girvi_payments" ADD CONSTRAINT "girvi_payments_girviLoanId_fkey" FOREIGN KEY ("girviLoanId") REFERENCES "girvi_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_payments" ADD CONSTRAINT "service_payments_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_payments" ADD CONSTRAINT "service_payments_repairJobId_fkey" FOREIGN KEY ("repairJobId") REFERENCES "repair_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_payments" ADD CONSTRAINT "service_payments_bookingOrderId_fkey" FOREIGN KEY ("bookingOrderId") REFERENCES "custom_booking_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_salary_periods" ADD CONSTRAINT "staff_salary_periods_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_salary_periods" ADD CONSTRAINT "staff_salary_periods_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_payments" ADD CONSTRAINT "staff_payments_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_payments" ADD CONSTRAINT "staff_payments_salaryPeriodId_fkey" FOREIGN KEY ("salaryPeriodId") REFERENCES "staff_salary_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_sequences" ADD CONSTRAINT "business_sequences_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce active LOCKED shift uniqueness even when branchId IS NULL via non-null branchScopeKey
CREATE UNIQUE INDEX IF NOT EXISTS "daily_cash_closings_active_shift_uidx" ON "daily_cash_closings" ("businessId", "branchScopeKey", "date", "shiftLabel") WHERE status = 'LOCKED';
