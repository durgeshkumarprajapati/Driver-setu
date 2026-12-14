import { describe, expect, it } from 'vitest';
import { formatShortName, istPeriodStarts } from '@/modules/driver/domain/period-ranges';

const iso = (d: Date) => d.toISOString();

describe('IST period boundaries for driver earnings tiles', () => {
  it('uses 00:00 IST (UTC+05:30), not the server timezone', () => {
    // Wed 2026-11-25 10:00 IST == 04:30 UTC
    const p = istPeriodStarts(new Date('2026-11-25T04:30:00Z'));
    expect(iso(p.dayStart)).toBe('2026-11-24T18:30:00.000Z'); // 25 Nov 00:00 IST
    expect(iso(p.weekStart)).toBe('2026-11-22T18:30:00.000Z'); // Mon 23 Nov 00:00 IST
    expect(iso(p.monthStart)).toBe('2026-10-31T18:30:00.000Z'); // 1 Nov 00:00 IST
  });

  it('rolls over to the next IST day at 18:30 UTC', () => {
    const before = istPeriodStarts(new Date('2026-11-25T18:29:59Z')); // 23:59:59 IST on 25 Nov
    const after = istPeriodStarts(new Date('2026-11-25T18:30:00Z')); // 00:00:00 IST on 26 Nov
    expect(iso(before.dayStart)).toBe('2026-11-24T18:30:00.000Z');
    expect(iso(after.dayStart)).toBe('2026-11-25T18:30:00.000Z');
  });

  it('starts the week on Monday, including when today is Sunday or Monday', () => {
    // Sun 2026-11-29 12:00 IST -> week began Mon 23 Nov
    expect(iso(istPeriodStarts(new Date('2026-11-29T06:30:00Z')).weekStart)).toBe(
      '2026-11-22T18:30:00.000Z'
    );
    // Mon 2026-11-23 00:30 IST -> week begins that same day
    expect(iso(istPeriodStarts(new Date('2026-11-22T19:00:00Z')).weekStart)).toBe(
      '2026-11-22T18:30:00.000Z'
    );
  });

  it('handles month and year boundaries', () => {
    // 1 Dec 2026 00:10 IST is still 30 Nov in UTC, but belongs to December in India
    const dec = istPeriodStarts(new Date('2026-11-30T18:40:00Z'));
    expect(iso(dec.monthStart)).toBe('2026-11-30T18:30:00.000Z');
    // Early Jan: the week can start in the previous year; the month does not
    const jan = istPeriodStarts(new Date('2027-01-01T10:00:00Z'));
    expect(iso(jan.weekStart)).toBe('2026-12-27T18:30:00.000Z'); // Mon 28 Dec 2026
    expect(iso(jan.monthStart)).toBe('2026-12-31T18:30:00.000Z'); // 1 Jan 2027 IST
  });
});

describe('driver header short name', () => {
  it('abbreviates the last name', () => {
    expect(formatShortName('Rajeshwar Kulkarni')).toBe('Rajeshwar K.');
    expect(formatShortName('  anita   deshmukh ')).toBe('anita D.');
    expect(formatShortName('Durgesh')).toBe('Durgesh');
    expect(formatShortName('')).toBe('');
    expect(formatShortName('Asha Ñandi')).toBe('Asha Ñ.');
  });
});
