import { describe, expect, it } from 'vitest';
import {
  assertValidBookingTransition,
  isBookingExclusionError,
  validateBookingSchedule,
} from '@/modules/booking/domain/booking-rules';
import { createBookingSchema } from '@/modules/booking/validation/booking-schema';
import { doWindowsOverlap, validateAvailabilityWindow } from '@/modules/driver/domain/availability';
import { isDriverEligibleForDiscovery } from '@/modules/driver/domain/driver-eligibility';
import { ConflictError, ValidationError } from '@/shared/errors';

describe('driver eligibility & availability unit rules', () => {
  it('requires ACTIVE account, non-suspended onboarding, and explicit eligibility + visibility', () => {
    expect(
      isDriverEligibleForDiscovery({
        accountStatus: 'ACTIVE',
        onboardingStatus: 'REGISTERED',
        isOperationallyEligible: false,
        isPublicVisible: true,
      })
    ).toBe(false);

    expect(
      isDriverEligibleForDiscovery({
        accountStatus: 'ACTIVE',
        onboardingStatus: 'APPROVED',
        isOperationallyEligible: true,
        isPublicVisible: true,
      })
    ).toBe(true);
  });

  it('validates availability windows and detects overlaps', () => {
    const start = new Date('2026-12-01T10:00:00.000Z');
    const end = new Date('2026-12-01T18:00:00.000Z');
    expect(() => validateAvailabilityWindow(start, end)).not.toThrow();
    expect(() => validateAvailabilityWindow(end, start)).toThrow(ValidationError);

    expect(
      doWindowsOverlap(
        new Date('2026-12-01T10:00:00Z'),
        new Date('2026-12-01T14:00:00Z'),
        new Date('2026-12-01T13:00:00Z'),
        new Date('2026-12-01T16:00:00Z')
      )
    ).toBe(true);
  });
});

describe('booking state machine & validation unit rules', () => {
  it('enforces valid Phase 4 booking transitions', () => {
    expect(() => assertValidBookingTransition('REQUESTED', 'ACCEPTED')).not.toThrow();
    expect(() => assertValidBookingTransition('REQUESTED', 'REJECTED')).not.toThrow();
    expect(() => assertValidBookingTransition('ACCEPTED', 'CANCELLED')).not.toThrow();
    expect(() => assertValidBookingTransition('REJECTED', 'ACCEPTED')).toThrow(ConflictError);
    expect(() => assertValidBookingTransition('CANCELLED', 'ACCEPTED')).toThrow(ConflictError);
  });

  it('validates future booking schedule & outstation destination requirement', () => {
    const past = new Date(Date.now() - 60_000);
    expect(() => validateBookingSchedule(past, 2)).toThrow(ValidationError);

    const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    expect(
      createBookingSchema.safeParse({
        driverProfileId: 'drv_1',
        bookingType: 'OUTSTATION',
        pickupAddressText: '12 MG Road',
        pickupCity: 'Jabalpur',
        scheduledStartAt: future,
        durationHours: 12,
        idempotencyKey: 'idem-key-123456',
      }).success
    ).toBe(false);

    expect(
      createBookingSchema.safeParse({
        driverProfileId: 'drv_1',
        bookingType: 'HOURLY',
        pickupAddressText: '12 MG Road',
        pickupCity: 'Jabalpur',
        scheduledStartAt: future,
        durationHours: 4,
        idempotencyKey: 'idem-key-123456',
        status: 'ACCEPTED', // mass-assignment attempt
      }).success
    ).toBe(false);
  });

  it('detects PostgreSQL 23P01 exclusion violations without misclassifying other DB errors', () => {
    expect(
      isBookingExclusionError({
        code: 'P2039',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23P01',
              message:
                'conflicting key value violates exclusion constraint "Booking_no_overlapping_active_driver_slot"',
            },
          },
        },
      })
    ).toBe(true);

    expect(isBookingExclusionError(new Error('Database error. Code: 23P01.'))).toBe(true);

    expect(isBookingExclusionError(new Error('Connection terminated unexpectedly'))).toBe(false);
    expect(isBookingExclusionError({ code: 'P2002' })).toBe(false);
  });
});
