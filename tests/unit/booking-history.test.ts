import { describe, expect, it } from 'vitest';
import {
  buildBookingHistoryWhere,
  buildBookingTimeline,
  computeTotalPages,
  deriveBookingDisplayStatus,
  isValidYmd,
  istDayStart,
  resolveIstDateRange,
} from '@/modules/booking/domain/booking-history';
import {
  bookingHistoryQuerySchema,
  pickBookingHistoryParams,
} from '@/modules/booking/validation/booking-history-schema';

const NOW = new Date('2026-12-10T06:00:00.000Z');
const USER = 'user_1';

function and(where: ReturnType<typeof buildBookingHistoryWhere>) {
  return (where.AND ?? []) as Array<Record<string, unknown>>;
}

describe('booking history: display status', () => {
  it('maps booking + trip state to a display status', () => {
    expect(deriveBookingDisplayStatus('REQUESTED', null)).toBe('REQUESTED');
    expect(deriveBookingDisplayStatus('ACCEPTED', null)).toBe('ACCEPTED');
    expect(deriveBookingDisplayStatus('ACCEPTED', 'ACCEPTED_PENDING_START')).toBe('ACCEPTED');
    expect(deriveBookingDisplayStatus('ACCEPTED', 'DRIVER_EN_ROUTE')).toBe('IN_PROGRESS');
    expect(deriveBookingDisplayStatus('ACCEPTED', 'DRIVER_ARRIVED')).toBe('IN_PROGRESS');
    expect(deriveBookingDisplayStatus('ACCEPTED', 'TRIP_IN_PROGRESS')).toBe('IN_PROGRESS');
    expect(deriveBookingDisplayStatus('ACCEPTED', 'TRIP_COMPLETED')).toBe('COMPLETED');
    expect(deriveBookingDisplayStatus('REJECTED', null)).toBe('DECLINED');
    expect(deriveBookingDisplayStatus('CANCELLED', null)).toBe('CANCELLED');
    // a cancelled booking stays cancelled even if a trip row exists
    expect(deriveBookingDisplayStatus('CANCELLED', 'ACCEPTED_PENDING_START')).toBe('CANCELLED');
  });
});

describe('booking history: IST date range', () => {
  it('validates calendar dates', () => {
    expect(isValidYmd('2026-02-28')).toBe(true);
    expect(isValidYmd('2026-02-30')).toBe(false);
    expect(isValidYmd('26-02-28')).toBe(false);
    expect(isValidYmd('2026-13-01')).toBe(false);
  });

  it('treats dates as IST days (UTC+05:30), inclusive of the end day', () => {
    expect(istDayStart('2026-12-10').toISOString()).toBe('2026-12-09T18:30:00.000Z');
    const { gte, lt } = resolveIstDateRange('2026-12-10', '2026-12-10');
    expect(gte?.toISOString()).toBe('2026-12-09T18:30:00.000Z');
    expect(lt?.toISOString()).toBe('2026-12-10T18:30:00.000Z');
  });

  it('supports open-ended ranges', () => {
    expect(resolveIstDateRange('2026-12-10', undefined).lt).toBeUndefined();
    expect(resolveIstDateRange(undefined, '2026-12-10').gte).toBeUndefined();
    expect(resolveIstDateRange()).toEqual({ gte: undefined, lt: undefined });
  });

  it('rejects from > to and ranges over 2 years', () => {
    expect(() => resolveIstDateRange('2026-12-11', '2026-12-10')).toThrow();
    expect(() => resolveIstDateRange('2024-01-01', '2026-12-31')).toThrow();
    expect(() => resolveIstDateRange('2025-01-01', '2026-12-31')).not.toThrow();
    expect(() => resolveIstDateRange('nope', undefined)).toThrow();
  });
});

describe('booking history: where builder', () => {
  it('always scopes to the customer', () => {
    const w = and(buildBookingHistoryWhere(USER, { status: 'ALL' }, NOW));
    expect(w).toEqual([{ customerUserId: USER }]);
  });

  it('UPCOMING = requested/accepted, in the future, trip not started', () => {
    const w = and(buildBookingHistoryWhere(USER, { status: 'UPCOMING' }, NOW));
    expect(w[1]).toMatchObject({
      status: { in: ['REQUESTED', 'ACCEPTED'] },
      scheduledStartAt: { gt: NOW },
    });
    expect(JSON.stringify(w[1])).toContain('ACCEPTED_PENDING_START');
  });

  it('IN_PROGRESS, COMPLETED, CANCELLED, DECLINED groups', () => {
    expect(and(buildBookingHistoryWhere(USER, { status: 'IN_PROGRESS' }, NOW))[1]).toMatchObject({
      status: 'ACCEPTED',
      trip: { is: { status: { in: ['DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'TRIP_IN_PROGRESS'] } } },
    });
    expect(and(buildBookingHistoryWhere(USER, { status: 'COMPLETED' }, NOW))[1]).toMatchObject({
      status: 'ACCEPTED',
      trip: { is: { status: 'TRIP_COMPLETED' } },
    });
    expect(and(buildBookingHistoryWhere(USER, { status: 'CANCELLED' }, NOW))[1]).toEqual({
      status: 'CANCELLED',
    });
    expect(and(buildBookingHistoryWhere(USER, { status: 'DECLINED' }, NOW))[1]).toEqual({
      status: 'REJECTED',
    });
  });

  it('adds date range on scheduledStartAt and search on ref + driver names', () => {
    const w = and(
      buildBookingHistoryWhere(
        USER,
        { status: 'ALL', from: '2026-12-01', to: '2026-12-31', q: ' DS-12 ' },
        NOW
      )
    );
    expect(w).toHaveLength(3);
    expect(w[1]).toHaveProperty('scheduledStartAt.gte');
    expect(w[1]).toHaveProperty('scheduledStartAt.lt');
    const search = JSON.stringify(w[2]);
    expect(search).toContain('bookingRef');
    expect(search).toContain('displayName');
    expect(search).toContain('fullName');
    expect(search).toContain('"DS-12"');
  });

  it('throws on an invalid range instead of silently ignoring it', () => {
    expect(() =>
      buildBookingHistoryWhere(USER, { status: 'ALL', from: '2026-12-31', to: '2026-12-01' }, NOW)
    ).toThrow();
  });
});

describe('booking history: query schema', () => {
  it('applies defaults', () => {
    expect(bookingHistoryQuerySchema.parse({})).toEqual({ status: 'ALL', page: 1 });
  });

  it('accepts valid filters and coerces the page', () => {
    const q = bookingHistoryQuerySchema.parse({
      status: 'COMPLETED',
      from: '2026-01-01',
      to: '2026-06-01',
      q: 'Rajeshwar',
      page: '3',
    });
    expect(q.page).toBe(3);
    expect(q.status).toBe('COMPLETED');
  });

  it('rejects unknown keys, bad status, bad dates, long search, over-2-year range, page 0', () => {
    expect(bookingHistoryQuerySchema.safeParse({ extra: '1' }).success).toBe(false);
    expect(bookingHistoryQuerySchema.safeParse({ status: 'WHATEVER' }).success).toBe(false);
    expect(bookingHistoryQuerySchema.safeParse({ from: '2026-02-30' }).success).toBe(false);
    expect(bookingHistoryQuerySchema.safeParse({ q: 'x'.repeat(61) }).success).toBe(false);
    expect(
      bookingHistoryQuerySchema.safeParse({ from: '2020-01-01', to: '2026-01-01' }).success
    ).toBe(false);
    expect(bookingHistoryQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('pickBookingHistoryParams keeps known keys only and drops empty values', () => {
    const sp = new URLSearchParams('status=CANCELLED&from=&utm=x&q=abc');
    expect(pickBookingHistoryParams(sp)).toEqual({ status: 'CANCELLED', q: 'abc' });
    expect(pickBookingHistoryParams({ page: ['2', '3'], to: '' })).toEqual({ page: '2' });
  });
});

describe('booking history: pagination maths + timeline', () => {
  it('computes total pages (min 1)', () => {
    expect(computeTotalPages(0, 10)).toBe(1);
    expect(computeTotalPages(10, 10)).toBe(1);
    expect(computeTotalPages(11, 10)).toBe(2);
  });

  const t0 = new Date('2026-12-01T05:00:00Z');
  const t1 = new Date('2026-12-01T06:00:00Z');
  const t2 = new Date('2026-12-02T06:00:00Z');
  const base = {
    status: 'ACCEPTED' as const,
    createdAt: t0,
    respondedAt: t1,
    cancelledAt: null,
    updatedAt: t2,
    rejectionReason: null,
    cancellationReason: null,
  };

  it('reconstructs transitions from booking timestamps when there are no audit rows', () => {
    const tl = buildBookingTimeline({
      booking: base,
      hasTrip: true,
      auditEvents: [],
      tripEvents: [
        { id: 'e1', eventType: 'TRIP_CREATED', outcome: 'SUCCESS', createdAt: t1 },
        { id: 'e2', eventType: 'START_OTP_REQUESTED', outcome: 'SUCCESS', createdAt: t2 },
        { id: 'e3', eventType: 'START_OTP_VERIFICATION_FAILED', outcome: 'FAILURE', createdAt: t2 },
        { id: 'e4', eventType: 'TRIP_STARTED', outcome: 'SUCCESS', createdAt: t2 },
      ],
      prepayment: null,
    });
    expect(tl.map((e) => e.code)).toEqual([
      'BOOKING_REQUESTED',
      'BOOKING_ACCEPTED',
      'TRIP_CREATED',
      'TRIP_STARTED',
    ]);
  });

  it('prefers audit events and does not duplicate a transition', () => {
    const tl = buildBookingTimeline({
      booking: {
        ...base,
        status: 'CANCELLED',
        cancelledAt: t2,
        cancellationReason: 'Plans changed',
      },
      hasTrip: false,
      auditEvents: [
        { id: 'a1', toStatus: 'REQUESTED', reason: null, createdAt: t0 },
        { id: 'a2', toStatus: 'CANCELLED', reason: 'Cancelled by customer', createdAt: t2 },
      ],
      tripEvents: [],
      prepayment: { capturedAt: t0, refundedAt: t2 },
    });
    expect(tl.map((e) => e.code)).toEqual([
      'BOOKING_REQUESTED',
      'PREPAYMENT_PAID',
      'BOOKING_CANCELLED',
      'PREPAYMENT_REFUNDED',
    ]);
    expect(tl.find((e) => e.code === 'BOOKING_CANCELLED')?.reason).toBe('Cancelled by customer');
  });

  it('shows a declined booking with its reason', () => {
    const tl = buildBookingTimeline({
      booking: { ...base, status: 'REJECTED', rejectionReason: 'Not available' },
      hasTrip: false,
      auditEvents: [],
      tripEvents: [],
      prepayment: null,
    });
    expect(tl.map((e) => e.code)).toEqual(['BOOKING_REQUESTED', 'BOOKING_DECLINED']);
    expect(tl[1]?.reason).toBe('Not available');
  });
});
