const FORMULA_PREFIX_CHARS = new Set(["=", "+", "-", "@", "\t", "\r"]);

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE attacks, SEC-08).
 * Any cell beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` is prefixed with a single quote.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const neutralized =
    raw.length > 0 && FORMULA_PREFIX_CHARS.has(raw.charAt(0)) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function serializeSafeCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(",")];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(","));
  }
  return lines.join("\r\n");
}
