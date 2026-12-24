import type { FinalizedInvoice } from "../../modules/invoicing/types";

export type InvoiceSubmissionState =
  | "DRAFT"
  | "SUBMITTING"
  | "CONFIRMED"
  | "PENDING_SYNC"
  | "REJECTED"
  | "CONFLICT";

export interface DetailedPersistResponse {
  ok: boolean;
  status: number;
  isNetworkError: boolean;
  data?: any;
  error?: string;
}

export interface InvoiceSubmissionOutcome {
  submissionState: "CONFIRMED" | "PENDING_SYNC" | "REJECTED" | "CONFLICT";
  invoice?: FinalizedInvoice;
  officialInvoiceNumber?: string;
  provisionalNumber?: string;
  idempotencyKey: string;
  statusCode?: number;
  error?: string;
}

export function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function generateProvisionalInvoiceNumber(): string {
  return `PROV-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
}

/**
 * Differentiates transient connectivity/server faults (eligible for offline queue)
 * from permanent client/business rejections (must NOT be silently queued).
 */
export function isQueueableSubmissionFailure(status: number, isNetworkError: boolean): boolean {
  if (isNetworkError) return true;
  if (status === 408 || status === 429) return true;
  if (status >= 500) return true;
  return false;
}

export function classifyRejectedStatus(status: number): "CONFLICT" | "REJECTED" {
  return status === 409 ? "CONFLICT" : "REJECTED";
}

/**
 * Executes authoritative POS invoice submission with durable idempotency:
 * 1. Reuses invoice.idempotencyKey (or generates one before the first call).
 * 2. Sends online request with idempotency key.
 * 3. Returns CONFIRMED only when server persists & returns official invoice number.
 * 4. Returns CONFLICT/REJECTED immediately for 4xx business/validation/auth errors (never auto-queues).
 * 5. Queues to offline Dexie outbox ONLY on network timeout / connectivity loss / 5xx server failure,
 *    assigning a clear PROV-... provisional number and returning PENDING_SYNC.
 */
export async function submitInvoiceWithIdempotency(params: {
  invoice: FinalizedInvoice;
  businessId: string;
  branchId?: string | null;
  createdById?: string;
  persistOnline: (invoice: FinalizedInvoice) => Promise<DetailedPersistResponse>;
  queueOffline: (
    invoice: FinalizedInvoice,
    idempotencyKey: string,
    provisionalNumber: string
  ) => Promise<{ provisionalNumber: string }>;
}): Promise<InvoiceSubmissionOutcome> {
  const idempotencyKey = params.invoice.idempotencyKey || generateIdempotencyKey();
  const payloadInvoice: FinalizedInvoice = {
    ...params.invoice,
    idempotencyKey,
    schemaVersion: params.invoice.schemaVersion || "1.0",
  };

  const onlineRes = await params.persistOnline(payloadInvoice);

  if (onlineRes.ok && onlineRes.data?.invoice) {
    const officialNo =
      onlineRes.data.officialInvoiceNumber ||
      onlineRes.data.invoice.invoiceNumber ||
      payloadInvoice.invoiceNumber;

    const confirmedInvoice: FinalizedInvoice = {
      ...payloadInvoice,
      id: onlineRes.data.invoice.id || payloadInvoice.id,
      invoiceNumber: officialNo,
      idempotencyKey,
      submissionState: "CONFIRMED",
      submissionError: undefined,
      // Reflect authoritative server totals if provided while keeping client metadata intact
      itemsSubtotal:
        onlineRes.data.invoice.subtotal !== undefined
          ? Number(onlineRes.data.invoice.subtotal)
          : payloadInvoice.itemsSubtotal,
      taxableAmount:
        onlineRes.data.invoice.taxableAmount !== undefined
          ? Number(onlineRes.data.invoice.taxableAmount)
          : payloadInvoice.taxableAmount,
      cgstAmount:
        onlineRes.data.invoice.cgstAmount !== undefined
          ? Number(onlineRes.data.invoice.cgstAmount)
          : payloadInvoice.cgstAmount,
      sgstAmount:
        onlineRes.data.invoice.sgstAmount !== undefined
          ? Number(onlineRes.data.invoice.sgstAmount)
          : payloadInvoice.sgstAmount,
      igstAmount:
        onlineRes.data.invoice.igstAmount !== undefined
          ? Number(onlineRes.data.invoice.igstAmount)
          : payloadInvoice.igstAmount,
      grandTotal:
        onlineRes.data.invoice.netPayable !== undefined
          ? Number(onlineRes.data.invoice.netPayable)
          : payloadInvoice.grandTotal,
      totalPaid:
        onlineRes.data.invoice.totalPaid !== undefined
          ? Number(onlineRes.data.invoice.totalPaid)
          : payloadInvoice.totalPaid,
      balanceDue:
        onlineRes.data.invoice.balanceDue !== undefined
          ? Number(onlineRes.data.invoice.balanceDue)
          : payloadInvoice.balanceDue,
    };

    return {
      submissionState: "CONFIRMED",
      invoice: confirmedInvoice,
      officialInvoiceNumber: officialNo,
      idempotencyKey,
      statusCode: onlineRes.status,
    };
  }

  if (!isQueueableSubmissionFailure(onlineRes.status, onlineRes.isNetworkError)) {
    const state = classifyRejectedStatus(onlineRes.status);
    return {
      submissionState: state,
      idempotencyKey,
      statusCode: onlineRes.status,
      error:
        onlineRes.error ||
        (onlineRes.status === 401
          ? "Your showroom session expired. Sign in again and click Retry — your cart is preserved."
          : onlineRes.status === 403
          ? "Permission denied for this invoice action (check discount/override role)."
          : onlineRes.status === 409
          ? "Invoice/stock conflict detected on server. Review items before retrying."
          : `Invoice rejected by server (${onlineRes.status}). Check figures and retry.`),
    };
  }

  // Network error, timeout, or 5xx transient outage -> persist locally in Dexie with SAME idempotencyKey
  const provisionalNumber =
    payloadInvoice.provisionalNumber || generateProvisionalInvoiceNumber();

  try {
    const queued = await params.queueOffline(payloadInvoice, idempotencyKey, provisionalNumber);
    const pendingInvoice: FinalizedInvoice = {
      ...payloadInvoice,
      invoiceNumber: queued.provisionalNumber,
      provisionalNumber: queued.provisionalNumber,
      idempotencyKey,
      submissionState: "PENDING_SYNC",
      submissionError: onlineRes.error,
    };

    return {
      submissionState: "PENDING_SYNC",
      invoice: pendingInvoice,
      provisionalNumber: queued.provisionalNumber,
      idempotencyKey,
      statusCode: onlineRes.status,
      error: onlineRes.error,
    };
  } catch (storageErr: any) {
    return {
      submissionState: "REJECTED",
      idempotencyKey,
      statusCode: onlineRes.status,
      error:
        `Connection failed AND offline queue storage failed (${storageErr?.message || "IndexedDB error"}). Your cart has NOT been cleared — retry once storage or network is available.`,
    };
  }
}
