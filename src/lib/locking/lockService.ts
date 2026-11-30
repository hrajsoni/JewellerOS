/**
 * Distributed Item Cart Lock & Reservation Service
 * Prevents race conditions and physical double-selling during peak festival rush
 * across multi-counter showroom terminals.
 */

export interface CartLockRecord {
  businessId: string;
  barcode: string;
  counterId: string;
  staffName?: string;
  lockedAt: number; // unix timestamp ms
  expiresAt: number; // unix timestamp ms
}

export interface LockAcquisitionResult {
  success: boolean;
  lock?: CartLockRecord;
  conflictHolder?: {
    counterId: string;
    staffName?: string;
    remainingSeconds: number;
    expiresAt: number;
  };
  message: string;
}

// In-memory atomic lease store for local/single-node or fallback operation
const localLeaseStore = new Map<string, CartLockRecord>();

function getLockKey(businessId: string, barcode: string): string {
  return `lock:${businessId}:${barcode.trim()}`;
}

/**
 * Attempts to acquire an atomic cart lock for a physical stock item.
 * Default TTL is 300 seconds (5 minutes).
 */
export async function acquireItemCartLock(
  businessId: string,
  barcode: string,
  counterId: string,
  options?: {
    staffName?: string;
    ttlSeconds?: number;
  }
): Promise<LockAcquisitionResult> {
  const key = getLockKey(businessId, barcode);
  const now = Date.now();
  const ttlSeconds = options?.ttlSeconds || 300;
  const expiresAt = now + ttlSeconds * 1000;

  // Check existing lock
  const existing = localLeaseStore.get(key);
  if (existing) {
    if (existing.expiresAt > now) {
      // Lock is still active
      if (existing.counterId === counterId) {
        // Same counter re-acquiring / refreshing lease
        existing.expiresAt = expiresAt;
        if (options?.staffName) existing.staffName = options.staffName;
        return {
          success: true,
          lock: existing,
          message: "Cart lease refreshed successfully.",
        };
      }

      // Conflict: another counter holds the active lease
      const remainingSeconds = Math.max(1, Math.round((existing.expiresAt - now) / 1000));
      return {
        success: false,
        conflictHolder: {
          counterId: existing.counterId,
          staffName: existing.staffName,
          remainingSeconds,
          expiresAt: existing.expiresAt,
        },
        message: `Item is currently reserved by Counter '${existing.counterId}'${existing.staffName ? ` (${existing.staffName})` : ""}. Lease expires in ${remainingSeconds}s.`,
      };
    } else {
      // Expired lock: clean it up
      localLeaseStore.delete(key);
    }
  }

  // Grant new lock
  const newLock: CartLockRecord = {
    businessId,
    barcode: barcode.trim(),
    counterId,
    staffName: options?.staffName,
    lockedAt: now,
    expiresAt,
  };
  localLeaseStore.set(key, newLock);

  return {
    success: true,
    lock: newLock,
    message: "Cart lock acquired successfully.",
  };
}

/**
 * Releases a cart lock if held by the requesting counter
 */
export async function releaseItemCartLock(
  businessId: string,
  barcode: string,
  counterId: string
): Promise<{ success: boolean; released: boolean; message: string }> {
  const key = getLockKey(businessId, barcode);
  const existing = localLeaseStore.get(key);

  if (!existing) {
    return { success: true, released: false, message: "No active lock found for item." };
  }

  if (existing.counterId !== counterId && existing.expiresAt > Date.now()) {
    return {
      success: false,
      released: false,
      message: `Cannot release lock held by counter '${existing.counterId}'.`,
    };
  }

  localLeaseStore.delete(key);
  return { success: true, released: true, message: "Cart lock released." };
}

/**
 * Checks current lock status of an item without acquiring it
 */
export function getItemLockStatus(
  businessId: string,
  barcode: string
): { isLocked: boolean; lock?: CartLockRecord; remainingSeconds?: number } {
  const key = getLockKey(businessId, barcode);
  const existing = localLeaseStore.get(key);
  const now = Date.now();

  if (!existing || existing.expiresAt <= now) {
    if (existing) localLeaseStore.delete(key);
    return { isLocked: false };
  }

  return {
    isLocked: true,
    lock: existing,
    remainingSeconds: Math.round((existing.expiresAt - now) / 1000),
  };
}

/**
 * Clears all locks (useful for test setup/teardown)
 */
export function clearAllCartLocks(): void {
  localLeaseStore.clear();
}
