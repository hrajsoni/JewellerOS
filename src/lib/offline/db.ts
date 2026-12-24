import Dexie, { type EntityTable, type DexieOptions } from 'dexie';

// In Node.js / testing environments where IndexedDB is not natively defined,
// safely load fake-indexeddb polyfill so Dexie operations work reliably.
if (typeof window === 'undefined' && typeof (globalThis as any).indexedDB === 'undefined') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('fake-indexeddb/auto');
  } catch {
    // fallback or ignore if already loaded or not available
  }
}

export type OfflineRecordStatus =
  | 'PENDING_SYNC'
  | 'SYNCED'
  | 'FAILED'
  | 'CONFLICT'
  | 'AUTH_EXPIRED';

export type OutboxMutationStatus =
  | 'QUEUED'
  | 'SYNCING'
  | 'SYNCED'
  | 'FAILED'
  | 'CONFLICT'
  | 'AUTH_EXPIRED';

export interface LocalOfflineInvoice {
  id: string; // Local client UUID
  idempotencyKey?: string;
  provisionalNumber: string; // e.g. PROV-BR1-0001
  businessId: string;
  branchId?: string | null;
  userId?: string | null;
  invoiceType?: string;
  customerName: string;
  customerPhone: string;
  customerCity?: string;
  customerState?: string;
  customerGstin?: string | null;
  subtotal: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount?: string;
  grandTotal: string;
  bookingOrderId?: string | null;
  bookingAdvanceApplied?: string;
  oldGoldExchangeJson?: string;
  rateSnapshotJson?: string;
  schemaVersion?: string;
  itemsJson: string; // Serialized line items
  paymentsJson: string; // Serialized payment tenders
  status: OfflineRecordStatus;
  officialInvoiceNumber?: string;
  lastError?: string;
  createdAt: number;
  syncedAt?: number;
}

export interface LocalSyncOutboxItem {
  id: string; // UUID
  idempotencyKey: string;
  requestHash?: string;
  businessId: string;
  branchId?: string | null;
  userId?: string | null;
  deviceId: string;
  mutationType: 'CREATE_INVOICE' | 'UPDATE_STOCK' | 'RECORD_PAYMENT';
  payloadJson: string;
  attempts: number;
  status: OutboxMutationStatus;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

export interface LocalCachedStockItem {
  id: string;
  businessId: string;
  barcode: string;
  sku: string;
  title: string;
  metal: string;
  purityKey: string;
  grossWeight: string;
  netWeight: string;
  fineGoldEq: string;
  makingValue: string;
  status: string;
  trayLocation?: string | null;
  cachedAt: number;
}

// Dexie database definition for offline resilience
export class JewelleryOfflineDatabase extends Dexie {
  invoices!: EntityTable<LocalOfflineInvoice, 'id'>;
  outbox!: EntityTable<LocalSyncOutboxItem, 'id'>;
  cachedStock!: EntityTable<LocalCachedStockItem, 'id'>;

  constructor(name = 'JewelBillOfflineDb', options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      invoices: 'id, provisionalNumber, businessId, status, createdAt',
      outbox: 'id, idempotencyKey, businessId, status, createdAt',
      cachedStock: 'id, barcode, businessId, status, cachedAt',
    });
    this.version(2).stores({
      invoices: 'id, idempotencyKey, provisionalNumber, businessId, [businessId+status], status, createdAt',
      outbox: 'id, idempotencyKey, businessId, [businessId+status], status, createdAt',
      cachedStock: 'id, barcode, businessId, status, cachedAt',
    });
  }
}

// Singleton database instance
export const offlineDb = new JewelleryOfflineDatabase();
