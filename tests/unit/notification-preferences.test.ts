import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_CATEGORIES,
  buildPreferenceMatrix,
  defaultPreference,
  isCategoryLocked,
  resolveEffectivePreference,
} from '@/modules/notifications/domain/notification-preferences';
import { updateNotificationPreferencesSchema } from '@/modules/notifications/validation/notification-preferences-schema';

const legacyOn = { emailNotifications: true, bookingUpdatesEnabled: true };

describe('defaults', () => {
  it('defaults to push+email on, except OFFER which is off for both', () => {
    for (const c of NOTIFICATION_CATEGORIES) {
      expect(defaultPreference(c)).toEqual(
        c === 'OFFER'
          ? { pushEnabled: false, emailEnabled: false }
          : { pushEnabled: true, emailEnabled: true }
      );
    }
  });

  it('covers exactly the seven categories', () => {
    expect([...NOTIFICATION_CATEGORIES].sort()).toEqual(
      ['BOOKING', 'DISPUTE', 'KYC', 'OFFER', 'PAYMENT', 'SECURITY', 'TRIP'].sort()
    );
  });
});

describe('locked categories', () => {
  it('locks SECURITY for everyone and KYC for drivers only', () => {
    expect(isCategoryLocked('SECURITY', false)).toBe(true);
    expect(isCategoryLocked('SECURITY', true)).toBe(true);
    expect(isCategoryLocked('KYC', true)).toBe(true);
    expect(isCategoryLocked('KYC', false)).toBe(false);
    expect(isCategoryLocked('BOOKING', true)).toBe(false);
  });

  it('keeps locked categories on regardless of stored rows or legacy settings', () => {
    const r = resolveEffectivePreference({
      category: 'SECURITY',
      isDriver: false,
      stored: { pushEnabled: false, emailEnabled: false },
      legacy: { emailNotifications: false, bookingUpdatesEnabled: false },
    });
    expect(r).toMatchObject({ pushEnabled: true, emailEnabled: true, locked: true });
    const kyc = resolveEffectivePreference({
      category: 'KYC',
      isDriver: true,
      stored: { pushEnabled: false, emailEnabled: false },
    });
    expect(kyc).toMatchObject({ pushEnabled: true, emailEnabled: true, locked: true });
  });
});

describe('stored preferences', () => {
  it('uses a stored row and falls back per channel to the default when partially given', () => {
    expect(
      resolveEffectivePreference({
        category: 'BOOKING',
        isDriver: false,
        stored: { pushEnabled: false },
      })
    ).toMatchObject({ pushEnabled: false, emailEnabled: true, locked: false });
    expect(
      resolveEffectivePreference({
        category: 'OFFER',
        isDriver: false,
        stored: { emailEnabled: true },
      })
    ).toMatchObject({ pushEnabled: false, emailEnabled: true });
  });
});

describe('legacy CustomerPreference precedence', () => {
  it('emailNotifications=false turns email off for every non-locked category', () => {
    const legacy = { emailNotifications: false, bookingUpdatesEnabled: true };
    for (const c of NOTIFICATION_CATEGORIES) {
      const r = resolveEffectivePreference({ category: c, isDriver: false, legacy });
      if (r.locked) {
        expect(r.emailEnabled).toBe(true);
      } else {
        expect(r.emailEnabled).toBe(false);
        expect(r.pushEnabled).toBe(c !== 'OFFER');
      }
    }
  });

  it('bookingUpdatesEnabled=false turns push and email off for BOOKING and TRIP only', () => {
    const legacy = { emailNotifications: true, bookingUpdatesEnabled: false };
    for (const c of ['BOOKING', 'TRIP'] as const) {
      expect(resolveEffectivePreference({ category: c, isDriver: false, legacy })).toMatchObject({
        pushEnabled: false,
        emailEnabled: false,
        legacyOff: { push: true, email: true },
      });
    }
    expect(
      resolveEffectivePreference({ category: 'PAYMENT', isDriver: false, legacy })
    ).toMatchObject({ pushEnabled: true, emailEnabled: true });
  });

  it('legacy can only switch channels off, never on', () => {
    const r = resolveEffectivePreference({
      category: 'BOOKING',
      isDriver: false,
      stored: { pushEnabled: false, emailEnabled: false },
      legacy: legacyOn,
    });
    expect(r).toMatchObject({
      pushEnabled: false,
      emailEnabled: false,
      legacyOff: { push: false, email: false },
    });
  });

  it('does not apply legacy settings when the user has no CustomerPreference (drivers)', () => {
    expect(
      resolveEffectivePreference({ category: 'BOOKING', isDriver: true, legacy: null })
    ).toMatchObject({ pushEnabled: true, emailEnabled: true });
  });
});

describe('buildPreferenceMatrix', () => {
  it('returns one entry per category in order with locked flags', () => {
    const m = buildPreferenceMatrix({
      isDriver: true,
      stored: [{ category: 'PAYMENT', pushEnabled: false }],
    });
    expect(m.map((x) => x.category)).toEqual([...NOTIFICATION_CATEGORIES]);
    expect(m.find((x) => x.category === 'PAYMENT')).toMatchObject({
      pushEnabled: false,
      emailEnabled: true,
    });
    expect(m.filter((x) => x.locked).map((x) => x.category)).toEqual(['KYC', 'SECURITY']);
  });
});

describe('update schema', () => {
  it('accepts a partial list of known categories', () => {
    expect(
      updateNotificationPreferencesSchema.safeParse({
        preferences: [
          { category: 'BOOKING', pushEnabled: false },
          { category: 'OFFER', emailEnabled: true },
        ],
      }).success
    ).toBe(true);
  });

  it('rejects unknown categories, unknown keys, empty items, duplicates and empty lists', () => {
    const bad: unknown[] = [
      { preferences: [{ category: 'MARKETING', pushEnabled: true }] },
      { preferences: [{ category: 'BOOKING', pushEnabled: true, smsEnabled: true }] },
      { preferences: [{ category: 'BOOKING' }] },
      {
        preferences: [
          { category: 'BOOKING', pushEnabled: true },
          { category: 'BOOKING', emailEnabled: false },
        ],
      },
      { preferences: [] },
      { preferences: [{ category: 'BOOKING', pushEnabled: 'yes' }] },
      { preferences: [{ category: 'BOOKING', pushEnabled: true }], extra: 1 },
    ];
    for (const b of bad) {
      expect(updateNotificationPreferencesSchema.safeParse(b).success).toBe(false);
    }
  });
});
