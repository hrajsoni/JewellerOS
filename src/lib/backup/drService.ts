import crypto from "node:crypto";
import Decimal from "decimal.js";

export interface TenantBackupPackage {
  manifest: {
    schemaVersion: "2.0";
    businessId: string;
    exportedAt: string;
    sha256: string;
    recordCounts: Record<string, number>;
  };
  data: {
    business: any;
    branches: any[];
    customers: any[];
    stockItems: any[];
    invoices: any[];
    suppliers: any[];
    purchases: any[];
    karigars: any[];
    girviLoans: any[];
    repairs: any[];
    bookings: any[];
    accounts: any[];
    journals: any[];
    metalCustodyMovements: any[];
    approvalPolicies: any[];
  };
}

export async function exportTenantBackupPackageInTx(
  tx: any,
  businessId: string
): Promise<TenantBackupPackage> {
  const [
    business,
    branches,
    customers,
    stockItems,
    invoices,
    suppliers,
    purchases,
    karigars,
    girviLoans,
    repairs,
    bookings,
    accounts,
    journals,
    metalCustodyMovements,
    approvalPolicies,
  ] = await Promise.all([
    tx.business?.findFirst?.({ where: { id: businessId } }) ?? null,
    tx.branch?.findMany?.({ where: { businessId } }) ?? [],
    tx.customer?.findMany?.({ where: { businessId } }) ?? [],
    tx.stockItem?.findMany?.({ where: { businessId } }) ?? [],
    tx.invoice?.findMany?.({
      where: { businessId },
      include: { items: true, payments: true },
    }) ?? [],
    tx.supplier?.findMany?.({ where: { businessId } }) ?? [],
    tx.purchaseInvoice?.findMany?.({
      where: { businessId },
      include: { items: true },
    }) ?? [],
    tx.karigar?.findMany?.({ where: { businessId } }) ?? [],
    tx.girviLoan?.findMany?.({
      where: { businessId },
      include: { pledgedOrnaments: true, payments: true },
    }) ?? [],
    tx.repairJob?.findMany?.({ where: { businessId } }) ?? [],
    tx.customBookingOrder?.findMany?.({ where: { businessId } }) ?? [],
    tx.account?.findMany?.({ where: { businessId } }) ?? [],
    tx.journalEntry?.findMany?.({
      where: { businessId },
      include: { lines: true },
    }) ?? [],
    tx.metalCustodyMovement?.findMany?.({ where: { businessId } }) ?? [],
    tx.approvalPolicy?.findMany?.({ where: { businessId } }) ?? [],
  ]);

  const data = {
    business,
    branches,
    customers,
    stockItems,
    invoices,
    suppliers,
    purchases,
    karigars,
    girviLoans,
    repairs,
    bookings,
    accounts,
    journals,
    metalCustodyMovements,
    approvalPolicies,
  };

  const recordCounts = {
    branches: branches.length,
    customers: customers.length,
    stockItems: stockItems.length,
    invoices: invoices.length,
    suppliers: suppliers.length,
    purchases: purchases.length,
    karigars: karigars.length,
    girviLoans: girviLoans.length,
    repairs: repairs.length,
    bookings: bookings.length,
    accounts: accounts.length,
    journals: journals.length,
    metalCustodyMovements: metalCustodyMovements.length,
    approvalPolicies: approvalPolicies.length,
  };

  const canonical = JSON.stringify(data);
  const sha256 = crypto.createHash("sha256").update(canonical).digest("hex");

  return {
    manifest: {
      schemaVersion: "2.0",
      businessId,
      exportedAt: new Date().toISOString(),
      sha256,
      recordCounts,
    },
    data,
  };
}

export function verifyBackupDryRun(pkg: TenantBackupPackage): {
  valid: boolean;
  checksumVerified: boolean;
  tenantIsolationVerified: boolean;
  journalBalanceVerified: boolean;
  errors: string[];
  recordCounts: Record<string, number>;
} {
  const errors: string[] = [];
  if (!pkg?.manifest || !pkg?.data) {
    return {
      valid: false,
      checksumVerified: false,
      tenantIsolationVerified: false,
      journalBalanceVerified: false,
      errors: ["Backup package missing manifest or data block."],
      recordCounts: {},
    };
  }

  const canonical = JSON.stringify(pkg.data);
  const computedSha = crypto.createHash("sha256").update(canonical).digest("hex");
  const checksumVerified = computedSha === pkg.manifest.sha256;
  if (!checksumVerified) {
    errors.push(
      `Checksum mismatch: expected ${pkg.manifest.sha256}, computed ${computedSha}. Backup may be tampered or corrupted.`
    );
  }

  const expectedBiz = pkg.manifest.businessId;
  let tenantIsolationVerified = true;
  const collectionsToCheck = [
    pkg.data.branches,
    pkg.data.customers,
    pkg.data.stockItems,
    pkg.data.invoices,
    pkg.data.suppliers,
    pkg.data.purchases,
    pkg.data.karigars,
    pkg.data.girviLoans,
    pkg.data.repairs,
    pkg.data.bookings,
    pkg.data.accounts,
    pkg.data.journals,
    pkg.data.metalCustodyMovements,
  ];
  for (const list of collectionsToCheck) {
    for (const row of list || []) {
      if (row?.businessId && row.businessId !== expectedBiz) {
        tenantIsolationVerified = false;
        errors.push(`Foreign tenant record '${row.businessId}' detected inside backup for '${expectedBiz}'.`);
        break;
      }
    }
  }

  let journalBalanceVerified = true;
  for (const jv of pkg.data.journals || []) {
    const lines = jv?.lines || [];
    if (lines.length === 0) continue;
    const dr = lines.reduce((s: Decimal, l: any) => s.plus(String(l.debit ?? 0)), new Decimal(0));
    const cr = lines.reduce((s: Decimal, l: any) => s.plus(String(l.credit ?? 0)), new Decimal(0));
    if (dr.minus(cr).abs().gt("0.01")) {
      journalBalanceVerified = false;
      errors.push(`Unbalanced journal entry ${jv.voucherNumber || jv.id}: Dr ${dr.toFixed(2)} vs Cr ${cr.toFixed(2)}.`);
    }
  }

  return {
    valid: errors.length === 0,
    checksumVerified,
    tenantIsolationVerified,
    journalBalanceVerified,
    errors,
    recordCounts: pkg.manifest.recordCounts,
  };
}
