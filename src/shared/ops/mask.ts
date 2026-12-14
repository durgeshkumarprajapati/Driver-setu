/**
 * Masking helpers for logs, CLI output and admin pages. Pure functions, no I/O.
 * Rule: a secret value, a full phone number or a full e-mail address must never reach a log or a screen.
 */

/** Mask a secret: shows only its length class and the last 2 chars for long values; nothing for short ones. */
export function maskSecret(value: string | undefined | null): string {
  if (!value) return '(not set)';
  if (value.length <= 8) return '****';
  return `****${value.slice(-2)} (${value.length} chars)`;
}

/** +919902060001 -> +91*******01 (keeps country code and last 2 digits). */
export function maskPhone(value: string | undefined | null): string {
  if (!value) return '(none)';
  const compact = value.replace(/[\s\-()]/g, '');
  if (compact.length <= 5) return '*****';
  const prefix = compact.startsWith('+') ? compact.slice(0, 3) : '';
  return `${prefix}${'*'.repeat(Math.max(3, compact.length - prefix.length - 2))}${compact.slice(-2)}`;
}

/** jane.doe@example.com -> j*******@example.com */
export function maskEmail(value: string | undefined | null): string {
  if (!value) return '(none)';
  const at = value.lastIndexOf('@');
  if (at < 1) return '***';
  const local = value.slice(0, at);
  return `${local[0]}${'*'.repeat(Math.min(7, Math.max(2, local.length - 1)))}${value.slice(at)}`;
}

/**
 * Remove anything that looks like a phone number (7+ digits in a row, optionally +/spaces) or an
 * e-mail address from free text such as a provider's error message, so it is safe to log.
 */
export function scrubPii(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\+?\d[\d\s-]{6,}\d/g, '[number]');
}
