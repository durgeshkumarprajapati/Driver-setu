import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  computeFeePaise,
  computeUnansweredExpiryAt,
  DEFAULT_BOOKING_POLICY,
  driverCancelEarnsStrike,
  evaluateCustomerCancel,
  evaluateCustomerNoShowReport,
  evaluateDriverNoShowReport,
  freeCancelDeadline,
  isInsideFreeCancelWindow,
  POLICY_BOUNDS,
  resolveCommissionSnapshot,
  sanitizePolicyValue,
  splitFee,
} from '@/modules/booking/domain/booking-policy';
import {
  noShowReportSchema,
  reverseNoShowSchema,
  updateBookingPolicySchema,
} from '@/modules/booking/validation/booking-policy-schema';
import { RazorpayProvider } from '@/modules/payment/infrastructure/providers/payment-provider';

const H = 3_600_000;
const M = 60_000;
const start = new Date('2026-12-20T10:00:00.000Z');
const settings = { freeCancelHoursBeforeStart: 2, lateCancelFeePercent: 20 };

describe('fee maths', () => {
  it('floors fee = floor(prepaid * percent / 100)', () => {
    expect(computeFeePaise(60000, 20)).toBe(12000);
    expect(computeFeePaise(12345, 20)).toBe(2469); // 2469.0
    expect(computeFeePaise(12347, 20)).toBe(2469); // 2469.4 -> floor
    expect(computeFeePaise(12349, 20)).toBe(2469); // 2469.8 -> floor, never rounds up
    expect(computeFeePaise(4, 20)).toBe(0);
    expect(computeFeePaise(5, 20)).toBe(1);
    expect(computeFeePaise(1, 50)).toBe(0);
    expect(computeFeePaise(1, 0)).toBe(0);
  });
  it('is never negative or above the prepaid amount, and refund + fee == prepaid', () => {
    expect(computeFeePaise(0, 20)).toBe(0);
    expect(computeFeePaise(-5, 20)).toBe(0);
    expect(computeFeePaise(1000, 150)).toBe(1000);
    for (const amount of [1, 7, 99, 12345, 29900, 59800, 1_000_001]) {
      for (const pct of [0, 1, 20, 33, 50]) {
        const fee = computeFeePaise(amount, pct);
        expect(fee).toBeGreaterThanOrEqual(0);
        expect(amount - fee).toBeGreaterThan(0);
        expect(Number.isInteger(fee)).toBe(true);
      }
    }
  });
  it('splits the fee into commission (floored) and driver net with no paise lost', () => {
    expect(splitFee(12000, 1500)).toEqual({ commissionPaise: 1800, driverNetPaise: 10200 });
    expect(splitFee(2469, 1500)).toEqual({ commissionPaise: 370, driverNetPaise: 2099 }); // 370.35
    expect(splitFee(1, 1500)).toEqual({ commissionPaise: 0, driverNetPaise: 1 });
    const s = splitFee(777, 5000);
    expect(s.commissionPaise + s.driverNetPaise).toBe(777);
  });
  it('picks the commission like the earnings ledger', () => {
    expect(resolveCommissionSnapshot(null, null)).toMatchObject({ bps: 1500, isDemoDerived: true });
    expect(resolveCommissionSnapshot({ basisPoints: 1000 }, null).bps).toBe(1000);
    expect(resolveCommissionSnapshot({ basisPoints: 9999 }, null).bps).toBe(1500);
    expect(
      resolveCommissionSnapshot({ basisPoints: 1000 }, { approved: false, basisPoints: 500 }).bps
    ).toBe(1000);
    expect(
      resolveCommissionSnapshot({ basisPoints: 1000 }, { approved: true, basisPoints: 500 })
    ).toMatchObject({
      bps: 500,
      isDemoDerived: false,
    });
  });
});

describe('free-cancel window boundary', () => {
  it('is free exactly at start - 2h and fee-bearing one millisecond later', () => {
    const deadline = freeCancelDeadline(start, 2);
    expect(deadline.getTime()).toBe(start.getTime() - 2 * H);
    expect(isInsideFreeCancelWindow(start, deadline, 2)).toBe(true);
    expect(isInsideFreeCancelWindow(start, new Date(deadline.getTime() - 1), 2)).toBe(true);
    expect(isInsideFreeCancelWindow(start, new Date(deadline.getTime() + 1), 2)).toBe(false);
  });
  it('honours a 0-hour window (free until the start instant)', () => {
    expect(isInsideFreeCancelWindow(start, start, 0)).toBe(true);
    expect(isInsideFreeCancelWindow(start, new Date(start.getTime() + 1), 0)).toBe(false);
  });
});

describe('evaluateCustomerCancel', () => {
  const base = { tripStatus: null, scheduledStartAt: start, settings } as const;

  it('REQUESTED is always free with a full refund of whatever is held', () => {
    const now = new Date(start.getTime() - 10 * M);
    expect(
      evaluateCustomerCancel({ ...base, status: 'REQUESTED', prepaidPaise: 60000, now })
    ).toMatchObject({
      allowed: true,
      free: true,
      late: false,
      feePaise: 0,
      refundPaise: 60000,
      reasonCode: 'FREE_NOT_ACCEPTED',
    });
  });
  it('ACCEPTED before the deadline is free (boundary inclusive)', () => {
    const now = new Date(start.getTime() - 2 * H);
    expect(
      evaluateCustomerCancel({ ...base, status: 'ACCEPTED', prepaidPaise: 60000, now })
    ).toMatchObject({
      free: true,
      late: false,
      feePaise: 0,
      refundPaise: 60000,
      reasonCode: 'FREE_WINDOW',
    });
  });
  it('ACCEPTED inside the window with a prepayment keeps the fee and refunds the rest', () => {
    const now = new Date(start.getTime() - 2 * H + 1);
    const ev = evaluateCustomerCancel({ ...base, status: 'ACCEPTED', prepaidPaise: 60001, now });
    expect(ev).toMatchObject({ allowed: true, free: false, late: true, reasonCode: 'LATE_FEE' });
    expect(ev.feePaise).toBe(12000); // floor(60001 * 0.2) = 12000
    expect(ev.refundPaise).toBe(48001);
    expect(ev.feePaise + ev.refundPaise).toBe(60001);
  });
  it('cash / unpaid accepted bookings never carry a fee but are still "late"', () => {
    const now = new Date(start.getTime() - 30 * M);
    expect(
      evaluateCustomerCancel({ ...base, status: 'ACCEPTED', prepaidPaise: null, now })
    ).toMatchObject({
      allowed: true,
      free: true,
      late: true,
      feePaise: 0,
      refundPaise: 0,
      reasonCode: 'LATE_NO_FEE',
    });
  });
  it('a 0% fee is free', () => {
    const now = new Date(start.getTime() - 30 * M);
    const ev = evaluateCustomerCancel({
      ...base,
      status: 'ACCEPTED',
      prepaidPaise: 60000,
      now,
      settings: { ...settings, lateCancelFeePercent: 0 },
    });
    expect(ev).toMatchObject({
      free: true,
      feePaise: 0,
      refundPaise: 60000,
      reasonCode: 'LATE_NO_FEE',
    });
  });
  it('blocks started trips, closed bookings and accepted bookings after the start', () => {
    const now = new Date(start.getTime() - 30 * M);
    expect(
      evaluateCustomerCancel({
        ...base,
        status: 'ACCEPTED',
        tripStatus: 'TRIP_IN_PROGRESS',
        prepaidPaise: 1,
        now,
      })
    ).toMatchObject({ allowed: false, reasonCode: 'TRIP_STARTED' });
    expect(
      evaluateCustomerCancel({
        ...base,
        status: 'ACCEPTED',
        tripStatus: 'TRIP_COMPLETED',
        prepaidPaise: 1,
        now,
      })
    ).toMatchObject({ allowed: false, reasonCode: 'TRIP_STARTED' });
    for (const status of ['CANCELLED', 'REJECTED'] as const) {
      expect(evaluateCustomerCancel({ ...base, status, prepaidPaise: null, now })).toMatchObject({
        allowed: false,
        reasonCode: 'NOT_CANCELLABLE',
      });
    }
    expect(
      evaluateCustomerCancel({ ...base, status: 'ACCEPTED', prepaidPaise: 1, now: start })
    ).toMatchObject({ allowed: false, reasonCode: 'AFTER_START' });
  });
});

describe('driver cancel strike', () => {
  it('earns a strike only inside the free window', () => {
    expect(driverCancelEarnsStrike(start, new Date(start.getTime() - 2 * H), 2)).toBe(false);
    expect(driverCancelEarnsStrike(start, new Date(start.getTime() - 2 * H + 1), 2)).toBe(true);
    expect(driverCancelEarnsStrike(start, new Date(start.getTime() - 24 * H), 2)).toBe(false);
  });
});

describe('no-show eligibility', () => {
  const arrived = new Date('2026-12-20T10:05:00.000Z');
  it('driver -> customer no-show needs ARRIVED and waitMinutes after arrivedAt', () => {
    const args = {
      bookingStatus: 'ACCEPTED',
      tripStatus: 'DRIVER_ARRIVED',
      arrivedAt: arrived,
      waitMinutes: 20,
    } as const;
    const early = evaluateCustomerNoShowReport({
      ...args,
      now: new Date(arrived.getTime() + 19 * M + 30_000),
    });
    expect(early).toMatchObject({
      allowed: false,
      reasonCode: 'WAIT_NOT_ELAPSED',
      remainingMinutes: 1,
    });
    expect(
      evaluateCustomerNoShowReport({ ...args, now: new Date(arrived.getTime() + 20 * M - 1) })
    ).toMatchObject({
      allowed: false,
      remainingMinutes: 1,
    });
    expect(
      evaluateCustomerNoShowReport({ ...args, now: new Date(arrived.getTime() + 20 * M) })
    ).toMatchObject({
      allowed: true,
      reasonCode: 'ALLOWED',
      remainingMinutes: 0,
    });
    expect(evaluateCustomerNoShowReport({ ...args, now: arrived }).remainingMinutes).toBe(20);
  });
  it('driver -> customer no-show is refused unless really arrived', () => {
    const now = new Date(arrived.getTime() + 60 * M);
    for (const tripStatus of [
      'ACCEPTED_PENDING_START',
      'DRIVER_EN_ROUTE',
      'TRIP_IN_PROGRESS',
      null,
    ] as const) {
      expect(
        evaluateCustomerNoShowReport({
          bookingStatus: 'ACCEPTED',
          tripStatus,
          arrivedAt: arrived,
          now,
          waitMinutes: 20,
        }).reasonCode
      ).toBe('NOT_ARRIVED');
    }
    expect(
      evaluateCustomerNoShowReport({
        bookingStatus: 'ACCEPTED',
        tripStatus: 'DRIVER_ARRIVED',
        arrivedAt: null,
        now,
        waitMinutes: 20,
      }).reasonCode
    ).toBe('NOT_ARRIVED');
    expect(
      evaluateCustomerNoShowReport({
        bookingStatus: 'REQUESTED',
        tripStatus: 'DRIVER_ARRIVED',
        arrivedAt: arrived,
        now,
        waitMinutes: 20,
      }).reasonCode
    ).toBe('NOT_ACCEPTED');
  });
  it('customer -> driver no-show needs start + wait and no arrival', () => {
    const args = {
      bookingStatus: 'ACCEPTED',
      tripStatus: 'DRIVER_EN_ROUTE',
      scheduledStartAt: start,
      waitMinutes: 20,
    } as const;
    expect(
      evaluateDriverNoShowReport({ ...args, now: new Date(start.getTime() + 20 * M - 1) })
    ).toMatchObject({
      allowed: false,
      reasonCode: 'WAIT_NOT_ELAPSED',
      remainingMinutes: 1,
    });
    expect(
      evaluateDriverNoShowReport({ ...args, now: new Date(start.getTime() + 20 * M) }).allowed
    ).toBe(true);
    expect(
      evaluateDriverNoShowReport({
        ...args,
        tripStatus: null,
        now: new Date(start.getTime() + 21 * M),
      }).allowed
    ).toBe(true);
    for (const tripStatus of ['DRIVER_ARRIVED', 'TRIP_IN_PROGRESS', 'TRIP_COMPLETED'] as const) {
      expect(
        evaluateDriverNoShowReport({ ...args, tripStatus, now: new Date(start.getTime() + 90 * M) })
          .reasonCode
      ).toBe('DRIVER_ARRIVED');
    }
    expect(
      evaluateDriverNoShowReport({
        ...args,
        bookingStatus: 'CANCELLED',
        now: new Date(start.getTime() + 90 * M),
      }).reasonCode
    ).toBe('NOT_ACCEPTED');
  });
});

describe('unanswered request expiry', () => {
  const paidAt = new Date('2026-12-20T06:00:00.000Z');
  it('is the earlier of paidAt + expiry and start - beforeStart', () => {
    // start 10:00: 60 min before = 09:00; paid 06:00 + 120 = 08:00 -> 08:00 wins
    expect(
      computeUnansweredExpiryAt({
        paidAt,
        scheduledStartAt: start,
        expiryMinutes: 120,
        beforeStartMinutes: 60,
      }).toISOString()
    ).toBe('2026-12-20T08:00:00.000Z');
    // paid 08:30 + 120 = 10:30; start - 60 = 09:00 -> 09:00 wins
    expect(
      computeUnansweredExpiryAt({
        paidAt: new Date('2026-12-20T08:30:00.000Z'),
        scheduledStartAt: start,
        expiryMinutes: 120,
        beforeStartMinutes: 60,
      }).toISOString()
    ).toBe('2026-12-20T09:00:00.000Z');
  });
  it('equal moments and a 0-minute before-start margin', () => {
    expect(
      computeUnansweredExpiryAt({
        paidAt: new Date(start.getTime() - 3 * H),
        scheduledStartAt: start,
        expiryMinutes: 120,
        beforeStartMinutes: 60,
      }).getTime()
    ).toBe(start.getTime() - 60 * M);
    expect(
      computeUnansweredExpiryAt({
        paidAt,
        scheduledStartAt: start,
        expiryMinutes: 1440,
        beforeStartMinutes: 0,
      }).toISOString()
    ).toBe('2026-12-20T10:00:00.000Z');
  });
});

describe('settings bounds', () => {
  it('has the documented defaults and bounds', () => {
    expect(DEFAULT_BOOKING_POLICY).toEqual({
      freeCancelHoursBeforeStart: 2,
      lateCancelFeePercent: 20,
      noShowWaitMinutes: 20,
      paidRequestExpiryMinutes: 120,
      paidRequestExpiryBeforeStartMinutes: 60,
    });
    expect(POLICY_BOUNDS.freeCancelHoursBeforeStart).toEqual({ min: 0, max: 72 });
    expect(POLICY_BOUNDS.lateCancelFeePercent).toEqual({ min: 0, max: 50 });
    expect(POLICY_BOUNDS.noShowWaitMinutes).toEqual({ min: 5, max: 120 });
    expect(POLICY_BOUNDS.paidRequestExpiryMinutes).toEqual({ min: 15, max: 1440 });
    expect(POLICY_BOUNDS.paidRequestExpiryBeforeStartMinutes).toEqual({ min: 0, max: 1440 });
  });
  it('accepts values at both edges and rejects outside / non-integer / unknown / empty', () => {
    const ok = (v: unknown) => updateBookingPolicySchema.safeParse(v).success;
    expect(ok({ freeCancelHoursBeforeStart: 0 })).toBe(true);
    expect(ok({ freeCancelHoursBeforeStart: 72 })).toBe(true);
    expect(ok({ freeCancelHoursBeforeStart: 73 })).toBe(false);
    expect(ok({ freeCancelHoursBeforeStart: -1 })).toBe(false);
    expect(ok({ lateCancelFeePercent: 50 })).toBe(true);
    expect(ok({ lateCancelFeePercent: 51 })).toBe(false);
    expect(ok({ lateCancelFeePercent: 2.5 })).toBe(false);
    expect(ok({ noShowWaitMinutes: 5 })).toBe(true);
    expect(ok({ noShowWaitMinutes: 4 })).toBe(false);
    expect(ok({ noShowWaitMinutes: 121 })).toBe(false);
    expect(ok({ paidRequestExpiryMinutes: 15 })).toBe(true);
    expect(ok({ paidRequestExpiryMinutes: 14 })).toBe(false);
    expect(ok({ paidRequestExpiryMinutes: 1441 })).toBe(false);
    expect(ok({ paidRequestExpiryBeforeStartMinutes: 0 })).toBe(true);
    expect(ok({ paidRequestExpiryBeforeStartMinutes: 1441 })).toBe(false);
    expect(ok({ lateCancelFeePercent: '20' })).toBe(false);
    expect(ok({ unknown: 1 })).toBe(false);
    expect(ok({})).toBe(false);
  });
  it('falls back to the default for a corrupted stored value', () => {
    expect(sanitizePolicyValue('lateCancelFeePercent', 30)).toBe(30);
    expect(sanitizePolicyValue('lateCancelFeePercent', 99)).toBe(20);
    expect(sanitizePolicyValue('lateCancelFeePercent', '30')).toBe(20);
    expect(sanitizePolicyValue('noShowWaitMinutes', 1.5)).toBe(20);
    expect(sanitizePolicyValue('noShowWaitMinutes', undefined)).toBe(20);
  });
  it('validates no-show and reversal bodies', () => {
    expect(noShowReportSchema.safeParse({}).success).toBe(true);
    expect(noShowReportSchema.safeParse({ note: 'x'.repeat(501) }).success).toBe(false);
    expect(noShowReportSchema.safeParse({ note: 'a', extra: 1 }).success).toBe(false);
    expect(reverseNoShowSchema.safeParse({ reason: 'abcd' }).success).toBe(false);
    expect(reverseNoShowSchema.safeParse({ reason: 'abcde' }).success).toBe(true);
    expect(reverseNoShowSchema.safeParse({}).success).toBe(false);
  });
});

describe('Razorpay partial-refund retry guard', () => {
  afterEach(() => vi.unstubAllGlobals());
  const provider = new RazorpayProvider('key', 'secret', 'wh');

  it('does not refund twice when the payment already shows prior + amount refunded', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string }) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url.endsWith('/refunds')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'rfnd_1', status: 'processed', amount: 48000 }] })
          );
        }
        return new Response(JSON.stringify({ amount_refunded: 48000 }));
      })
    );
    const r = await provider.createRefund({
      providerPaymentId: 'pay_1',
      amountPaise: 48000,
      expectedPriorRefundedPaise: 0,
    });
    expect(r).toEqual({ providerRefundId: 'rfnd_1', status: 'PROCESSED' });
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
  });

  it('refunds when nothing has been refunded yet, and skips the lookup when no guard is requested', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string }) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (init?.method === 'POST')
          return new Response(JSON.stringify({ id: 'rfnd_2', status: 'processed' }));
        return new Response(JSON.stringify({ amount_refunded: 0 }));
      })
    );
    expect(
      (
        await provider.createRefund({
          providerPaymentId: 'pay_2',
          amountPaise: 100,
          expectedPriorRefundedPaise: 0,
        })
      ).providerRefundId
    ).toBe('rfnd_2');
    expect(calls).toHaveLength(2);
    calls.length = 0;
    await provider.createRefund({ providerPaymentId: 'pay_3', amountPaise: 100 });
    expect(calls).toEqual([expect.stringMatching(/^POST /)]);
  });
});
