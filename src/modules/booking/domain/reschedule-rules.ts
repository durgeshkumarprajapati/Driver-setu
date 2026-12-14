import type { BookingStatus, RescheduleStatus, TripStatus } from '@/generated/prisma/client';
import { ConflictError, ValidationError } from '@/shared/errors';

/*
 * Rescheduling policy. These constants are OWNER-CONFIRMABLE business rules: change them here only.
 *  - Only the customer asks; only the START time moves, the duration (and so fare/prepayment) is kept.
 *  - REQUESTED booking: applied immediately. ACCEPTED booking: a PENDING request the driver decides.
 */
/** The new start must be at least this far from "now" (exactly 2h is allowed). */
export const RESCHEDULE_MIN_LEAD_MS = 2 * 60 * 60 * 1000;
/** Maximum number of approved (or immediately applied) reschedules per booking. */
export const RESCHEDULE_MAX_APPROVED = 2;
export const RESCHEDULE_REASON_MAX = 200;
export const RESCHEDULE_NOTE_MAX = 200;

export interface RescheduleDto {
  id: string;
  bookingId: string;
  status: RescheduleStatus;
  oldStartAt: string;
  oldEndAt: string;
  newStartAt: string;
  newEndAt: string;
  reason: string | null;
  responseNote: string | null;
  respondedAt: string | null;
  createdAt: string;
}

export interface RescheduleWindow {
  startAt: Date;
  endAt: Date;
  status: 'AVAILABLE' | 'UNAVAILABLE';
}

export interface RescheduleCheckInput {
  bookingStatus: BookingStatus;
  /** Trip status when a trip exists (a started trip cannot be moved). */
  tripStatus: TripStatus | null;
  currentStartAt: Date;
  durationHours: number;
  /** Number of already approved / applied reschedules for the booking. */
  approvedCount: number;
  newStartAt: Date;
  now: Date;
  /** Driver availability rows that may overlap the new window. */
  windows: readonly RescheduleWindow[];
  /** The driver's OTHER active (REQUESTED/ACCEPTED) bookings; this booking must be excluded. */
  otherBookings: ReadonlyArray<{ startAt: Date; endAt: Date }>;
}

export type RescheduleViolationCode =
  | 'BOOKING_NOT_RESCHEDULABLE'
  | 'TRIP_STARTED'
  | 'INVALID_START'
  | 'TOO_SOON'
  | 'SAME_START'
  | 'MAX_RESCHEDULES'
  | 'OUTSIDE_AVAILABILITY'
  | 'DRIVER_UNAVAILABLE'
  | 'DRIVER_BOOKED';

export interface RescheduleViolation {
  code: RescheduleViolationCode;
  kind: 'validation' | 'conflict';
  message: string;
}

export function isReschedulableBookingStatus(status: BookingStatus): boolean {
  return status === 'REQUESTED' || status === 'ACCEPTED';
}

export function computeNewEnd(newStartAt: Date, durationHours: number): Date {
  return new Date(newStartAt.getTime() + durationHours * 60 * 60 * 1000);
}

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

/** Returns the first rule the proposed move breaks, or null when it is allowed. Pure. */
export function findRescheduleViolation(input: RescheduleCheckInput): RescheduleViolation | null {
  const fail = (
    kind: RescheduleViolation['kind'],
    code: RescheduleViolationCode,
    message: string
  ): RescheduleViolation => ({ kind, code, message });

  if (!isReschedulableBookingStatus(input.bookingStatus)) {
    return fail(
      'conflict',
      'BOOKING_NOT_RESCHEDULABLE',
      `A ${input.bookingStatus.toLowerCase()} booking cannot be rescheduled`
    );
  }
  if (input.tripStatus && input.tripStatus !== 'ACCEPTED_PENDING_START') {
    return fail(
      'conflict',
      'TRIP_STARTED',
      'This trip has already started and cannot be rescheduled'
    );
  }
  if (Number.isNaN(input.newStartAt.getTime())) {
    return fail('validation', 'INVALID_START', 'The new start time is not a valid date');
  }
  if (input.newStartAt.getTime() - input.now.getTime() < RESCHEDULE_MIN_LEAD_MS) {
    return fail('validation', 'TOO_SOON', 'The new start time must be at least 2 hours from now');
  }
  if (input.newStartAt.getTime() === input.currentStartAt.getTime()) {
    return fail('validation', 'SAME_START', 'The new start time is the same as the current one');
  }
  if (input.approvedCount >= RESCHEDULE_MAX_APPROVED) {
    return fail(
      'conflict',
      'MAX_RESCHEDULES',
      `A booking can be rescheduled at most ${RESCHEDULE_MAX_APPROVED} times`
    );
  }

  const newEnd = computeNewEnd(input.newStartAt, input.durationHours);
  const covered = input.windows.some(
    (w) =>
      w.status === 'AVAILABLE' &&
      w.startAt.getTime() <= input.newStartAt.getTime() &&
      w.endAt.getTime() >= newEnd.getTime()
  );
  if (!covered) {
    return fail(
      'conflict',
      'OUTSIDE_AVAILABILITY',
      'The driver is not available for the whole new time window'
    );
  }
  if (
    input.windows.some(
      (w) => w.status === 'UNAVAILABLE' && overlaps(w.startAt, w.endAt, input.newStartAt, newEnd)
    )
  ) {
    return fail(
      'conflict',
      'DRIVER_UNAVAILABLE',
      'The driver is marked unavailable in the new window'
    );
  }
  if (input.otherBookings.some((b) => overlaps(b.startAt, b.endAt, input.newStartAt, newEnd))) {
    return fail(
      'conflict',
      'DRIVER_BOOKED',
      'The driver already has another booking overlapping the new window'
    );
  }
  return null;
}

export function assertRescheduleAllowed(input: RescheduleCheckInput): void {
  const violation = findRescheduleViolation(input);
  if (!violation) return;
  if (violation.kind === 'validation') throw new ValidationError(violation.message);
  throw new ConflictError(violation.message);
}

/** A pending request whose proposed start has passed can no longer be approved. */
export function isRescheduleExpired(newStartAt: Date, now: Date = new Date()): boolean {
  return newStartAt.getTime() <= now.getTime();
}
