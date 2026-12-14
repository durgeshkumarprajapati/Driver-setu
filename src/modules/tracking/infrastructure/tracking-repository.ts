import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import {
  estimateEta,
  isInJabalpur,
  isPlausibleDriverPosition,
  isRecordedAtAcceptable,
  isStale,
  isTrackableTripStatus,
  PING_MIN_INTERVAL_MS,
} from '@/modules/tracking/domain';
import type { PostLocationInput, TrackingDto } from '@/modules/tracking/validation/tracking-schema';
import { prisma } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors';

/**
 * Driver shares the current position. One row per trip (upsert); no history is stored.
 */
export async function postDriverLocationRepo(
  tripId: string,
  driverUserId: string,
  input: PostLocationInput,
  now: Date = new Date()
): Promise<{ updatedAt: string }> {
  const limit = await getRateLimiter().consume(
    `tracking-ping:${driverUserId}`,
    1,
    PING_MIN_INTERVAL_MS
  );
  if (!limit.allowed) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Location updates are limited to one every 3 seconds.',
      429,
      {
        retryAfterSeconds: limit.retryAfterSeconds,
      }
    );
  }

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: {
      id: true,
      status: true,
      booking: { select: { driverProfileId: true, driverProfile: { select: { userId: true } } } },
    },
  });
  if (!trip) throw new NotFoundError('Trip not found');
  if (trip.booking.driverProfile.userId !== driverUserId) {
    throw new ForbiddenError('Only the assigned driver can share location for this trip');
  }
  if (!isTrackableTripStatus(trip.status)) {
    throw new ConflictError('Location can only be shared while the trip is active');
  }
  if (!isPlausibleDriverPosition(input.lat, input.lng)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Position is outside the Jabalpur service area. Check your device location settings.',
      422
    );
  }
  const recordedAt = input.recordedAt ? new Date(input.recordedAt) : now;
  if (!isRecordedAtAcceptable(recordedAt, now)) {
    throw new AppError('VALIDATION_ERROR', 'Position timestamp is too old or in the future.', 422);
  }

  const data = {
    driverProfileId: trip.booking.driverProfileId,
    lat: input.lat,
    lng: input.lng,
    accuracyM: input.accuracyM ?? null,
    headingDeg: input.headingDeg ?? null,
    speedMps: input.speedMps ?? null,
    recordedAt,
  };
  const row = await prisma.tripLiveLocation.upsert({
    where: { tripId: trip.id },
    create: { tripId: trip.id, ...data },
    update: data,
  });
  return { updatedAt: row.updatedAt.toISOString() };
}

/**
 * Customer view of the driver's position. Scoped to the booking owner (404 otherwise).
 * Never includes the driver's phone number.
 */
export async function getTripTrackingForCustomerRepo(
  tripId: string,
  customerUserId: string,
  now: Date = new Date()
): Promise<TrackingDto> {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, booking: { customerUserId } },
    select: {
      status: true,
      liveLocation: true,
      booking: { select: { pickupLat: true, pickupLng: true } },
    },
  });
  if (!trip) throw new NotFoundError('Trip not found');
  if (!isTrackableTripStatus(trip.status)) return { active: false };

  const { pickupLat, pickupLng } = trip.booking;
  const pickup =
    pickupLat !== null && pickupLng !== null && isInJabalpur(pickupLat, pickupLng)
      ? { lat: pickupLat, lng: pickupLng }
      : null;
  const loc = trip.liveLocation;
  if (!loc) return { active: true, tripStatus: trip.status, driver: null, pickup, eta: null };

  let eta: TrackingDto['eta'] = null;
  if (pickup) {
    const e = estimateEta({ lat: loc.lat, lng: loc.lng }, pickup, getEnv().ETA_AVG_SPEED_KMPH);
    eta = { minutes: e.etaMinutes, distanceKm: e.distanceKm, etaApproximate: true };
  }
  return {
    active: true,
    tripStatus: trip.status,
    driver: {
      lat: loc.lat,
      lng: loc.lng,
      headingDeg: loc.headingDeg,
      updatedAt: loc.updatedAt.toISOString(),
      stale: isStale(loc.updatedAt, now),
    },
    pickup,
    eta,
  };
}
