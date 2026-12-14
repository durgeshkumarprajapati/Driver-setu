import type { TripStatus } from '@/generated/prisma/client';

/** All calendar day bucketing happens in Asia/Kolkata (UTC+05:30, no DST). */
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const CALENDAR_MAX_RANGE_DAYS = 62;

export type BookingPhase = 'REQUESTED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED';

export interface CalendarWindow {
  id: string;
  startAt: string;
  endAt: string;
  status: 'AVAILABLE' | 'UNAVAILABLE';
  note: string | null;
}

export interface CalendarBooking {
  id: string;
  bookingRef: string;
  phase: BookingPhase;
  startAt: string;
  endAt: string;
  customerFirstName: string;
  pickupArea: string;
  pickupCity: string;
  vehicle: string | null;
  paymentPreference: 'CASH' | 'ONLINE' | null;
}

export interface CalendarPendingReschedule {
  id: string;
  bookingId: string;
  bookingRef: string;
  newStartAt: string;
  newEndAt: string;
}

export type CalendarConflictKind =
  'UNAVAILABLE_OVER_BOOKING' | 'BOOKING_NOT_COVERED' | 'RESCHEDULE_OVERLAP';

export interface CalendarConflict {
  kind: CalendarConflictKind;
  bookingId: string;
  bookingRef: string;
  startAt: string;
  endAt: string;
  /** The UNAVAILABLE window (kind 1). */
  windowId?: string;
  /** The other booking (kind 3). */
  otherBookingId?: string;
  otherBookingRef?: string;
  /** The pending reschedule request (kind 3). */
  requestId?: string;
}

export function phaseFromTrip(
  bookingStatus: 'REQUESTED' | 'ACCEPTED',
  tripStatus: TripStatus | null
): BookingPhase {
  if (bookingStatus === 'REQUESTED') return 'REQUESTED';
  if (tripStatus === 'TRIP_COMPLETED') return 'COMPLETED';
  if (tripStatus && tripStatus !== 'ACCEPTED_PENDING_START') return 'IN_PROGRESS';
  return 'ACCEPTED';
}

function ms(iso: string): number {
  return new Date(iso).getTime();
}

function overlaps(aS: string, aE: string, bS: string, bE: string): boolean {
  return ms(aS) < ms(bE) && ms(bS) < ms(aE);
}

/**
 * Pure conflict detection. `bookings` may contain a superset of what is displayed (the caller adds
 * bookings overlapping pending requests); COMPLETED ones are ignored.
 *  1. an UNAVAILABLE block overlapping an ACCEPTED / in-progress booking;
 *  2. a REQUESTED / ACCEPTED booking not fully covered by one AVAILABLE window;
 *  3. a pending reschedule request whose new window overlaps another live booking.
 */
export function detectCalendarConflicts(
  windows: readonly CalendarWindow[],
  bookings: readonly CalendarBooking[],
  pending: readonly CalendarPendingReschedule[]
): CalendarConflict[] {
  const conflicts: CalendarConflict[] = [];
  const live = bookings.filter((b) => b.phase !== 'COMPLETED');

  for (const b of live) {
    if (b.phase === 'ACCEPTED' || b.phase === 'IN_PROGRESS') {
      for (const w of windows) {
        if (w.status === 'UNAVAILABLE' && overlaps(w.startAt, w.endAt, b.startAt, b.endAt)) {
          conflicts.push({
            kind: 'UNAVAILABLE_OVER_BOOKING',
            bookingId: b.id,
            bookingRef: b.bookingRef,
            startAt: b.startAt,
            endAt: b.endAt,
            windowId: w.id,
          });
        }
      }
    }
    if (b.phase === 'REQUESTED' || b.phase === 'ACCEPTED') {
      const covered = windows.some(
        (w) =>
          w.status === 'AVAILABLE' && ms(w.startAt) <= ms(b.startAt) && ms(w.endAt) >= ms(b.endAt)
      );
      if (!covered) {
        conflicts.push({
          kind: 'BOOKING_NOT_COVERED',
          bookingId: b.id,
          bookingRef: b.bookingRef,
          startAt: b.startAt,
          endAt: b.endAt,
        });
      }
    }
  }

  for (const p of pending) {
    for (const other of live) {
      if (
        other.id !== p.bookingId &&
        overlaps(p.newStartAt, p.newEndAt, other.startAt, other.endAt)
      ) {
        conflicts.push({
          kind: 'RESCHEDULE_OVERLAP',
          bookingId: p.bookingId,
          bookingRef: p.bookingRef,
          startAt: p.newStartAt,
          endAt: p.newEndAt,
          otherBookingId: other.id,
          otherBookingRef: other.bookingRef,
          requestId: p.id,
        });
      }
    }
  }
  return conflicts;
}

// ── IST day helpers ─────────────────────────────────────────────────────────────────────────────

/** 'YYYY-MM-DD' of the IST calendar day containing the instant. */
export function istDayKey(date: Date): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC instant of 00:00 IST on the given 'YYYY-MM-DD'. */
export function istDayStart(dayKey: string): Date {
  return new Date(Date.parse(`${dayKey}T00:00:00.000Z`) - IST_OFFSET_MS);
}

export function isValidDayKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDaysToKey(dayKey: string, days: number): string {
  return new Date(Date.parse(`${dayKey}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Monday (IST) of the week containing the given day key. */
export function weekStartKey(dayKey: string): string {
  const dow = new Date(`${dayKey}T00:00:00.000Z`).getUTCDay(); // 0 = Sunday
  return addDaysToKey(dayKey, -((dow + 6) % 7));
}

export function weekDayKeys(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysToKey(weekStart, i));
}

/** Items overlapping an IST day (an item spanning midnight appears on both days). */
export function itemsOnDay<T extends { startAt: string; endAt: string }>(
  items: readonly T[],
  dayKey: string
): T[] {
  const start = istDayStart(dayKey).getTime();
  const end = start + DAY_MS;
  return items
    .filter((i) => ms(i.startAt) < end && ms(i.endAt) > start)
    .sort((a, b) => ms(a.startAt) - ms(b.startAt));
}

/** First name for display (never the full customer name on the driver's calendar). */
export function firstNameOf(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? '';
}
