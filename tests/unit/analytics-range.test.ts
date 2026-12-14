import { describe, expect, it } from 'vitest';
import {
  addDaysToKey,
  daysBetweenInclusive,
  defaultIncludeDemo,
  enumerateDayKeys,
  fillDailySeries,
  istDateKey,
  istDayStartUtc,
  parseDateRange,
  previousRange,
} from '@/modules/administration/domain/analytics';

describe('IST day bucketing', () => {
  it('rolls over to the next IST day at 18:30 UTC', () => {
    expect(istDateKey(new Date('2026-12-10T18:29:59.999Z'))).toBe('2026-12-10');
    expect(istDateKey(new Date('2026-12-10T18:30:00.000Z'))).toBe('2026-12-11');
    expect(istDateKey(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });

  it('converts an IST date to its UTC midnight instant', () => {
    expect(istDayStartUtc('2026-12-05').toISOString()).toBe('2026-12-04T18:30:00.000Z');
  });

  it('adds days across month and year ends', () => {
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToKey('2024-03-01', -1)).toBe('2024-02-29');
    expect(daysBetweenInclusive('2026-12-01', '2026-12-31')).toBe(31);
    expect(enumerateDayKeys('2026-02-27', '2026-03-02')).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
      '2026-03-02',
    ]);
  });
});

describe('parseDateRange', () => {
  const now = new Date('2026-12-10T19:00:00Z'); // 2026-12-11 00:30 IST

  it('defaults to the last 30 days including today (IST)', () => {
    const r = parseDateRange({}, now);
    expect(r.preset).toBe('30d');
    expect(r.to).toBe('2026-12-11');
    expect(r.from).toBe('2026-11-12');
    expect(r.days).toBe(30);
  });

  it('builds 7 and 90 day windows with exact UTC bounds', () => {
    const r = parseDateRange({ preset: '7d' }, now);
    expect(r.from).toBe('2026-12-05');
    expect(r.start.toISOString()).toBe('2026-12-04T18:30:00.000Z');
    expect(r.endExclusive.toISOString()).toBe('2026-12-11T18:30:00.000Z');
    expect(parseDateRange({ preset: '90d' }, now).days).toBe(90);
  });

  it('resolves this month and last month, including the year boundary', () => {
    const tm = parseDateRange({ preset: 'this_month' }, new Date('2026-12-10T10:00:00Z'));
    expect([tm.from, tm.to]).toEqual(['2026-12-01', '2026-12-10']);
    const lm = parseDateRange({ preset: 'last_month' }, new Date('2027-01-15T10:00:00Z'));
    expect([lm.from, lm.to, lm.days]).toEqual(['2026-12-01', '2026-12-31', 31]);
    const feb = parseDateRange({ preset: 'last_month' }, new Date('2024-03-10T10:00:00Z'));
    expect([feb.from, feb.to, feb.days]).toEqual(['2024-02-01', '2024-02-29', 29]);
  });

  it('accepts a valid custom range up to 366 days', () => {
    const r = parseDateRange({ preset: 'custom', from: '2024-01-01', to: '2024-12-31' }, now);
    expect(r.days).toBe(366);
    const one = parseDateRange({ preset: 'custom', from: '2026-12-01', to: '2026-12-01' }, now);
    expect(one.days).toBe(1);
    expect(one.endExclusive.getTime() - one.start.getTime()).toBe(24 * 3600 * 1000);
  });

  it('rejects invalid custom ranges and unknown presets', () => {
    expect(() => parseDateRange({ preset: 'custom' }, now)).toThrow();
    expect(() =>
      parseDateRange({ preset: 'custom', from: '2026-12-10', to: '2026-12-01' }, now)
    ).toThrow();
    expect(() =>
      parseDateRange({ preset: 'custom', from: '2026-02-30', to: '2026-03-01' }, now)
    ).toThrow();
    expect(() =>
      parseDateRange({ preset: 'custom', from: '10/12/2026', to: '2026-12-11' }, now)
    ).toThrow();
    expect(() =>
      parseDateRange({ preset: 'custom', from: '2026-01-01', to: '2027-01-02' }, now)
    ).toThrow(/366/);
    expect(() => parseDateRange({ preset: 'forever' }, now)).toThrow();
  });
});

describe('previousRange', () => {
  it('is the equal-length window ending the day before', () => {
    const r = parseDateRange({ preset: 'custom', from: '2026-12-08', to: '2026-12-10' });
    const p = previousRange(r);
    expect([p.from, p.to, p.days]).toEqual(['2026-12-05', '2026-12-07', 3]);
    expect(p.endExclusive.getTime()).toBe(r.start.getTime());
  });
});

describe('fillDailySeries', () => {
  it('zero-fills every day, merges rows and ignores out-of-range dates', () => {
    const keys = enumerateDayKeys('2026-12-01', '2026-12-03');
    const out = fillDailySeries(keys, [
      { date: '2026-12-02', bookings: 2 },
      { date: '2026-12-02', completed: 1, gmvPaise: 50000 },
      { date: '2026-12-03', commissionPaise: 7500 },
      { date: '2027-01-01', bookings: 99 },
    ]);
    expect(out).toEqual([
      { date: '2026-12-01', bookings: 0, completed: 0, gmvPaise: 0, commissionPaise: 0 },
      { date: '2026-12-02', bookings: 2, completed: 1, gmvPaise: 50000, commissionPaise: 0 },
      { date: '2026-12-03', bookings: 0, completed: 0, gmvPaise: 0, commissionPaise: 7500 },
    ]);
  });
});

describe('defaultIncludeDemo', () => {
  it('is on only for the demo environment', () => {
    expect(defaultIncludeDemo('demo')).toBe(true);
    expect(defaultIncludeDemo('production')).toBe(false);
    expect(defaultIncludeDemo(undefined)).toBe(false);
  });
});
