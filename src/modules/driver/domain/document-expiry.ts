/**
 * Pure domain rules for KYC document expiry. No IO.
 *
 * All day boundaries use India Standard Time (UTC+05:30, no DST). A document whose printed expiry
 * date is D stays valid for the whole of D and is stored as 23:59:59.999 IST of that day.
 */

export type ExpiryState = 'NONE' | 'VALID' | 'EXPIRING_SOON' | 'EXPIRED';

export const EXPIRING_SOON_DAYS = 30;
export const FINAL_REMINDER_DAYS = 7;
export const MAX_EXPIRY_YEARS_AHEAD = 20;
/** Document types whose expiry removes a driver from discovery. */
export const CORE_EXPIRY_DOCUMENT_TYPES = ['DRIVING_LICENSE', 'IDENTITY_PROOF'] as const;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Calendar date (YYYY-MM-DD) of an instant in IST. */
export function istDateKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function dayNumber(key: string): number {
  const m = DATE_RE.exec(key)!;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS;
}

/** Whole IST calendar days from `now` to the expiry date (0 = expires today, negative = past). */
export function daysUntilExpiry(expiresAt: Date, now: Date): number {
  return dayNumber(istDateKey(expiresAt)) - dayNumber(istDateKey(now));
}

/**
 * NONE (no expiry tracked) | EXPIRED (instant has passed) | EXPIRING_SOON (<= 30 IST calendar days
 * left, including the expiry day itself) | VALID.
 */
export function classifyExpiry(expiresAt: Date | null | undefined, now: Date): ExpiryState {
  if (!expiresAt) return 'NONE';
  if (expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return daysUntilExpiry(expiresAt, now) <= EXPIRING_SOON_DAYS ? 'EXPIRING_SOON' : 'VALID';
}

/** End of the given IST calendar day (YYYY-MM-DD) as a UTC instant, or null if not a real date. */
export function endOfDayIst(dateKey: string): Date | null {
  const m = DATE_RE.exec(dateKey);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  return new Date(Date.UTC(y, mo - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS);
}

export type ExpiryDateIssue = 'INVALID' | 'IN_PAST' | 'TOO_FAR';

/**
 * Validates an expiry date string (YYYY-MM-DD): a real date, today or later (IST) and at most
 * 20 years ahead. Returns the stored instant (end of that IST day) on success.
 */
export function parseExpiryDate(
  dateKey: string,
  now: Date
): { ok: true; expiresAt: Date } | { ok: false; issue: ExpiryDateIssue } {
  const expiresAt = endOfDayIst(dateKey);
  if (!expiresAt) return { ok: false, issue: 'INVALID' };
  const today = istDateKey(now);
  if (dateKey < today) return { ok: false, issue: 'IN_PAST' };
  const maxKey = `${Number(today.slice(0, 4)) + MAX_EXPIRY_YEARS_AHEAD}${today.slice(4)}`;
  if (dateKey > maxKey) return { ok: false, issue: 'TOO_FAR' };
  return { ok: true, expiresAt };
}

/** Licence expiry is mandatory; other documents (Aadhaar-style IDs, etc.) may have none. */
export function isExpiryRequired(documentType: string): boolean {
  return documentType === 'DRIVING_LICENSE';
}

/** Document types that, when expired, make the driver operationally ineligible. */
export function isCoreExpiryType(documentType: string): boolean {
  return (CORE_EXPIRY_DOCUMENT_TYPES as readonly string[]).includes(documentType);
}

/** Human date for notification text, e.g. "05 Mar 2027" (IST). */
export function formatExpiryDate(expiresAt: Date): string {
  const [y, m, d] = istDateKey(expiresAt).split('-') as [string, string, string];
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${d} ${months[Number(m) - 1]} ${y}`;
}
