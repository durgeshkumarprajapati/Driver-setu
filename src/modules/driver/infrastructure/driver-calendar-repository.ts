import {
  CALENDAR_MAX_RANGE_DAYS,
  detectCalendarConflicts,
  firstNameOf,
  phaseFromTrip,
  type CalendarBooking,
  type CalendarConflict,
  type CalendarPendingReschedule,
  type CalendarWindow,
} from '@/modules/driver/domain/driver-calendar';
import { getDriverProfileIdForUser } from '@/modules/driver/infrastructure/driver-availability-repository';
import { prisma } from '@/shared/database/prisma';
import { ValidationError } from '@/shared/errors';

export interface DriverCalendarDto {
  from: string;
  to: string;
  availability: CalendarWindow[];
  bookings: CalendarBooking[];
  pendingReschedules: CalendarPendingReschedule[];
  conflicts: CalendarConflict[];
}

const BOOKING_SELECT = {
  id: true,
  bookingRef: true,
  status: true,
  scheduledStartAt: true,
  scheduledEndAt: true,
  pickupAddressText: true,
  pickupCity: true,
  vehicleMakeModel: true,
  vehicleRegistration: true,
  preferredPaymentMethod: true,
  customer: { select: { fullName: true } },
  trip: { select: { status: true } },
} as const;

// Prepaid bookings are invisible to the driver until the customer's payment has been captured
const DRIVER_VISIBLE = {
  OR: [
    { prepayRequired: false },
    {
      prepayment: {
        status: { in: ['CAPTURED' as const, 'REFUND_PENDING' as const, 'REFUNDED' as const] },
      },
    },
  ],
};

function mapBooking(row: {
  id: string;
  bookingRef: string;
  status: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  pickupAddressText: string;
  pickupCity: string;
  vehicleMakeModel: string | null;
  vehicleRegistration: string | null;
  preferredPaymentMethod: string | null;
  customer: { fullName: string };
  trip: { status: Parameters<typeof phaseFromTrip>[1] } | null;
}): CalendarBooking {
  return {
    id: row.id,
    bookingRef: row.bookingRef,
    phase: phaseFromTrip(row.status as 'REQUESTED' | 'ACCEPTED', row.trip?.status ?? null),
    startAt: row.scheduledStartAt.toISOString(),
    endAt: row.scheduledEndAt.toISOString(),
    customerFirstName: firstNameOf(row.customer.fullName),
    pickupArea: row.pickupAddressText.slice(0, 80),
    pickupCity: row.pickupCity,
    vehicle: row.vehicleMakeModel
      ? `${row.vehicleMakeModel}${row.vehicleRegistration ? ` · ${row.vehicleRegistration}` : ''}`
      : null,
    paymentPreference:
      row.preferredPaymentMethod === 'CASH' || row.preferredPaymentMethod === 'ONLINE'
        ? row.preferredPaymentMethod
        : null,
  };
}

/** Availability + bookings + pending reschedules + conflicts for [from, to), driver-scoped. */
export async function getDriverCalendarForUser(
  userId: string,
  from: Date,
  to: Date
): Promise<DriverCalendarDto> {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
    throw new ValidationError('The calendar range is invalid');
  }
  if (to.getTime() - from.getTime() > CALENDAR_MAX_RANGE_DAYS * 24 * 60 * 60 * 1000) {
    throw new ValidationError(`The calendar range cannot exceed ${CALENDAR_MAX_RANGE_DAYS} days`);
  }
  const driverProfileId = await getDriverProfileIdForUser(userId);
  const activeWhere = {
    driverProfileId,
    status: { in: ['REQUESTED' as const, 'ACCEPTED' as const] },
    ...DRIVER_VISIBLE,
  };

  const [rangeBookings, pendingRows] = await Promise.all([
    prisma.booking.findMany({
      where: { ...activeWhere, scheduledStartAt: { lt: to }, scheduledEndAt: { gt: from } },
      select: BOOKING_SELECT,
      orderBy: { scheduledStartAt: 'asc' },
    }),
    prisma.bookingRescheduleRequest.findMany({
      where: {
        status: 'PENDING',
        newStartAt: { gt: new Date() },
        booking: { ...activeWhere },
      },
      include: { booking: { select: { bookingRef: true } } },
      orderBy: { newStartAt: 'asc' },
    }),
  ]);

  const pending: CalendarPendingReschedule[] = pendingRows.map((r) => ({
    id: r.id,
    bookingId: r.bookingId,
    bookingRef: r.booking.bookingRef,
    newStartAt: r.newStartAt.toISOString(),
    newEndAt: r.newEndAt.toISOString(),
  }));

  // Bookings that overlap a pending request's new window are needed for conflict detection even if
  // they fall outside the displayed range.
  const known = new Map(rangeBookings.map((b) => [b.id, b]));
  const extraRows = pendingRows.length
    ? await prisma.booking.findMany({
        where: {
          ...activeWhere,
          id: { notIn: [...known.keys()] },
          OR: pendingRows.map((r) => ({
            scheduledStartAt: { lt: r.newEndAt },
            scheduledEndAt: { gt: r.newStartAt },
          })),
        },
        select: BOOKING_SELECT,
      })
    : [];

  const bookings = rangeBookings.map(mapBooking);
  const considered = [...bookings, ...extraRows.map(mapBooking)];

  const spanStart = Math.min(from.getTime(), ...considered.map((b) => Date.parse(b.startAt)));
  const spanEnd = Math.max(to.getTime(), ...considered.map((b) => Date.parse(b.endAt)));
  const windowRows = await prisma.driverAvailability.findMany({
    where: {
      driverProfileId,
      startAt: { lt: new Date(spanEnd) },
      endAt: { gt: new Date(spanStart) },
    },
    orderBy: { startAt: 'asc' },
  });
  const availability: CalendarWindow[] = windowRows.map((w) => ({
    id: w.id,
    startAt: w.startAt.toISOString(),
    endAt: w.endAt.toISOString(),
    status: w.status,
    note: w.note,
  }));

  const rangeIds = new Set(bookings.map((b) => b.id));
  const conflicts = detectCalendarConflicts(availability, considered, pending).filter(
    // keep conflicts relevant to what the driver sees: displayed bookings or a pending request on one
    (c) => rangeIds.has(c.bookingId) || c.kind === 'RESCHEDULE_OVERLAP'
  );

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    availability,
    bookings,
    pendingReschedules: pending,
    conflicts,
  };
}
