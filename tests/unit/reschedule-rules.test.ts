import { describe, expect, it } from 'vitest';
import {
  RESCHEDULE_MAX_APPROVED,
  RESCHEDULE_MIN_LEAD_MS,
  assertRescheduleAllowed,
  computeNewEnd,
  findRescheduleViolation,
  isRescheduleExpired,
  type RescheduleCheckInput,
} from '@/modules/booking/domain/reschedule-rules';
import {
  createRescheduleSchema,
  respondRescheduleSchema,
} from '@/modules/booking/validation/reschedule-schema';
import { ConflictError, ValidationError } from '@/shared/errors';

const H = 60 * 60 * 1000;
const now = new Date('2030-01-10T06:00:00.000Z');
const at = (hoursFromNow: number) => new Date(now.getTime() + hoursFromNow * H);

function input(over: Partial<RescheduleCheckInput> = {}): RescheduleCheckInput {
  return {
    bookingStatus: 'ACCEPTED',
    tripStatus: 'ACCEPTED_PENDING_START',
    currentStartAt: at(30),
    durationHours: 3,
    approvedCount: 0,
    newStartAt: at(48),
    now,
    windows: [{ startAt: at(1), endAt: at(200), status: 'AVAILABLE' }],
    otherBookings: [],
    ...over,
  };
}

describe('reschedule rules', () => {
  it('allows a valid move and keeps the duration', () => {
    expect(findRescheduleViolation(input())).toBeNull();
    expect(computeNewEnd(at(48), 3).getTime()).toBe(at(51).getTime());
  });

  it.each(['CANCELLED', 'REJECTED'] as const)('rejects a %s booking', (bookingStatus) => {
    expect(findRescheduleViolation(input({ bookingStatus }))?.code).toBe(
      'BOOKING_NOT_RESCHEDULABLE'
    );
    expect(() => assertRescheduleAllowed(input({ bookingStatus }))).toThrow(ConflictError);
  });

  it.each(['DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'TRIP_IN_PROGRESS', 'TRIP_COMPLETED'] as const)(
    'rejects when the trip is %s',
    (tripStatus) => {
      expect(findRescheduleViolation(input({ tripStatus }))?.code).toBe('TRIP_STARTED');
    }
  );

  it('enforces the 2 hour lead time with an exact boundary', () => {
    expect(RESCHEDULE_MIN_LEAD_MS).toBe(2 * H);
    const justUnder = new Date(at(2).getTime() - 1);
    const windows = [{ startAt: at(1), endAt: at(200), status: 'AVAILABLE' as const }];
    expect(findRescheduleViolation(input({ newStartAt: justUnder, windows }))?.code).toBe(
      'TOO_SOON'
    );
    expect(findRescheduleViolation(input({ newStartAt: at(2), windows }))).toBeNull();
    expect(() => assertRescheduleAllowed(input({ newStartAt: at(1), windows }))).toThrow(
      ValidationError
    );
  });

  it('rejects the same start and an invalid date', () => {
    expect(findRescheduleViolation(input({ newStartAt: at(30) }))?.code).toBe('SAME_START');
    expect(findRescheduleViolation(input({ newStartAt: new Date('x') }))?.code).toBe(
      'INVALID_START'
    );
  });

  it('allows up to the maximum approved reschedules, not beyond', () => {
    expect(RESCHEDULE_MAX_APPROVED).toBe(2);
    expect(findRescheduleViolation(input({ approvedCount: 1 }))).toBeNull();
    expect(findRescheduleViolation(input({ approvedCount: 2 }))?.code).toBe('MAX_RESCHEDULES');
  });

  it('requires one AVAILABLE window to cover the whole new slot (end inclusive)', () => {
    expect(
      findRescheduleViolation(
        input({ windows: [{ startAt: at(48), endAt: at(51), status: 'AVAILABLE' }] })
      )
    ).toBeNull();
    expect(
      findRescheduleViolation(
        input({ windows: [{ startAt: at(48), endAt: at(50), status: 'AVAILABLE' }] })
      )?.code
    ).toBe('OUTSIDE_AVAILABILITY');
    expect(findRescheduleViolation(input({ windows: [] }))?.code).toBe('OUTSIDE_AVAILABILITY');
  });

  it('rejects an overlapping UNAVAILABLE block but not an adjacent one', () => {
    const avail = { startAt: at(1), endAt: at(200), status: 'AVAILABLE' as const };
    expect(
      findRescheduleViolation(
        input({ windows: [avail, { startAt: at(50), endAt: at(60), status: 'UNAVAILABLE' }] })
      )?.code
    ).toBe('DRIVER_UNAVAILABLE');
    expect(
      findRescheduleViolation(
        input({ windows: [avail, { startAt: at(51), endAt: at(60), status: 'UNAVAILABLE' }] })
      )
    ).toBeNull();
  });

  it('rejects overlap with another booking but allows back-to-back', () => {
    expect(
      findRescheduleViolation(input({ otherBookings: [{ startAt: at(49), endAt: at(52) }] }))?.code
    ).toBe('DRIVER_BOOKED');
    expect(
      findRescheduleViolation(input({ otherBookings: [{ startAt: at(51), endAt: at(54) }] }))
    ).toBeNull();
  });

  it('expires a request whose new start has passed', () => {
    expect(isRescheduleExpired(at(-1), now)).toBe(true);
    expect(isRescheduleExpired(now, now)).toBe(true);
    expect(isRescheduleExpired(at(1), now)).toBe(false);
  });
});

describe('reschedule schemas', () => {
  it('accepts a valid create payload and trims the reason', () => {
    const r = createRescheduleSchema.parse({
      newStartAt: '2030-02-01T10:00:00.000Z',
      reason: '  Flight moved  ',
    });
    expect(r.reason).toBe('Flight moved');
    expect(
      createRescheduleSchema.parse({ newStartAt: '2030-02-01T10:00:00.000Z', reason: '   ' }).reason
    ).toBeUndefined();
  });

  it('rejects bad dates, long reasons and unknown fields', () => {
    expect(createRescheduleSchema.safeParse({ newStartAt: 'tomorrow' }).success).toBe(false);
    expect(
      createRescheduleSchema.safeParse({
        newStartAt: '2030-02-01T10:00:00.000Z',
        reason: 'x'.repeat(201),
      }).success
    ).toBe(false);
    expect(
      createRescheduleSchema.safeParse({
        newStartAt: '2030-02-01T10:00:00.000Z',
        status: 'APPROVED',
      }).success
    ).toBe(false);
  });

  it('validates the driver response', () => {
    expect(respondRescheduleSchema.safeParse({ decision: 'APPROVE' }).success).toBe(true);
    expect(respondRescheduleSchema.safeParse({ decision: 'REJECT', note: 'busy' }).success).toBe(
      true
    );
    expect(respondRescheduleSchema.safeParse({ decision: 'MAYBE' }).success).toBe(false);
    expect(
      respondRescheduleSchema.safeParse({ decision: 'REJECT', note: 'x'.repeat(201) }).success
    ).toBe(false);
    expect(respondRescheduleSchema.safeParse({ decision: 'APPROVE', extra: 1 }).success).toBe(
      false
    );
  });
});
