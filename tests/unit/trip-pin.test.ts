import { describe, expect, it } from 'vitest';
import {
  deriveTripPin,
  isTripPinLocked,
  tripPinMatches,
  TRIP_PIN_LOCK_WINDOW_MS,
  TRIP_PIN_MAX_FAILURES,
} from '@/modules/trip/domain/trip-pin';

const SECRET = 'unit-test-trip-pin-secret-0123456789abcdef';

describe('fixed customer trip PIN', () => {
  it('is always exactly four digits, including leading zeros', () => {
    for (let i = 0; i < 2000; i += 1) {
      expect(deriveTripPin(SECRET, `customer-${i}`, 0)).toMatch(/^\d{4}$/);
    }
    // across many customers some PINs start with 0 (so formatting must preserve it)
    const hasLeadingZero = Array.from({ length: 2000 }, (_, i) =>
      deriveTripPin(SECRET, `c${i}`, 0)
    ).some((p) => p.startsWith('0'));
    expect(hasLeadingZero).toBe(true);
  });

  it('is deterministic (fixed) for a customer and version', () => {
    expect(deriveTripPin(SECRET, 'cust-1', 0)).toBe(deriveTripPin(SECRET, 'cust-1', 0));
  });

  it('changes when the version is bumped, and differs between customers and secrets', () => {
    const base = deriveTripPin(SECRET, 'cust-1', 0);
    const versions = new Set(
      Array.from({ length: 30 }, (_, v) => deriveTripPin(SECRET, 'cust-1', v))
    );
    expect(versions.size).toBeGreaterThan(20); // a changed PIN is (almost always) different
    expect(deriveTripPin(SECRET, 'cust-1', 1)).not.toBe(base);
    expect(deriveTripPin('another-secret-another-secret-0000000', 'cust-1', 0)).not.toBe(base);
    const customers = new Set(
      Array.from({ length: 200 }, (_, i) => deriveTripPin(SECRET, `cust-${i}`, 0))
    );
    expect(customers.size).toBeGreaterThan(150);
  });

  it('is spread across the whole 0000-9999 range (no obvious bias)', () => {
    const buckets = new Array<number>(10).fill(0);
    for (let i = 0; i < 5000; i += 1)
      buckets[Math.floor(Number(deriveTripPin(SECRET, `x${i}`, 0)) / 1000)]! += 1;
    for (const count of buckets) expect(count).toBeGreaterThan(350); // expected ~500 each
  });

  it('compares exactly and rejects any other length or value', () => {
    expect(tripPinMatches('0427', '0427')).toBe(true);
    expect(tripPinMatches('0427', '427')).toBe(false);
    expect(tripPinMatches('0427', '0428')).toBe(false);
    expect(tripPinMatches('0427', '04270')).toBe(false);
    expect(tripPinMatches('0427', '')).toBe(false);
  });
});

describe('start-attempt lockout', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const failures = (n: number, ms = 60_000) => Array.from({ length: n }, () => ago(ms));

  it('locks after the maximum failures inside the window, not before', () => {
    expect(
      isTripPinLocked({
        failureTimes: failures(TRIP_PIN_MAX_FAILURES - 1),
        now,
        pinChangedAt: null,
      })
    ).toBe(false);
    expect(
      isTripPinLocked({ failureTimes: failures(TRIP_PIN_MAX_FAILURES), now, pinChangedAt: null })
    ).toBe(true);
  });

  it('ignores failures older than the window', () => {
    expect(
      isTripPinLocked({
        failureTimes: failures(10, TRIP_PIN_LOCK_WINDOW_MS + 1000),
        now,
        pinChangedAt: null,
      })
    ).toBe(false);
  });

  it('is lifted when the customer changes their PIN after the failures', () => {
    const f = failures(TRIP_PIN_MAX_FAILURES, 120_000);
    expect(isTripPinLocked({ failureTimes: f, now, pinChangedAt: ago(30_000) })).toBe(false);
    // a PIN change BEFORE the failures does not lift it
    expect(isTripPinLocked({ failureTimes: f, now, pinChangedAt: ago(600_000) })).toBe(true);
  });
});
