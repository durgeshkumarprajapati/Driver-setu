export type CsvValue = string | number | boolean | null | undefined;

/**
 * Serialises one CSV cell. String cells that start with a spreadsheet formula trigger
 * (= + - @ or a tab / carriage return) are prefixed with a single quote so they are never
 * evaluated as formulas. Real numbers are written as-is (a negative amount is not a formula).
 */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildCsv(rows: readonly (readonly CsvValue[])[]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export const CSV_HEADERS = {
  'Content-Type': 'text/csv; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

export function csvResponseHeaders(filename: string): Record<string, string> {
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, '_');
  return { ...CSV_HEADERS, 'Content-Disposition': `attachment; filename="${safeName}"` };
}
