import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { getIstFiscalYearCode } from "@/lib/datePolicy";

/**
 * Atomically allocates the next gap-safe counter value for a (businessId, sequenceKey)
 * inside the caller's active Prisma database transaction without locking the parent
 * `businesses` row. Failed transactions automatically roll back the sequence increment.
 */
export async function allocateNextSequence(
  tx: Prisma.TransactionClient,
  businessId: string,
  sequenceKey: string
): Promise<number> {
  const key = String(sequenceKey || "").trim().slice(0, 40);
  if (!key) {
    throw new Error("sequenceKey is required for atomic sequence allocation.");
  }

  const anyTx = tx as any;

  if (typeof anyTx.$queryRaw === "function") {
    const id = `seq_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    const rows = await anyTx.$queryRaw<Array<{ lastValue: number }>>`
      INSERT INTO "business_sequences" ("id", "businessId", "sequenceKey", "lastValue", "updatedAt")
      VALUES (${id}, ${businessId}, ${key}, 1, NOW())
      ON CONFLICT ("businessId", "sequenceKey")
      DO UPDATE SET
        "lastValue" = "business_sequences"."lastValue" + 1,
        "updatedAt" = NOW()
      RETURNING "lastValue";
    `;
    if (Array.isArray(rows) && rows.length > 0 && rows[0].lastValue != null) {
      return Number(rows[0].lastValue);
    }
  }

  if (anyTx.businessSequence && typeof anyTx.businessSequence.upsert === "function") {
    const record = await anyTx.businessSequence.upsert({
      where: { businessId_sequenceKey: { businessId, sequenceKey: key } },
      update: { lastValue: { increment: 1 } },
      create: { businessId, sequenceKey: key, lastValue: 1 },
    });
    return Number(record.lastValue);
  }

  throw new Error(
    `Sequence allocation failed: active transaction does not support raw SQL or businessSequence delegate for ${key}.`
  );
}

export function formatFySequenceNumber(prefix: string, fyCode: string, seq: number): string {
  const formatted = `${prefix}-${fyCode}-${String(seq).padStart(4, "0")}`;
  if (formatted.length > 16) {
    throw new Error(
      `GST Rule 46(b) sequence length violation: '${formatted}' exceeds 16 characters.`
    );
  }
  return formatted;
}

export async function allocateFySequenceNumber(
  tx: Prisma.TransactionClient,
  businessId: string,
  prefix: string,
  date: Date = new Date()
): Promise<string> {
  const fy = getIstFiscalYearCode(date);
  const seq = await allocateNextSequence(tx, businessId, `${prefix}-${fy}`);
  return formatFySequenceNumber(prefix, fy, seq);
}
