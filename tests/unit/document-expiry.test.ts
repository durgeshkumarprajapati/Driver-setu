import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyExpiry,
  daysUntilExpiry,
  endOfDayIst,
  formatExpiryDate,
  isCoreExpiryType,
  isExpiryRequired,
  istDateKey,
  parseExpiryDate,
} from '@/modules/driver/domain/document-expiry';
import { reviewKycSchema } from '@/modules/administration/validation/admin-schema';
import { submitKycDocumentSchema } from '@/modules/driver/validation/kyc-schema';

// 2026-12-10 15:30 IST
const NOW = new Date('2026-12-10T10:00:00.000Z');
const expiry = (key: string) => endOfDayIst(key)!;

describe('IST day helpers', () => {
  it('computes the IST calendar date, which can differ from the UTC date', () => {
    expect(istDateKey(new Date('2026-12-10T18:29:59.999Z'))).toBe('2026-12-10');
    expect(istDateKey(new Date('2026-12-10T18:30:00.000Z'))).toBe('2026-12-11');
  });

  it('stores an expiry date as the end of that day in IST', () => {
    expect(endOfDayIst('2027-03-05')!.toISOString()).toBe('2027-03-05T18:29:59.999Z');
    expect(endOfDayIst('2027-02-30')).toBeNull();
    expect(endOfDayIst('05/03/2027')).toBeNull();
  });

  it('counts whole IST calendar days', () => {
    expect(daysUntilExpiry(expiry('2026-12-10'), NOW)).toBe(0);
    expect(daysUntilExpiry(expiry('2026-12-11'), NOW)).toBe(1);
    expect(daysUntilExpiry(expiry('2026-12-09'), NOW)).toBe(-1);
  });

  it('formats a human date in IST', () => {
    expect(formatExpiryDate(expiry('2027-03-05'))).toBe('05 Mar 2027');
  });
});

describe('classifyExpiry', () => {
  it('is NONE when no expiry is tracked', () => {
    expect(classifyExpiry(null, NOW)).toBe('NONE');
    expect(classifyExpiry(undefined, NOW)).toBe('NONE');
  });

  it('is EXPIRING_SOON on exactly 30 days and VALID on 31', () => {
    expect(classifyExpiry(expiry('2027-01-09'), NOW)).toBe('EXPIRING_SOON'); // 30 days
    expect(classifyExpiry(expiry('2027-01-10'), NOW)).toBe('VALID'); // 31 days
  });

  it('is EXPIRING_SOON (not expired) for the whole of the expiry day, EXPIRED right after', () => {
    expect(classifyExpiry(expiry('2026-12-10'), NOW)).toBe('EXPIRING_SOON');
    // 23:59 IST on the expiry day: still valid
    expect(classifyExpiry(expiry('2026-12-10'), new Date('2026-12-10T18:29:00.000Z'))).toBe(
      'EXPIRING_SOON'
    );
    // 00:00 IST the next day (UTC date is still the 10th): expired
    expect(classifyExpiry(expiry('2026-12-10'), new Date('2026-12-10T18:30:00.000Z'))).toBe(
      'EXPIRED'
    );
  });

  it('is EXPIRED for past dates and exactly at the instant', () => {
    expect(classifyExpiry(expiry('2026-12-01'), NOW)).toBe('EXPIRED');
    const at = expiry('2026-12-10');
    expect(classifyExpiry(at, at)).toBe('EXPIRED');
    expect(classifyExpiry(at, new Date(at.getTime() - 1))).toBe('EXPIRING_SOON');
  });
});

describe('parseExpiryDate', () => {
  it('accepts today, a normal future date and exactly 20 years ahead', () => {
    expect(parseExpiryDate('2026-12-10', NOW).ok).toBe(true);
    expect(parseExpiryDate('2030-06-01', NOW).ok).toBe(true);
    expect(parseExpiryDate('2046-12-10', NOW).ok).toBe(true);
  });

  it('rejects yesterday (IST), > 20 years ahead and malformed dates', () => {
    expect(parseExpiryDate('2026-12-09', NOW)).toEqual({ ok: false, issue: 'IN_PAST' });
    expect(parseExpiryDate('2046-12-11', NOW)).toEqual({ ok: false, issue: 'TOO_FAR' });
    expect(parseExpiryDate('2026-13-01', NOW)).toEqual({ ok: false, issue: 'INVALID' });
    expect(parseExpiryDate('tomorrow', NOW)).toEqual({ ok: false, issue: 'INVALID' });
  });

  it('uses the IST date for "today" (00:30 IST on the 11th is already the 11th)', () => {
    const justAfterMidnightIst = new Date('2026-12-10T19:00:00.000Z');
    expect(parseExpiryDate('2026-12-10', justAfterMidnightIst)).toEqual({
      ok: false,
      issue: 'IN_PAST',
    });
    expect(parseExpiryDate('2026-12-11', justAfterMidnightIst).ok).toBe(true);
  });

  it('returns the end-of-day IST instant', () => {
    const r = parseExpiryDate('2027-01-15', NOW);
    expect(r.ok && r.expiresAt.toISOString()).toBe('2027-01-15T18:29:59.999Z');
  });
});

describe('document type rules', () => {
  it('requires expiry only for a driving licence', () => {
    expect(isExpiryRequired('DRIVING_LICENSE')).toBe(true);
    expect(isExpiryRequired('IDENTITY_PROOF')).toBe(false);
    expect(isExpiryRequired('ADDRESS_PROOF')).toBe(false);
  });

  it('treats licence and identity proof as core', () => {
    expect(isCoreExpiryType('DRIVING_LICENSE')).toBe(true);
    expect(isCoreExpiryType('IDENTITY_PROOF')).toBe(true);
    expect(isCoreExpiryType('POLICE_CLEARANCE')).toBe(false);
  });
});

describe('KYC upload schema expiry', () => {
  afterEach(() => vi.useRealTimers());
  const base = {
    documentNumber: 'MH1420200012345',
  } as const;

  it('requires expiresAt for a driving licence', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    expect(
      submitKycDocumentSchema.safeParse({ ...base, documentType: 'DRIVING_LICENSE' }).success
    ).toBe(false);
    expect(
      submitKycDocumentSchema.safeParse({
        ...base,
        documentType: 'DRIVING_LICENSE',
        expiresAt: '2028-01-01',
      }).success
    ).toBe(true);
  });

  it('keeps expiresAt optional for other documents but still validates it when given', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    expect(
      submitKycDocumentSchema.safeParse({ ...base, documentType: 'IDENTITY_PROOF' }).success
    ).toBe(true);
    for (const bad of ['2026-12-09', '2050-01-01', 'soon', '']) {
      expect(
        submitKycDocumentSchema.safeParse({
          ...base,
          documentType: 'IDENTITY_PROOF',
          expiresAt: bad,
        }).success
      ).toBe(false);
    }
  });

  it('stays strict about unknown keys', () => {
    expect(
      submitKycDocumentSchema.safeParse({
        ...base,
        documentType: 'IDENTITY_PROOF',
        status: 'APPROVED',
      }).success
    ).toBe(false);
  });
});

describe('admin review schema expiry correction', () => {
  afterEach(() => vi.useRealTimers());

  it('accepts a valid corrected date and rejects past/invalid ones', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    expect(
      reviewKycSchema.safeParse({ decision: 'APPROVED', expiresAt: '2029-05-05' }).success
    ).toBe(true);
    expect(
      reviewKycSchema.safeParse({ decision: 'APPROVED', expiresAt: '2026-01-01' }).success
    ).toBe(false);
    expect(
      reviewKycSchema.safeParse({ decision: 'APPROVED', expiresAt: '2060-01-01' }).success
    ).toBe(false);
    expect(reviewKycSchema.safeParse({ decision: 'APPROVED' }).success).toBe(true);
  });
});
