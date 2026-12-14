import { Prisma } from '@/generated/prisma/client';
import {
  deriveTripPin,
  isTripPinLocked,
  tripPinMatches,
  TRIP_PIN_LOCK_WINDOW_MS,
} from '@/modules/trip/domain/trip-pin';
import { assertValidTripTransition, type TripDto } from '@/modules/trip/domain/trip-transition';
import { settlePrepaymentOnTripCompletionInTx } from '@/modules/payment/infrastructure/prepayment-repository';
import { prisma, withSerializableRetry } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '@/shared/errors';

const TRIP_INCLUDE = {
  booking: {
    include: {
      customer: { select: { fullName: true } },
      driverProfile: {
        select: {
          userId: true,
          displayName: true,
          user: { select: { fullName: true } },
        },
      },
    },
  },
  events: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true,
      eventType: true,
      outcome: true,
      createdAt: true,
    },
  },
} as const;

function getTripPinSecret(): string {
  const env = getEnv();
  return env.SESSION_SECRET ?? 'driversetu-dev-trip-otp-secret-do-not-use-in-prod';
}

function mapTripToDto(
  row: Prisma.TripGetPayload<{ include: typeof TRIP_INCLUDE }>,
  tripPin: TripDto['tripPin'] = null
): TripDto {
  return {
    id: row.id,
    bookingId: row.bookingId,
    bookingRef: row.booking.bookingRef,
    bookingType: row.booking.bookingType,
    status: row.status,
    driverDisplayName:
      row.booking.driverProfile.displayName ?? row.booking.driverProfile.user.fullName,
    customerName: row.booking.customer.fullName,
    pickupAddressText: row.booking.pickupAddressText,
    pickupCity: row.booking.pickupCity,
    destinationText: row.booking.destinationText,
    scheduledStartAt: row.booking.scheduledStartAt.toISOString(),
    durationHours: row.booking.durationHours,
    enRouteAt: row.enRouteAt ? row.enRouteAt.toISOString() : null,
    arrivedAt: row.arrivedAt ? row.arrivedAt.toISOString() : null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    events: row.events.map((e) => ({
      id: e.id,
      eventType: e.eventType,
      outcome: e.outcome,
      createdAt: e.createdAt.toISOString(),
    })),
    ...(tripPin !== undefined ? { tripPin } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Shared withSerializableRetry imported from @/shared/database/prisma

const PRE_START_STATUSES: readonly string[] = [
  'ACCEPTED_PENDING_START',
  'DRIVER_EN_ROUTE',
  'DRIVER_ARRIVED',
];

export async function listCustomerTripsRepo(customerUserId: string): Promise<TripDto[]> {
  const rows = await prisma.trip.findMany({
    where: { booking: { customerUserId } },
    include: TRIP_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((r) => mapTripToDto(r, null));
}

export async function listDriverTripsRepo(driverUserId: string): Promise<TripDto[]> {
  const rows = await prisma.trip.findMany({
    where: { booking: { driverProfile: { userId: driverUserId } } },
    include: TRIP_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((r) => mapTripToDto(r, null));
}

export async function getTripDetailForCustomerRepo(
  tripId: string,
  customerUserId: string
): Promise<TripDto> {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: TRIP_INCLUDE,
  });
  if (!trip) throw new NotFoundError('Trip not found');
  if (trip.booking.customerUserId !== customerUserId) {
    throw new ForbiddenError('You do not have access to this trip');
  }

  // The fixed PIN is shown until the trip has started (the driver needs it only to start the trip).
  let tripPin: string | null = null;
  if (PRE_START_STATUSES.includes(trip.status)) {
    tripPin = await getCustomerTripPinRepo(customerUserId);
  }

  return mapTripToDto(trip, tripPin);
}

export async function getTripDetailForDriverRepo(
  tripId: string,
  driverUserId: string
): Promise<TripDto> {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: TRIP_INCLUDE,
  });
  if (!trip) throw new NotFoundError('Trip not found');
  if (trip.booking.driverProfile.userId !== driverUserId) {
    throw new ForbiddenError('You do not have access to this trip');
  }
  return mapTripToDto(trip, null);
}

export async function transitionDriverTripStatusRepo(
  tripId: string,
  driverUserId: string,
  targetStatus: 'DRIVER_EN_ROUTE' | 'DRIVER_ARRIVED',
  correlationId: string
): Promise<TripDto> {
  return withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const trip = await tx.trip.findUnique({
          where: { id: tripId },
          include: TRIP_INCLUDE,
        });
        if (!trip) throw new NotFoundError('Trip not found');
        if (trip.booking.driverProfile.userId !== driverUserId) {
          throw new ForbiddenError('You are not the assigned driver for this trip');
        }
        assertValidTripTransition(trip.status, targetStatus);

        const now = new Date();
        const updated = await tx.trip.update({
          where: { id: trip.id },
          data: {
            status: targetStatus,
            ...(targetStatus === 'DRIVER_EN_ROUTE' ? { enRouteAt: now } : { arrivedAt: now }),
            events: {
              create: {
                eventType:
                  targetStatus === 'DRIVER_EN_ROUTE' ? 'DRIVER_EN_ROUTE' : 'DRIVER_ARRIVED',
                actorUserId: driverUserId,
                outcome: 'SUCCESS',
                correlationId,
              },
            },
          },
          include: TRIP_INCLUDE,
        });

        return mapTripToDto(updated, null);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );
}

/** The customer's current fixed trip PIN (recomputed, never stored). */
export async function getCustomerTripPinRepo(customerUserId: string): Promise<string> {
  const profile = await prisma.customerProfile.findUnique({
    where: { userId: customerUserId },
    select: { tripPinVersion: true },
  });
  if (!profile) throw new NotFoundError('Customer profile not found');
  return deriveTripPin(getTripPinSecret(), customerUserId, profile.tripPinVersion);
}

/** Changes the customer's PIN (old one stops working immediately) and returns the new one. */
export async function regenerateCustomerTripPinRepo(customerUserId: string): Promise<string> {
  const updated = await prisma.customerProfile.update({
    where: { userId: customerUserId },
    data: { tripPinVersion: { increment: 1 }, tripPinChangedAt: new Date() },
    select: { tripPinVersion: true },
  });
  return deriveTripPin(getTripPinSecret(), customerUserId, updated.tripPinVersion);
}

/**
 * The assigned driver starts the trip by entering the customer's fixed PIN, once they have arrived.
 * Wrong attempts are recorded; after TRIP_PIN_MAX_FAILURES in the window the trip is locked until the
 * customer changes their PIN or the window passes. Compared in constant time.
 */
export async function verifyTripStartPinRepo(
  tripId: string,
  driverUserId: string,
  code: string,
  correlationId: string
): Promise<TripDto> {
  const result = await withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const trip = await tx.trip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
        if (!trip) throw new NotFoundError('Trip not found');
        if (trip.booking.driverProfile.userId !== driverUserId) {
          throw new ForbiddenError('Only the assigned driver can start this trip');
        }
        if (trip.status !== 'DRIVER_ARRIVED') {
          throw new ConflictError(`Cannot start the trip when its status is ${trip.status}`);
        }

        const now = new Date();
        const customerId = trip.booking.customerUserId;
        const profile = await tx.customerProfile.findUnique({
          where: { userId: customerId },
          select: { tripPinVersion: true, tripPinChangedAt: true },
        });
        if (!profile) throw new NotFoundError('Customer profile not found');

        const failures = await tx.tripEvent.findMany({
          where: {
            tripId: trip.id,
            eventType: 'START_OTP_VERIFICATION_FAILED',
            createdAt: { gt: new Date(now.getTime() - TRIP_PIN_LOCK_WINDOW_MS) },
          },
          select: { createdAt: true },
        });
        if (
          isTripPinLocked({
            failureTimes: failures.map((f) => f.createdAt),
            now,
            pinChangedAt: profile.tripPinChangedAt,
          })
        ) {
          await tx.tripEvent.create({
            data: {
              tripId: trip.id,
              eventType: 'START_OTP_VERIFICATION_FAILED',
              actorUserId: driverUserId,
              outcome: 'FAILURE',
              correlationId,
              metadataJson: { reason: 'locked' },
            },
          });
          return { kind: 'locked' as const };
        }

        const expected = deriveTripPin(getTripPinSecret(), customerId, profile.tripPinVersion);
        if (!tripPinMatches(expected, code)) {
          await tx.tripEvent.create({
            data: {
              tripId: trip.id,
              eventType: 'START_OTP_VERIFICATION_FAILED',
              actorUserId: driverUserId,
              outcome: 'FAILURE',
              correlationId,
              metadataJson: { reason: 'pin_mismatch' },
            },
          });
          return { kind: 'invalid' as const };
        }

        const updated = await tx.trip.update({
          where: { id: trip.id },
          data: {
            status: 'TRIP_IN_PROGRESS',
            startedAt: now,
            events: {
              create: {
                eventType: 'TRIP_STARTED',
                actorUserId: driverUserId,
                outcome: 'SUCCESS',
                correlationId,
              },
            },
          },
          include: TRIP_INCLUDE,
        });
        return { kind: 'ok' as const, trip: mapTripToDto(updated, null) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );

  if (result.kind === 'locked') {
    throw new AppError(
      'VALIDATION_ERROR',
      'Too many incorrect PIN attempts. Ask the customer to change their trip PIN, or try again in 15 minutes.',
      429
    );
  }
  if (result.kind === 'invalid') {
    throw new UnauthorizedError('Incorrect trip PIN');
  }
  return result.trip;
}

/**
 * The assigned driver completes a trip that is in progress. No code is needed at the end of the trip.
 * Idempotent: completing an already completed trip returns it unchanged.
 */
export async function completeTripRepo(
  tripId: string,
  driverUserId: string,
  correlationId: string
): Promise<TripDto> {
  return withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const trip = await tx.trip.findUnique({ where: { id: tripId }, include: TRIP_INCLUDE });
        if (!trip) throw new NotFoundError('Trip not found');
        if (trip.booking.driverProfile.userId !== driverUserId) {
          throw new ForbiddenError('Only the assigned driver can complete this trip');
        }
        if (trip.status === 'TRIP_COMPLETED') return mapTripToDto(trip, null);
        assertValidTripTransition(trip.status, 'TRIP_COMPLETED');

        const updated = await tx.trip.update({
          where: { id: trip.id },
          data: {
            status: 'TRIP_COMPLETED',
            completedAt: new Date(),
            events: {
              create: {
                eventType: 'TRIP_COMPLETED',
                actorUserId: driverUserId,
                outcome: 'SUCCESS',
                correlationId,
              },
            },
          },
          include: TRIP_INCLUDE,
        });
        // Privacy: live location is never kept once the trip is over
        await tx.tripLiveLocation.deleteMany({ where: { tripId: trip.id } });
        // Prepaid booking: the captured prepayment becomes this trip's payment (and the driver's earning)
        await settlePrepaymentOnTripCompletionInTx(tx, {
          bookingId: trip.bookingId,
          tripId: trip.id,
        });
        return mapTripToDto(updated, null);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  );
}
