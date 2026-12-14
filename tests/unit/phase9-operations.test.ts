import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeNotificationParams } from '@/modules/notifications/domain/notification-rules';
import { assertValidDisputeTransition } from '@/modules/disputes/domain/dispute-rules';
import {
  adminUpdateDisputeSchema,
  createDisputeSchema,
  createReviewSchema,
} from '@/modules/disputes/validation/dispute-schema';
import {
  calculateCouponDiscountPaise,
  normalizeCouponCode,
} from '@/modules/offers/domain/offer-rules';
import { createOfferSchema } from '@/modules/offers/validation/offer-schema';
import { ConflictError } from '@/shared/errors';

describe('Phase 9 operations, notifications, disputes, offers & PWA unit rules', () => {
  it('redacts sensitive OTP/token/secret keys from notification params', () => {
    const clean = sanitizeNotificationParams({
      bookingRef: 'BK-1234',
      otpCode: '482910',
      sessionToken: 'raw-secret',
      passwordHash: 'argon2',
      amountInr: 299,
    });
    expect(clean).toEqual({ bookingRef: 'BK-1234', amountInr: 299 });
  });

  it('enforces dispute status transitions and validation schemas', () => {
    expect(() => assertValidDisputeTransition('OPEN', 'UNDER_REVIEW')).not.toThrow();
    expect(() => assertValidDisputeTransition('RESOLVED', 'OPEN')).toThrow(ConflictError);

    expect(adminUpdateDisputeSchema.safeParse({ status: 'RESOLVED' }).success).toBe(false);
    expect(
      adminUpdateDisputeSchema.safeParse({
        status: 'RESOLVED',
        resolutionNote: 'Confirmed with driver and customer.',
      }).success
    ).toBe(true);

    expect(
      createDisputeSchema.safeParse({
        tripId: 'trp-1',
        category: 'BILLING_ISSUE',
        description: 'Overcharged waiting time on trip.',
      }).success
    ).toBe(true);

    expect(createReviewSchema.safeParse({ tripId: 'trp-1', rating: 6 }).success).toBe(false);
    expect(createReviewSchema.safeParse({ tripId: 'trp-1', rating: 5 }).success).toBe(true);
  });

  it('calculates coupon discounts in integer paise without floating point drift', () => {
    expect(normalizeCouponCode(' welcome_10 ')).toBe('WELCOME_10');

    expect(
      calculateCouponDiscountPaise({
        baseAmountPaise: 59800,
        discountType: 'PERCENTAGE',
        discountValue: 1500, // 15%
        maxDiscountPaise: 5000,
      })
    ).toBe(5000);

    // Gateway minimum 100 paise floor
    expect(
      calculateCouponDiscountPaise({
        baseAmountPaise: 500,
        discountType: 'FIXED_PAISE',
        discountValue: 500,
        maxDiscountPaise: null,
      })
    ).toBe(400);

    expect(
      createOfferSchema.safeParse({
        code: 'DEMO20',
        title: 'Demo 20% Off',
        discountType: 'PERCENTAGE',
        discountValue: 2000,
        minBookingPaise: 10000,
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
      }).success
    ).toBe(true);
  });

  it('enforces PWA service worker security exclusions for APIs, OTPs, and private portals', () => {
    const sw = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8');
    expect(sw).toContain("'/api/'");
    expect(sw).toContain("'/customer'");
    expect(sw).toContain("'/driver'");
    expect(sw).toContain("'/admin'");
    expect(sw).toContain('CLEAR_USER_CACHES');
  });
});
