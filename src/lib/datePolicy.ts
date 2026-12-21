/**
 * Canonical India Standard Time (Asia/Kolkata, fixed UTC+05:30) date policy.
 * Ensures showroom daily cash closings, financial-year invoice numbering, and
 * monthly payroll periods are immune to UTC server clock shifts around midnight.
 */

const IST_OFFSET_MINUTES = 330; // +05:30
const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;

function asValidDate(input?: Date | string | number): Date {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new Error("Invalid Date supplied to datePolicy.");
    }
    return input;
  }
  const d = input !== undefined ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value supplied to datePolicy: ${String(input)}`);
  }
  return d;
}

/**
 * Converts a UTC instant into YYYY-MM-DD in Asia/Kolkata (+05:30).
 */
export function toIstDateString(input?: Date | string | number): string {
  const d = asValidDate(input);
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Returns the exact [startUtc, endUtc) window corresponding to an IST calendar date (YYYY-MM-DD).
 * Example: "2026-12-21" -> [2026-12-20T18:30:00.000Z, 2026-12-21T18:30:00.000Z)
 */
export function getIstDayBoundsUtc(dateStr?: string): {
  istDate: string;
  startUtc: Date;
  endUtc: Date;
} {
  const istDate = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
    ? dateStr.trim()
    : toIstDateString();
  const [yStr, mStr, dStr] = istDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const day = Number(dStr);
  const startUtcMs = Date.UTC(y, m - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000;
  return {
    istDate,
    startUtc: new Date(startUtcMs),
    endUtc: new Date(endUtcMs),
  };
}

/**
 * Returns Indian Financial Year 4-digit code based on IST April 1 .. March 31 cycle.
 * Example: 2026-04-01 IST -> "2627"; 2027-03-31 IST -> "2627".
 */
export function getIstFiscalYearCode(input?: Date | string | number): string {
  const d = asValidDate(input);
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  const fullYear = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? fullYear : fullYear - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

const MONTH_ALIASES: Record<string, string> = {
  jan: "01",
  january: "01",
  feb: "02",
  february: "02",
  mar: "03",
  march: "03",
  apr: "04",
  april: "04",
  may: "05",
  jun: "06",
  june: "06",
  jul: "07",
  july: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
};

/**
 * Normalizes month-year labels ("2026-12", "12/2026", "Dec 2026", "December-2026")
 * into canonical sortable YYYY-MM form using IST as fallback.
 */
export function normalizeMonthYearKey(
  raw?: string | null,
  fallbackDate?: Date | string | number
): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})$/);
    if (isoMatch) {
      const m = Number(isoMatch[2]);
      if (m >= 1 && m <= 12) {
        return `${isoMatch[1]}-${String(m).padStart(2, "0")}`;
      }
    }
    const mmYyyyMatch = trimmed.match(/^(\d{1,2})[-/](\d{4})$/);
    if (mmYyyyMatch) {
      const m = Number(mmYyyyMatch[1]);
      if (m >= 1 && m <= 12) {
        return `${mmYyyyMatch[2]}-${String(m).padStart(2, "0")}`;
      }
    }
    const nameMatch = trimmed.match(/^([a-zA-Z]+)[-\s,]+(\d{4})$/);
    if (nameMatch) {
      const mm = MONTH_ALIASES[nameMatch[1].toLowerCase()];
      if (mm) return `${nameMatch[2]}-${mm}`;
    }
  }
  return toIstDateString(fallbackDate).slice(0, 7);
}
