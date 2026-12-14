import { describe, expect, it } from 'vitest';
import {
  addDaysToKey,
  detectCalendarConflicts,
  firstNameOf,
  isValidDayKey,
  istDayKey,
  istDayStart,
  itemsOnDay,
  phaseFromTrip,
  weekDayKeys,
  weekStartKey,
  type CalendarBooking,
  type CalendarWindow,
} from '@/modules/driver/domain/driver-calendar';

const win = (
  id: string,
  status: 'AVAILABLE' | 'UNAVAILABLE',
  s: string,
  e: string
): CalendarWindow => ({
  id,
  status,
  startAt: s,
  endAt: e,
  note: null,
});
const bk = (
  id: string,
  phase: CalendarBooking['phase'],
  s: string,
  e: string
): CalendarBooking => ({
  id,
  bookingRef: `DS-${id}`,
  phase,
  startAt: s,
  endAt: e,
  customerFirstName: 'Asha',
  pickupArea: 'Napier Town',
  pickupCity: 'Jabalpur',
  vehicle: null,
  paymentPreference: 'CASH',
});

describe('driver calendar conflicts', () => {
  const avail = win('a', 'AVAILABLE', '2030-01-10T00:00:00Z', '2030-01-12T00:00:00Z');

  it('reports no conflicts for covered bookings', () => {
    expect(
      detectCalendarConflicts(
        [avail],
        [bk('1', 'ACCEPTED', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z')],
        []
      )
    ).toEqual([]);
  });

  it('flags an UNAVAILABLE block over an accepted or in-progress booking only', () => {
    const block = win('u', 'UNAVAILABLE', '2030-01-10T05:00:00Z', '2030-01-10T06:00:00Z');
    const accepted = bk('1', 'ACCEPTED', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z');
    const requested = bk('2', 'REQUESTED', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z');
    const c = detectCalendarConflicts([avail, block], [accepted], []);
    expect(c.map((x) => x.kind)).toEqual(['UNAVAILABLE_OVER_BOOKING']);
    expect(c[0]).toMatchObject({ bookingId: '1', windowId: 'u' });
    expect(detectCalendarConflicts([avail, block], [requested], [])).toEqual([]);
    const inProgress = bk('3', 'IN_PROGRESS', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z');
    expect(detectCalendarConflicts([avail, block], [inProgress], []).map((x) => x.kind)).toEqual([
      'UNAVAILABLE_OVER_BOOKING',
    ]);
  });

  it('treats an adjacent UNAVAILABLE block as no overlap', () => {
    const block = win('u', 'UNAVAILABLE', '2030-01-10T07:00:00Z', '2030-01-10T08:00:00Z');
    expect(
      detectCalendarConflicts(
        [avail, block],
        [bk('1', 'ACCEPTED', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z')],
        []
      )
    ).toEqual([]);
  });

  it('flags requested/accepted bookings not fully covered by an AVAILABLE window', () => {
    const outside = bk('1', 'REQUESTED', '2030-01-11T22:00:00Z', '2030-01-12T02:00:00Z');
    const c = detectCalendarConflicts([avail], [outside], []);
    expect(c.map((x) => x.kind)).toEqual(['BOOKING_NOT_COVERED']);
    expect(
      detectCalendarConflicts(
        [],
        [bk('2', 'ACCEPTED', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z')],
        []
      ).length
    ).toBe(1);
  });

  it('ignores completed bookings', () => {
    expect(
      detectCalendarConflicts(
        [],
        [bk('1', 'COMPLETED', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z')],
        []
      )
    ).toEqual([]);
  });

  it('flags a pending reschedule that overlaps another booking, not its own', () => {
    const own = bk('1', 'ACCEPTED', '2030-01-10T04:00:00Z', '2030-01-10T07:00:00Z');
    const other = bk('2', 'ACCEPTED', '2030-01-11T04:00:00Z', '2030-01-11T07:00:00Z');
    const pending = {
      id: 'r1',
      bookingId: '1',
      bookingRef: 'DS-1',
      newStartAt: '2030-01-11T06:00:00Z',
      newEndAt: '2030-01-11T09:00:00Z',
    };
    const c = detectCalendarConflicts([avail], [own, other], [pending]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({
      kind: 'RESCHEDULE_OVERLAP',
      requestId: 'r1',
      otherBookingId: '2',
    });
    // a pending move onto its own old slot is not a conflict
    expect(
      detectCalendarConflicts(
        [avail],
        [own],
        [{ ...pending, newStartAt: '2030-01-10T05:00:00Z', newEndAt: '2030-01-10T08:00:00Z' }]
      )
    ).toEqual([]);
  });
});

describe('IST day bucketing', () => {
  it('assigns instants to the Kolkata calendar day', () => {
    expect(istDayKey(new Date('2030-01-10T18:29:59Z'))).toBe('2030-01-10');
    expect(istDayKey(new Date('2030-01-10T18:30:00Z'))).toBe('2030-01-11');
    expect(istDayStart('2030-01-11').toISOString()).toBe('2030-01-10T18:30:00.000Z');
  });

  it('computes Monday-based weeks', () => {
    expect(weekStartKey('2030-01-13')).toBe('2030-01-07'); // Sunday -> previous Monday
    expect(weekStartKey('2030-01-07')).toBe('2030-01-07');
    expect(weekDayKeys('2030-01-07')).toHaveLength(7);
    expect(addDaysToKey('2030-01-31', 1)).toBe('2030-02-01');
  });

  it('validates day keys', () => {
    expect(isValidDayKey('2030-02-30')).toBe(false);
    expect(isValidDayKey('2030-1-1')).toBe(false);
    expect(isValidDayKey('2030-02-28')).toBe(true);
  });

  it('puts an item on every IST day it overlaps', () => {
    const night = bk('1', 'ACCEPTED', '2030-01-10T17:00:00Z', '2030-01-10T20:00:00Z'); // 22:30 IST -> 01:30 IST
    expect(itemsOnDay([night], '2030-01-10')).toHaveLength(1);
    expect(itemsOnDay([night], '2030-01-11')).toHaveLength(1);
    expect(itemsOnDay([night], '2030-01-12')).toHaveLength(0);
  });

  it('derives the phase and first name', () => {
    expect(phaseFromTrip('REQUESTED', null)).toBe('REQUESTED');
    expect(phaseFromTrip('ACCEPTED', 'ACCEPTED_PENDING_START')).toBe('ACCEPTED');
    expect(phaseFromTrip('ACCEPTED', 'TRIP_IN_PROGRESS')).toBe('IN_PROGRESS');
    expect(phaseFromTrip('ACCEPTED', 'TRIP_COMPLETED')).toBe('COMPLETED');
    expect(firstNameOf('  Asha  Verma ')).toBe('Asha');
  });
});
