import {
  offlineDb,
  JewelleryOfflineDatabase,
  LocalOfflineInvoice,
  LocalSyncOutboxItem,
  OfflineRecordStatus,
  OutboxMutationStatus,
} from './db';

export const MAX_OUTBOX_ATTEMPTS = 8;

export interface QueueInvoiceData {
  id?: string;
  provisionalNumber?: string;
  businessId?: string;
  branchId?: string | null;
  userId?: string | null;
  type?: string;
  invoiceType?: string;
  schemaVersion?: string;
  customerName?: string;
  customerPhone?: string;
  customerGstin?: string | null;
  customerCity?: string;
  customerState?: string;
  customerPan?: string | null;
  subtotal?: string | number;
  makingTotal?: string | number;
  discountTotal?: string | number;
  taxableAmount?: string | number;
  cgstAmount?: string | number;
  sgstAmount?: string | number;
  igstAmount?: string | number;
  roundOff?: string | number;
  grandTotal?: string | number;
  oldGoldDeduction?: string | number;
  oldGoldExchange?: any[];
  bookingOrderId?: string | null;
  bookingAdvanceApplied?: string | number;
  rateSnapshot?: Record<string, any>;
  manualRateOverride?: boolean;
  manualOverrideReason?: string;
  allowAdvanceCredit?: boolean;
  netPayable?: string | number;
  totalPaid?: string | number;
  balanceDue?: string | number;
  createdById?: string;
  items?: any[] | string;
  [key: string]: any;
}

export interface QueueMutationOptions {
  deviceId?: string;
  customIdempotencyKey?: string;
  db?: JewelleryOfflineDatabase;
}

export interface ProcessOutboxOptions {
  endpoint?: string;
  fetchFn?: typeof fetch;
  headers?: Record<string, string>;
  force?: boolean;
  retryFailed?: boolean;
  businessId?: string;
  batchSize?: number;
  db?: JewelleryOfflineDatabase;
}

export interface SyncResultItem {
  idempotencyKey: string;
  officialInvoiceNumber?: string;
  status: 'SYNCED' | 'CONFLICT' | 'FAILED' | 'QUEUED' | 'AUTH_EXPIRED';
  error?: string;
}

export interface ProcessOutboxResult {
  processedCount: number;
  syncedCount: number;
  authExpired?: boolean;
  results: SyncResultItem[];
  error?: string;
}

// Device ID tracking
let currentDeviceId = 'DEV-TERMINAL-01';

export function getDeviceId(): string {
  if (typeof window !== 'undefined' && window.localStorage) {
    const saved = localStorage.getItem('jewelbill_device_id');
    if (saved) return saved;
    const generated = `DEV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    try {
      localStorage.setItem('jewelbill_device_id', generated);
    } catch {}
    return generated;
  }
  return currentDeviceId;
}

export function setDeviceId(id: string): void {
  currentDeviceId = id;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      localStorage.setItem('jewelbill_device_id', id);
    } catch {}
  }
}

/**
 * Calculates exponential backoff in milliseconds based on attempt count.
 * Attempt 0 -> 0ms
 * Attempt 1 -> 1,000ms
 * Attempt 2 -> 2,000ms
 * Attempt 3 -> 4,000ms
 * Attempt 4 -> 8,000ms
 * Capped at maxMs (default 60,000ms).
 */
export function calculateExponentialBackoff(attempts: number, baseMs = 1000, maxMs = 60000): number {
  if (attempts <= 0) return 0;
  return Math.min(maxMs, baseMs * Math.pow(2, attempts - 1));
}

function buildCanonicalPayloadString(payload: any): string {
  const canonical = {
    schemaVersion: payload?.schemaVersion || '1.0',
    type: payload?.type || 'RETAIL_GST',
    branchId: payload?.branchId || null,
    customerId: payload?.customerId || null,
    customerName: String(payload?.customerName || '').trim(),
    customerPhone: String(payload?.customerPhone || '').trim(),
    discountTotal: Number(payload?.discountTotal || 0),
    oldGoldDeduction: Number(payload?.oldGoldDeduction || 0),
    bookingOrderId: payload?.bookingOrderId || payload?.redeemBookingId || null,
    bookingAdvanceApplied: Number(payload?.bookingAdvanceApplied || 0),
    items: (Array.isArray(payload?.items) ? payload.items : []).map((it: any) => ({
      stockItemId: it?.stockItemId || null,
      barcode: it?.barcode || null,
      metal: String(it?.metal || 'GOLD').toUpperCase(),
      purityKey: String(it?.purityKey || it?.purity || '22K'),
      grossWeight: Number(it?.grossWeight || 0),
      netWeight: Number(it?.netWeight ?? it?.grossWeight ?? 0),
      effectiveRatePerGram: Number(it?.effectiveRatePerGram ?? it?.metalRate ?? 0),
      makingCharges: Number(it?.makingCharges || 0),
      stoneValue: Number(it?.stoneValue || 0),
      discount: Number(it?.discount || 0),
      soldPieces: Math.max(1, Number(it?.soldPieces || 1)),
    })),
    payments: (Array.isArray(payload?.payments) ? payload.payments : []).map((p: any) => ({
      method: String(p?.method || 'CASH').toUpperCase(),
      amount: Number(p?.amount || 0),
    })),
  };
  return JSON.stringify(canonical);
}

/**
 * Browser-safe and Node-safe SHA-256 request hash matching server canonical hashing.
 */
export async function computeClientInvoiceRequestHash(payload: any): Promise<string> {
  const raw = buildCanonicalPayloadString(payload);
  try {
    if (typeof globalThis.crypto?.subtle?.digest === 'function') {
      const encoded = new TextEncoder().encode(raw);
      const buf = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below if subtle crypto is unavailable in an exotic test environment.
  }
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function safeParseJson<T>(raw: string | undefined | null, fallback: T): { value: T; corrupt: boolean } {
  if (!raw) return { value: fallback, corrupt: false };
  try {
    return { value: JSON.parse(raw) as T, corrupt: false };
  } catch {
    return { value: fallback, corrupt: true };
  }
}

/**
 * Queues an invoice and its tenders into the local offline database within a single Dexie transaction.
 * Generates a client UUID and unique idempotency key.
 * Preserves the full GST (CGST/SGST/IGST), booking advance, old gold, and rate snapshot contract.
 */
export async function queueInvoiceMutation(
  invoiceData: QueueInvoiceData,
  paymentData?: any[] | string,
  options?: QueueMutationOptions
): Promise<{
  invoice: LocalOfflineInvoice;
  outboxItem: LocalSyncOutboxItem;
  idempotencyKey: string;
  clientInvoiceId: string;
}> {
  const db = options?.db || offlineDb;
  const clientInvoiceId = invoiceData.id || crypto.randomUUID();
  const idempotencyKey = options?.customIdempotencyKey || crypto.randomUUID();
  const businessId = invoiceData.businessId || 'tenant-sandhya-jaipur';
  const deviceId = options?.deviceId || getDeviceId();
  const now = Date.now();

  const provisionalNumber =
    invoiceData.provisionalNumber ||
    `PROV-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

  const itemsArray = Array.isArray(invoiceData.items)
    ? invoiceData.items
    : typeof invoiceData.items === 'string'
    ? safeParseJson<any[]>(invoiceData.items, []).value
    : [];

  const paymentsArray = Array.isArray(paymentData)
    ? paymentData
    : typeof paymentData === 'string'
    ? safeParseJson<any[]>(paymentData, []).value
    : [];

  const oldGoldArray = Array.isArray(invoiceData.oldGoldExchange)
    ? invoiceData.oldGoldExchange
    : [];

  const derivedSubtotal = itemsArray.reduce(
    (s: number, it: any) =>
      s + Number(it?.itemSubtotal ?? it?.totalBeforeTax ?? it?.totalPrice ?? 0),
    0
  );
  const resolvedSubtotal =
    invoiceData.subtotal !== undefined
      ? invoiceData.subtotal
      : derivedSubtotal > 0
      ? derivedSubtotal
      : invoiceData.grandTotal ?? '0';

  const hasTaxAmounts =
    Number(invoiceData.cgstAmount ?? 0) > 0 ||
    Number(invoiceData.sgstAmount ?? 0) > 0 ||
    Number(invoiceData.igstAmount ?? 0) > 0;
  const resolvedType =
    invoiceData.type || invoiceData.invoiceType || (hasTaxAmounts ? 'RETAIL_GST' : undefined);

  const localInvoice: LocalOfflineInvoice = {
    id: clientInvoiceId,
    idempotencyKey,
    provisionalNumber,
    businessId,
    branchId: invoiceData.branchId ?? null,
    userId: invoiceData.userId ?? invoiceData.createdById ?? null,
    invoiceType: resolvedType || 'RETAIL_GST',
    customerName: invoiceData.customerName || 'Walk-in Customer',
    customerPhone: invoiceData.customerPhone || '',
    customerCity: invoiceData.customerCity || undefined,
    customerState: invoiceData.customerState || undefined,
    customerGstin: invoiceData.customerGstin ?? null,
    subtotal: String(resolvedSubtotal),
    taxableAmount: String(invoiceData.taxableAmount ?? resolvedSubtotal),
    cgstAmount: String(invoiceData.cgstAmount ?? '0'),
    sgstAmount: String(invoiceData.sgstAmount ?? '0'),
    igstAmount: String(invoiceData.igstAmount ?? '0'),
    grandTotal: String(invoiceData.grandTotal ?? '0'),
    bookingOrderId: invoiceData.bookingOrderId ?? null,
    bookingAdvanceApplied: String(invoiceData.bookingAdvanceApplied ?? '0'),
    oldGoldExchangeJson: oldGoldArray.length > 0 ? JSON.stringify(oldGoldArray) : undefined,
    rateSnapshotJson: invoiceData.rateSnapshot ? JSON.stringify(invoiceData.rateSnapshot) : undefined,
    schemaVersion: invoiceData.schemaVersion || '1.0',
    itemsJson: JSON.stringify(itemsArray),
    paymentsJson: JSON.stringify(paymentsArray),
    status: 'PENDING_SYNC',
    createdAt: now,
  };

  const payload = {
    schemaVersion: invoiceData.schemaVersion || '1.0',
    clientInvoiceId,
    idempotencyKey,
    businessId,
    branchId: localInvoice.branchId,
    deviceId,
    provisionalNumber,
    type: resolvedType,
    customerId: invoiceData.customerId || undefined,
    customerName: localInvoice.customerName,
    customerPhone: localInvoice.customerPhone,
    customerGstin: localInvoice.customerGstin,
    customerCity: invoiceData.customerCity || 'Jaipur',
    customerState: invoiceData.customerState || undefined,
    customerPan: invoiceData.customerPan ?? undefined,
    subtotal: localInvoice.subtotal,
    makingTotal: String(invoiceData.makingTotal ?? '0'),
    discountTotal: String(invoiceData.discountTotal ?? '0'),
    taxableAmount: localInvoice.taxableAmount,
    cgstAmount: localInvoice.cgstAmount,
    sgstAmount: localInvoice.sgstAmount,
    igstAmount: localInvoice.igstAmount,
    roundOff: String(invoiceData.roundOff ?? '0'),
    grandTotal: localInvoice.grandTotal,
    oldGoldDeduction: String(invoiceData.oldGoldDeduction ?? '0'),
    oldGoldExchange: oldGoldArray,
    bookingOrderId: invoiceData.bookingOrderId ?? undefined,
    bookingAdvanceApplied: Number(invoiceData.bookingAdvanceApplied ?? 0),
    rateSnapshot: invoiceData.rateSnapshot ?? undefined,
    manualRateOverride: Boolean(invoiceData.manualRateOverride),
    manualOverrideReason: invoiceData.manualOverrideReason ?? undefined,
    allowAdvanceCredit: Boolean(invoiceData.allowAdvanceCredit),
    netPayable: String(invoiceData.netPayable ?? localInvoice.grandTotal),
    totalPaid: String(invoiceData.totalPaid ?? localInvoice.grandTotal),
    balanceDue: String(invoiceData.balanceDue ?? '0'),
    createdById: invoiceData.createdById,
    items: itemsArray,
    payments: paymentsArray,
    createdAt: now,
  };

  const requestHash = await computeClientInvoiceRequestHash(payload);

  const outboxItem: LocalSyncOutboxItem = {
    id: crypto.randomUUID(),
    idempotencyKey,
    requestHash,
    businessId,
    branchId: localInvoice.branchId,
    userId: localInvoice.userId,
    deviceId,
    mutationType: 'CREATE_INVOICE',
    payloadJson: JSON.stringify(payload),
    attempts: 0,
    status: 'QUEUED',
    createdAt: now,
    updatedAt: now,
  };

  // Atomic Dexie transaction saving invoice and outbox entry
  await db.transaction('rw', [db.invoices, db.outbox], async () => {
    await db.invoices.put(localInvoice);
    await db.outbox.put(outboxItem);
  });

  return {
    invoice: localInvoice,
    outboxItem,
    idempotencyKey,
    clientInvoiceId,
  };
}

/**
 * Marks AUTH_EXPIRED items for a business back to QUEUED so re-authentication can replay them safely.
 */
export async function resumeAuthExpiredOutbox(businessId?: string, db = offlineDb): Promise<number> {
  const items = await db.outbox
    .where('status')
    .equals('AUTH_EXPIRED')
    .filter((item) => !businessId || item.businessId === businessId)
    .toArray();
  if (items.length === 0) return 0;

  const now = Date.now();
  await db.transaction('rw', [db.outbox, db.invoices], async () => {
    for (const item of items) {
      await db.outbox.update(item.id, { status: 'QUEUED', updatedAt: now });
      const parsed = safeParseJson<any>(item.payloadJson, {});
      if (parsed.value?.clientInvoiceId) {
        await db.invoices.update(parsed.value.clientInvoiceId, { status: 'PENDING_SYNC' });
      }
    }
  });
  return items.length;
}

/**
 * Allows manual retry of a single FAILED or AUTH_EXPIRED outbox item (without resetting CONFLICT).
 */
export async function retryOutboxMutation(
  outboxId: string,
  businessId?: string,
  db = offlineDb
): Promise<boolean> {
  const item = await db.outbox.get(outboxId);
  if (!item) return false;
  if (businessId && item.businessId !== businessId) return false;
  if (item.status === 'SYNCED' || item.status === 'CONFLICT') return false;

  const parsed = safeParseJson<any>(item.payloadJson, {});
  if (parsed.corrupt) return false;

  await db.transaction('rw', [db.outbox, db.invoices], async () => {
    await db.outbox.update(item.id, {
      status: 'QUEUED',
      attempts: 0,
      lastError: undefined,
      updatedAt: Date.now(),
    });
    if (parsed.value?.clientInvoiceId) {
      await db.invoices.update(parsed.value.clientInvoiceId, {
        status: 'PENDING_SYNC',
        lastError: undefined,
      });
    }
  });
  return true;
}

/**
 * Discards/resolves a CONFLICT or corrupt FAILED outbox item explicitly from the Sync Console.
 */
export async function discardOutboxMutation(
  outboxId: string,
  businessId?: string,
  db = offlineDb
): Promise<boolean> {
  const item = await db.outbox.get(outboxId);
  if (!item) return false;
  if (businessId && item.businessId !== businessId) return false;

  const parsed = safeParseJson<any>(item.payloadJson, {});
  await db.transaction('rw', [db.outbox, db.invoices], async () => {
    await db.outbox.delete(item.id);
    if (parsed.value?.clientInvoiceId) {
      const inv = await db.invoices.get(parsed.value.clientInvoiceId);
      if (inv && inv.status !== 'SYNCED') {
        await db.invoices.delete(parsed.value.clientInvoiceId);
      }
    }
  });
  return true;
}

/**
 * Clears all local offline queue & cached stock for a tenant on explicit sign-out clearance.
 */
export async function clearBusinessOfflineData(businessId: string, db = offlineDb): Promise<number> {
  const outboxRows = await db.outbox.where('businessId').equals(businessId).toArray();
  const invRows = await db.invoices.where('businessId').equals(businessId).toArray();
  const stockRows = await db.cachedStock.where('businessId').equals(businessId).toArray();

  await db.transaction('rw', [db.outbox, db.invoices, db.cachedStock], async () => {
    await db.outbox.bulkDelete(outboxRows.map((r) => r.id));
    await db.invoices.bulkDelete(invRows.map((r) => r.id));
    await db.cachedStock.bulkDelete(stockRows.map((r) => r.id));
  });

  return outboxRows.length + invRows.length + stockRows.length;
}

/**
 * Iterates through QUEUED mutations (optionally scoped strictly to options.businessId),
 * posts to /api/sync/outbox, updates local status to SYNCING,
 * and updates local invoice status to SYNCED with official server invoice number.
 * Differentiates 401/403 (AUTH_EXPIRED), network failures (QUEUED with retry cap), and terminal rejections.
 */
export async function processOutbox(options?: ProcessOutboxOptions): Promise<ProcessOutboxResult> {
  const db = options?.db || offlineDb;
  const fetchFn = options?.fetchFn || globalThis.fetch;
  const endpoint = options?.endpoint || '/api/sync/outbox';
  const scopeBusinessId = options?.businessId;
  const now = Date.now();

  // 0. Recover stale SYNCING items (> 60s old) back to QUEUED in case a tab closed mid-flight
  const staleSyncing = await db.outbox
    .where('status')
    .equals('SYNCING')
    .filter(
      (item) =>
        (!scopeBusinessId || item.businessId === scopeBusinessId) &&
        now - (item.updatedAt || item.createdAt) > 60_000
    )
    .toArray();
  if (staleSyncing.length > 0) {
    await db.transaction('rw', db.outbox, async () => {
      for (const item of staleSyncing) {
        await db.outbox.update(item.id, { status: 'QUEUED', updatedAt: now });
      }
    });
  }

  // 1. Query QUEUED mutations from Dexie strictly partitioned by businessId when supplied
  const queuedItems = (
    await db.outbox.where('status').equals('QUEUED').sortBy('createdAt')
  ).filter((item) => !scopeBusinessId || item.businessId === scopeBusinessId);

  if (!queuedItems || queuedItems.length === 0) {
    return {
      processedCount: 0,
      syncedCount: 0,
      results: [],
    };
  }

  // 2. Filter for mutations eligible according to exponential backoff & detect corrupt/max-attempt items
  const validBatchCandidates: LocalSyncOutboxItem[] = [];
  const immediateFailures: SyncResultItem[] = [];

  for (const item of queuedItems) {
    if (item.attempts >= MAX_OUTBOX_ATTEMPTS && !options?.force) {
      const parsed = safeParseJson<any>(item.payloadJson, {});
      const errMsg = `Maximum offline retry attempts (${MAX_OUTBOX_ATTEMPTS}) exceeded. Inspect in Sync Console.`;
      await db.transaction('rw', [db.outbox, db.invoices], async () => {
        await db.outbox.update(item.id, {
          status: 'FAILED',
          lastError: errMsg,
          updatedAt: now,
        });
        if (parsed.value?.clientInvoiceId) {
          await db.invoices.update(parsed.value.clientInvoiceId, {
            status: 'FAILED',
            lastError: errMsg,
          });
        }
      });
      immediateFailures.push({
        idempotencyKey: item.idempotencyKey,
        status: 'FAILED',
        error: errMsg,
      });
      continue;
    }

    const parsedCheck = safeParseJson<any>(item.payloadJson, null);
    if (parsedCheck.corrupt || !parsedCheck.value || typeof parsedCheck.value !== 'object') {
      const errMsg = 'Corrupt offline invoice payload in local storage. Cannot sync automatically.';
      await db.outbox.update(item.id, {
        status: 'FAILED',
        lastError: errMsg,
        updatedAt: now,
      });
      immediateFailures.push({
        idempotencyKey: item.idempotencyKey,
        status: 'FAILED',
        error: errMsg,
      });
      continue;
    }

    if (options?.force || item.attempts === 0) {
      validBatchCandidates.push(item);
    } else {
      const backoffMs = calculateExponentialBackoff(item.attempts);
      if (now - item.updatedAt >= backoffMs) {
        validBatchCandidates.push(item);
      }
    }
  }

  if (validBatchCandidates.length === 0) {
    return {
      processedCount: immediateFailures.length,
      syncedCount: 0,
      results: immediateFailures,
    };
  }

  const batch = options?.batchSize
    ? validBatchCandidates.slice(0, options.batchSize)
    : validBatchCandidates;

  // 3. Transition local outbox status to SYNCING and increment attempts
  for (const item of batch) {
    await db.outbox.update(item.id, {
      status: 'SYNCING',
      attempts: item.attempts + 1,
      updatedAt: Date.now(),
    });
  }

  // 4. Build mutation batch payload
  const mutationsPayload = batch.map((item) => {
    const parsedPayload = safeParseJson<any>(item.payloadJson, {}).value;
    return {
      id: item.id,
      idempotencyKey: item.idempotencyKey,
      businessId: item.businessId,
      deviceId: item.deviceId,
      mutationType: item.mutationType,
      payload: parsedPayload,
    };
  });

  // 5. Post to server endpoint
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    };

    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mutations: mutationsPayload }),
    });

    if (response.status === 401 || response.status === 403) {
      const authError =
        response.status === 401
          ? 'Session expired (401). Sign in again to resume offline sync.'
          : 'Permission denied (403) while syncing queued invoices.';
      await db.transaction('rw', [db.outbox, db.invoices], async () => {
        for (const item of batch) {
          const parsed = safeParseJson<any>(item.payloadJson, {}).value;
          await db.outbox.update(item.id, {
            status: 'AUTH_EXPIRED',
            attempts: Math.max(0, item.attempts), // do not burn retry budget on auth expiration
            lastError: authError,
            updatedAt: Date.now(),
          });
          if (parsed?.clientInvoiceId) {
            await db.invoices.update(parsed.clientInvoiceId, {
              status: 'AUTH_EXPIRED',
              lastError: authError,
            });
          }
        }
      });
      return {
        processedCount: batch.length + immediateFailures.length,
        syncedCount: 0,
        authExpired: true,
        error: authError,
        results: [
          ...immediateFailures,
          ...batch.map((item) => ({
            idempotencyKey: item.idempotencyKey,
            status: 'AUTH_EXPIRED' as const,
            error: authError,
          })),
        ],
      };
    }

    if (!response.ok) {
      throw new Error(`Sync server responded with HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    const serverResults: SyncResultItem[] = data.results || [];
    let syncedCount = 0;

    // 6. Update local Dexie records based on server results
    for (const r of serverResults) {
      const outboxItem = batch.find((it) => it.idempotencyKey === r.idempotencyKey);
      if (!outboxItem) continue;

      const parsedPayload = safeParseJson<any>(outboxItem.payloadJson, {}).value;
      const clientInvoiceId = parsedPayload?.clientInvoiceId;

      if (r.status === 'SYNCED') {
        syncedCount++;
        await db.transaction('rw', [db.invoices, db.outbox], async () => {
          await db.outbox.update(outboxItem.id, {
            status: 'SYNCED',
            lastError: undefined,
            updatedAt: Date.now(),
          });
          if (clientInvoiceId) {
            await db.invoices.update(clientInvoiceId, {
              status: 'SYNCED',
              officialInvoiceNumber: r.officialInvoiceNumber,
              lastError: undefined,
              syncedAt: Date.now(),
            });
          }
        });
      } else if (r.status === 'CONFLICT') {
        await db.transaction('rw', [db.invoices, db.outbox], async () => {
          await db.outbox.update(outboxItem.id, {
            status: 'CONFLICT',
            lastError: r.error || 'Stock piece concurrency conflict',
            updatedAt: Date.now(),
          });
          if (clientInvoiceId) {
            await db.invoices.update(clientInvoiceId, {
              status: 'CONFLICT',
              lastError: r.error || 'Stock piece concurrency conflict',
            });
          }
        });
      } else {
        await db.transaction('rw', [db.invoices, db.outbox], async () => {
          await db.outbox.update(outboxItem.id, {
            status: 'FAILED',
            lastError: r.error || 'Server processing failed',
            updatedAt: Date.now(),
          });
          if (clientInvoiceId) {
            await db.invoices.update(clientInvoiceId, {
              status: 'FAILED',
              lastError: r.error || 'Server processing failed',
            });
          }
        });
      }
    }

    return {
      processedCount: batch.length + immediateFailures.length,
      syncedCount,
      results: [...immediateFailures, ...serverResults],
    };
  } catch (networkError: any) {
    // 7. Network or transient 5xx failure:
    // Gracefully leave items in QUEUED for next retry with exponential backoff (up to MAX_OUTBOX_ATTEMPTS).
    const errorMessage = networkError?.message || 'Network failure connecting to sync server';
    for (const item of batch) {
      await db.outbox.update(item.id, {
        status: 'QUEUED',
        lastError: errorMessage,
        updatedAt: Date.now(),
      });
    }

    return {
      processedCount: batch.length + immediateFailures.length,
      syncedCount: 0,
      error: errorMessage,
      results: [
        ...immediateFailures,
        ...batch.map((item) => ({
          idempotencyKey: item.idempotencyKey,
          status: 'QUEUED' as const,
          error: errorMessage,
        })),
      ],
    };
  }
}

/**
 * Retrieves all items currently in outbox (optionally scoped by businessId).
 */
export async function getOutboxItems(
  statusFilter?: OutboxMutationStatus,
  db = offlineDb,
  businessId?: string
): Promise<LocalSyncOutboxItem[]> {
  let rows: LocalSyncOutboxItem[];
  if (businessId && statusFilter) {
    rows = await db.outbox
      .where('businessId')
      .equals(businessId)
      .filter((item) => item.status === statusFilter)
      .toArray();
  } else if (businessId) {
    rows = await db.outbox.where('businessId').equals(businessId).toArray();
  } else if (statusFilter) {
    rows = await db.outbox.where('status').equals(statusFilter).toArray();
  } else {
    rows = await db.outbox.toArray();
  }
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Retrieves all offline invoices with optional status filter and businessId partition.
 */
export async function getOfflineInvoices(
  statusFilter?: OfflineRecordStatus,
  db = offlineDb,
  businessId?: string
): Promise<LocalOfflineInvoice[]> {
  let rows: LocalOfflineInvoice[];
  if (businessId && statusFilter) {
    rows = await db.invoices
      .where('businessId')
      .equals(businessId)
      .filter((item) => item.status === statusFilter)
      .toArray();
  } else if (businessId) {
    rows = await db.invoices.where('businessId').equals(businessId).toArray();
  } else if (statusFilter) {
    rows = await db.invoices.where('status').equals(statusFilter).toArray();
  } else {
    rows = await db.invoices.toArray();
  }
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Clears synced outbox items older than a given age (default: 7 days).
 */
export async function clearSyncedMutations(
  olderThanMs = 7 * 24 * 60 * 60 * 1000,
  db = offlineDb,
  businessId?: string
): Promise<number> {
  const threshold = Date.now() - olderThanMs;
  const oldSynced = await db.outbox
    .where('status')
    .equals('SYNCED')
    .filter((item) => (!businessId || item.businessId === businessId) && item.updatedAt < threshold)
    .toArray();

  const ids = oldSynced.map((i) => i.id);
  await db.outbox.bulkDelete(ids);
  return ids.length;
}
