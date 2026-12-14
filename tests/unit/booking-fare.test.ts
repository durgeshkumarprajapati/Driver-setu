import { describe, expect, it } from 'vitest';
import { estimateBookingFarePaise } from '@/modules/booking/domain/booking-fare';
import { calculateTripPaymentAmountPaise } from '@/modules/payment/domain/payment-rules';

describe('booking fare estimate', () => {
  it('matches the amount the payment step will charge', () => {
    for (const [rate, hours] of [
      [29900, 4],
      [29900, 8],
      [15000, 1],
      [50000, 72],
    ] as const) {
      expect(estimateBookingFarePaise(rate, hours)).toBe(
        calculateTripPaymentAmountPaise({ baseHourlyPaise: rate, durationHours: hours })
      );
    }
  });

  it('returns 0 for unusable input instead of throwing', () => {
    expect(estimateBookingFarePaise(0, 4)).toBe(0);
    expect(estimateBookingFarePaise(29900, 0)).toBe(0);
    expect(estimateBookingFarePaise(29900, 73)).toBe(0);
    expect(estimateBookingFarePaise(29900, 2.5)).toBe(0);
  });
});
