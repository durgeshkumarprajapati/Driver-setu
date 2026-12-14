import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingRequest, driverAcceptBooking } from '@/modules/booking';
import { createDriverAvailability } from '@/modules/driver';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { inMemoryRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import { getTripTrackingForCustomer, postDriverLocation } from '@/modules/tracking';
import { estimateEta } from '@/modules/tracking/domain';
import {
  completeTrip,
  getCustomerTripPin,
  transitionDriverTripStatus,
  verifyTripStartPin,
} from '@/modules/trip';
import { prisma } from '@/shared/database/prisma';
import { getEnv } from '@/shared/env';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors';

describe('live driver tracking (PostgreSQL)', () => {
  const mobiles = ['+919902010001', '+919902010002', '+919902010003', '+919902010004'];
  const PICKUP = { lat: 23.1815, lng: 79.9864 };
  const DRIVER_POS = { lat: 23.2215, lng: 79.9864 }; // ~4.4 km north

  async function cleanup() {
    await prisma.driverEarningLedgerEntry.deleteMany({
      where: { payment: { customer: { normalizedMobile: { in: mobiles } } } },
    });
    await prisma.payment.deleteMany({ where: { customer: { normalizedMobile: { in: mobiles } } } });
    await prisma.booking.deleteMany({
      where: {
        OR: [
          { customer: { normalizedMobile: { in: mobiles } } },
          { driverProfile: { user: { normalizedMobile: { in: mobiles } } } },
        ],
      },
    });
    await prisma.user.deleteMany({ where: { normalizedMobile: { in: mobiles } } });
  }

  beforeEach(async () => {
    inMemoryRateLimiter.clear();
    await cleanup();
  });
  afterAll(async () => {
    await cleanup();
  });

  async function setup(opts: { pinned?: boolean } = {}) {
    const pinned = opts.pinned ?? true;
    const cust = await registerCustomer({
      fullName: 'Track Customer',
      mobileNumber: mobiles[0]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const otherCust = await registerCustomer({
      fullName: 'Track Other Customer',
      mobileNumber: mobiles[1]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const drv = await registerDriver({
      fullName: 'Track Driver',
      mobileNumber: mobiles[2]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const otherDrv = await registerDriver({
      fullName: 'Track Other Driver',
      mobileNumber: mobiles[3]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const profile = await prisma.driverProfile.update({
      where: { userId: drv.user.id },
      data: { isPublicVisible: true, isOperationallyEligible: true },
    });
    const start = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await createDriverAvailability(drv.user.id, {
      startAt: start.toISOString(),
      endAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      status: 'AVAILABLE',
    });
    const booking = await createBookingRequest(
      cust.user.id,
      {
        driverProfileId: profile.id,
        bookingType: 'HOURLY',
        pickupAddressText: 'Wright Town',
        pickupCity: 'Jabalpur',
        ...(pinned ? { pickupLat: PICKUP.lat, pickupLng: PICKUP.lng } : {}),
        scheduledStartAt: new Date(start.getTime() + 3_600_000).toISOString(),
        durationHours: 2,
        idempotencyKey: `track-book-${Date.now()}`,
      },
      'tr-b'
    );
    await driverAcceptBooking(drv.user.id, booking.id, 'tr-a');
    const trip = await prisma.trip.findUniqueOrThrow({ where: { bookingId: booking.id } });
    return { cust, otherCust, drv, otherDrv, trip };
  }

  it('stores a ping for the assigned driver while en route and upserts a single row', async () => {
    const { drv, trip } = await setup();
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    await postDriverLocation(trip.id, drv.user.id, { ...DRIVER_POS, accuracyM: 12 });
    inMemoryRateLimiter.clear();
    await postDriverLocation(trip.id, drv.user.id, { lat: 23.2, lng: 79.99 });
    const rows = await prisma.tripLiveLocation.findMany({ where: { tripId: trip.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.lat).toBeCloseTo(23.2, 5);
    expect(rows[0]!.accuracyM).toBeNull();
  });

  it('rejects a driver who is not assigned to the trip', async () => {
    const { drv, otherDrv, trip } = await setup();
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    await expect(postDriverLocation(trip.id, otherDrv.user.id, DRIVER_POS)).rejects.toThrow(
      ForbiddenError
    );
    await expect(postDriverLocation('no-such-trip', drv.user.id, DRIVER_POS)).rejects.toThrow(
      NotFoundError
    );
    expect(await prisma.tripLiveLocation.count({ where: { tripId: trip.id } })).toBe(0);
  });

  it('rejects pings (409) while the trip is not active', async () => {
    const { drv, trip } = await setup();
    await expect(postDriverLocation(trip.id, drv.user.id, DRIVER_POS)).rejects.toThrow(
      ConflictError
    );
  });

  it('rate-limits to one ping per 3 seconds per driver (429)', async () => {
    const { drv, trip } = await setup();
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    await postDriverLocation(trip.id, drv.user.id, DRIVER_POS);
    const err = await postDriverLocation(trip.id, drv.user.id, DRIVER_POS).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(429);
  });

  it('rejects out-of-area positions and bad timestamps with 422', async () => {
    const { drv, trip } = await setup();
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    const cases = [
      { lat: 28.6, lng: 77.2 }, // Delhi
      { ...DRIVER_POS, recordedAt: new Date(Date.now() + 10 * 60_000).toISOString() },
      { ...DRIVER_POS, recordedAt: new Date(Date.now() - 10 * 60_000).toISOString() },
    ];
    for (const input of cases) {
      inMemoryRateLimiter.clear();
      const err = await postDriverLocation(trip.id, drv.user.id, input).catch((e) => e);
      expect((err as AppError).statusCode).toBe(422);
    }
    expect(await prisma.tripLiveLocation.count({ where: { tripId: trip.id } })).toBe(0);
  });

  it('customer read is scoped to the booking owner and returns ETA numbers without driver phone', async () => {
    const { cust, otherCust, drv, trip } = await setup();
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    await postDriverLocation(trip.id, drv.user.id, DRIVER_POS);

    const view = await getTripTrackingForCustomer(trip.id, cust.user.id);
    expect(view.active).toBe(true);
    expect(view.driver?.lat).toBeCloseTo(DRIVER_POS.lat, 5);
    expect(view.driver?.stale).toBe(false);
    expect(view.pickup).toEqual(PICKUP);
    const expected = estimateEta(DRIVER_POS, PICKUP, getEnv().ETA_AVG_SPEED_KMPH);
    expect(view.eta).toEqual({
      minutes: expected.etaMinutes,
      distanceKm: expected.distanceKm,
      etaApproximate: true,
    });
    expect(view.eta!.minutes).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(view)).not.toContain(mobiles[2]!);

    await expect(getTripTrackingForCustomer(trip.id, otherCust.user.id)).rejects.toThrow(
      NotFoundError
    );
  });

  it('flags a stale position and omits ETA when the pickup is not pinned', async () => {
    const { cust, drv, trip } = await setup({ pinned: false });
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    await postDriverLocation(trip.id, drv.user.id, DRIVER_POS);
    const later = new Date(Date.now() + 3 * 60_000);
    const view = await getTripTrackingForCustomer(trip.id, cust.user.id, later);
    expect(view.driver?.stale).toBe(true);
    expect(view.pickup).toBeNull();
    expect(view.eta).toBeNull();
  });

  it('returns active:false before the trip starts and after it completes, and deletes the row on completion', async () => {
    const { cust, drv, trip } = await setup();
    expect(await getTripTrackingForCustomer(trip.id, cust.user.id)).toEqual({ active: false });

    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    await postDriverLocation(trip.id, drv.user.id, DRIVER_POS);
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_ARRIVED', 'c2');
    await verifyTripStartPin(trip.id, drv.user.id, await getCustomerTripPin(cust.user.id), 'c3');
    expect(await prisma.tripLiveLocation.count({ where: { tripId: trip.id } })).toBe(1);

    await completeTrip(trip.id, drv.user.id, 'c4');
    expect(await prisma.tripLiveLocation.count({ where: { tripId: trip.id } })).toBe(0);
    expect(await getTripTrackingForCustomer(trip.id, cust.user.id)).toEqual({ active: false });
    inMemoryRateLimiter.clear();
    await expect(postDriverLocation(trip.id, drv.user.id, DRIVER_POS)).rejects.toThrow(
      ConflictError
    );
  });

  it('stores the pickup pin on the booking', async () => {
    const { trip } = await setup();
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: trip.bookingId } });
    expect(booking.pickupLat).toBeCloseTo(PICKUP.lat, 6);
    expect(booking.pickupLng).toBeCloseTo(PICKUP.lng, 6);
  });
});
