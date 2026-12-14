import { ValidationError } from '@/shared/errors';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Normalizes an Indian mobile number to E.164 (+91XXXXXXXXXX).
 * Throws ValidationError if invalid.
 */
export function normalizeIndianMobile(raw: string): string {
  const digits = raw.replace(/[\s\-()]/g, '');
  let national = digits;

  if (digits.startsWith('+91')) {
    national = digits.slice(3);
  } else if (digits.startsWith('91') && digits.length === 12) {
    national = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    national = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(national)) {
    throw new ValidationError('Invalid Indian mobile number (+91XXXXXXXXXX required)');
  }

  return `+91${national}`;
}

export function isSafeRelativeRedirect(target: string | null | undefined): target is string {
  if (!target) return false;
  if (!target.startsWith('/')) return false;
  if (target.startsWith('//') || target.startsWith('/\\')) return false;
  return true;
}
