import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingRequest, driverAcceptBooking } from '@/modules/booking';
import { createDriverAvailability } from '@/modules/driver';
import { registerCustomer, registerDriver } from '@/modules/identity';
import {
  completeTrip,
  getCustomerTripPin,
  getTripDetailForCustomer,
  getTripDetailForDriver,
  regenerateCustomerTripPin,
  transitionDriverTripStatus,
  verifyTripStartPin,
} from '@/modules/trip';
import { prisma } from '@/shared/database/prisma';
import { AppError, ConflictError, ForbiddenError, UnauthorizedError } from '@/shared/errors';

describe('trip execution with the customers fixed trip PIN (PostgreSQL)', () => {
  const testMobiles = ['+919900440001', '+919900440002', '+919900440003'];

  async function cleanup() {
    await prisma.booking.deleteMany({
      where: {
        OR: [
          { customer: { normalizedMobile: { in: testMobiles } } },
          { driverProfile: { user: { normalizedMobile: { in: testMobiles } } } },
        ],
      },
    });
    await prisma.user.deleteMany({
      where: { normalizedMobile: { in: testMobiles } },
    });
  }

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
  });

  async function setupAcceptedTrip() {
    const cust = await registerCustomer({
      fullName: 'Trip Customer',
      mobileNumber: '+919900440001',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const otherCust = await registerCustomer({
      fullName: 'Other Customer',
      mobileNumber: '+919900440002',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const drv = await registerDriver({
      fullName: 'Trip Driver',
      mobileNumber: '+919900440003',
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });

    const profile = await prisma.driverProfile.update({
      where: { userId: drv.user.id },
      data: { isPublicVisible: true, isOperationallyEligible: true },
    });

    const start = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const end = new Date(Date.now() + 48 * 60 * 60 * 1000);
    await createDriverAvailability(drv.user.id, {
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      status: 'AVAILABLE',
    });

    const booking = await createBookingRequest(
      cust.user.id,
      {
        driverProfileId: profile.id,
        bookingType: 'HOURLY',
        pickupAddressText: '14th Road, Bandra West',
        pickupCity: 'Jabalpur',
        scheduledStartAt: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
        durationHours: 4,
        idempotencyKey: `trip-test-${Date.now()}`,
      },
      'corr-book'
    );

    await driverAcceptBooking(drv.user.id, booking.id, 'corr-accept');

    const trip = await prisma.trip.findUnique({ where: { bookingId: booking.id } });
    expect(trip).not.toBeNull();

    return { cust, otherCust, drv, trip: trip! };
  }

  const wrongPin = (pin: string) => (pin === '1111' ? '2222' : '1111');

  it('runs the full trip: fixed PIN starts it, no code is needed to complete it, with isolation and concurrency protection', async () => {
    const { cust, otherCust, drv, trip } = await setupAcceptedTrip();

    // Cannot skip ahead: arriving requires en-route; starting requires arrival; completing requires start
    await expect(
      transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_ARRIVED', 'c1')
    ).rejects.toThrow(ConflictError);
    const pin = await getCustomerTripPin(cust.user.id);
    expect(pin).toMatch(/^\d{4}$/);
    await expect(verifyTripStartPin(trip.id, drv.user.id, pin, 'c2')).rejects.toThrow(
      ConflictError
    );
    await expect(completeTrip(trip.id, drv.user.id, 'c2b')).rejects.toThrow(ConflictError);

    const enRoute = await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c3');
    expect(enRoute.status).toBe('DRIVER_EN_ROUTE');
    const arrived = await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_ARRIVED', 'c4');
    expect(arrived.status).toBe('DRIVER_ARRIVED');

    // Isolation: strangers cannot read the trip; the PIN is visible only to the owning customer
    await expect(getTripDetailForCustomer(trip.id, otherCust.user.id)).rejects.toThrow(
      ForbiddenError
    );
    await expect(getTripDetailForDriver(trip.id, otherCust.user.id)).rejects.toThrow(
      ForbiddenError
    );
    expect((await getTripDetailForCustomer(trip.id, cust.user.id)).tripPin).toBe(pin);
    expect((await getTripDetailForDriver(trip.id, drv.user.id)).tripPin).toBeNull();

    // The PIN is fixed: reading it again gives the same value (nothing is generated per trip)
    expect(await getCustomerTripPin(cust.user.id)).toBe(pin);

    // Wrong PIN is rejected and recorded; the trip does not start
    await expect(verifyTripStartPin(trip.id, drv.user.id, wrongPin(pin), 'c5')).rejects.toThrow(
      UnauthorizedError
    );
    expect((await getTripDetailForDriver(trip.id, drv.user.id)).status).toBe('DRIVER_ARRIVED');

    // Only the assigned driver may start it
    await expect(verifyTripStartPin(trip.id, otherCust.user.id, pin, 'c6')).rejects.toThrow(
      ForbiddenError
    );

    // Concurrent starts with the right PIN: exactly one succeeds
    const concurrent = await Promise.allSettled([
      verifyTripStartPin(trip.id, drv.user.id, pin, 'c7a'),
      verifyTripStartPin(trip.id, drv.user.id, pin, 'c7b'),
    ]);
    expect(concurrent.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(concurrent.filter((r) => r.status === 'rejected')).toHaveLength(1);

    // Once started the customer no longer sees the PIN, and the trip cannot be "restarted"
    const started = await getTripDetailForCustomer(trip.id, cust.user.id);
    expect(started.status).toBe('TRIP_IN_PROGRESS');
    expect(started.tripPin).toBeNull();
    expect(started.startedAt).not.toBeNull();
    await expect(verifyTripStartPin(trip.id, drv.user.id, pin, 'c8')).rejects.toThrow(
      ConflictError
    );

    // Completing needs NO code, and only the assigned driver can do it
    await expect(completeTrip(trip.id, otherCust.user.id, 'c9a')).rejects.toThrow(ForbiddenError);
    const completed = await completeTrip(trip.id, drv.user.id, 'c9');
    expect(completed.status).toBe('TRIP_COMPLETED');
    expect(completed.completedAt).not.toBeNull();

    // Idempotent: completing again changes nothing
    const again = await completeTrip(trip.id, drv.user.id, 'c10');
    expect(again.completedAt).toBe(completed.completedAt);
    expect(completed.events.filter((e) => e.eventType === 'TRIP_COMPLETED')).toHaveLength(1);
    expect(again.events.filter((e) => e.eventType === 'TRIP_COMPLETED')).toHaveLength(1);

    // The customer's PIN survives the trip unchanged (fixed per customer)
    expect(await getCustomerTripPin(cust.user.id)).toBe(pin);
  });

  it('changing the PIN invalidates the old one immediately and gives a different fixed value', async () => {
    const { cust, drv, trip } = await setupAcceptedTrip();
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'p1');
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_ARRIVED', 'p2');

    const oldPin = await getCustomerTripPin(cust.user.id);
    const newPin = await regenerateCustomerTripPin(cust.user.id);
    expect(newPin).toMatch(/^\d{4}$/);
    expect(newPin).not.toBe(oldPin);
    expect(await getCustomerTripPin(cust.user.id)).toBe(newPin);

    await expect(verifyTripStartPin(trip.id, drv.user.id, oldPin, 'p3')).rejects.toThrow(
      UnauthorizedError
    );
    expect((await verifyTripStartPin(trip.id, drv.user.id, newPin, 'p4')).status).toBe(
      'TRIP_IN_PROGRESS'
    );
  });

  it('locks starting after repeated wrong PINs, even for the right PIN, until the customer changes it', async () => {
    const { cust, drv, trip } = await setupAcceptedTrip();
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'l1');
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_ARRIVED', 'l2');
    const pin = await getCustomerTripPin(cust.user.id);

    for (let i = 0; i < 5; i += 1) {
      await expect(
        verifyTripStartPin(trip.id, drv.user.id, wrongPin(pin), `l-bad-${i}`)
      ).rejects.toThrow(UnauthorizedError);
    }
    // Locked: the correct PIN is refused too (429), so a guesser gains nothing from the lock
    const locked = await verifyTripStartPin(trip.id, drv.user.id, pin, 'l3').catch((e) => e);
    expect(locked).toBeInstanceOf(AppError);
    expect((locked as AppError).statusCode).toBe(429);
    expect((await getTripDetailForDriver(trip.id, drv.user.id)).status).toBe('DRIVER_ARRIVED');

    // The customer changing their PIN lifts the lock (they are present and in control)
    const newPin = await regenerateCustomerTripPin(cust.user.id);
    expect((await verifyTripStartPin(trip.id, drv.user.id, newPin, 'l4')).status).toBe(
      'TRIP_IN_PROGRESS'
    );
  });
});
