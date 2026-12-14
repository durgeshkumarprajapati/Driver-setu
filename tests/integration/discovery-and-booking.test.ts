import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createBookingRequest,
  customerCancelBooking,
  driverAcceptBooking,
  driverRejectBooking,
  getBookingByIdForActor,
} from '@/modules/booking';
import { searchEligibleDrivers } from '@/modules/discovery';
import { createDriverAvailability, deleteDriverAvailability } from '@/modules/driver';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { createCustomerVehicle, deleteCustomerVehicle } from '@/modules/vehicle';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, ForbiddenError } from '@/shared/errors';

describe('discovery, availability & booking integration (PostgreSQL)', () => {
  const testMobiles = ['+919900330001', '+919900330002', '+919900330003'];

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

  async function setupEligibleDriver() {
    const drv = await registerDriver({
      fullName: 'Test Eligible Driver',
      mobileNumber: '+919900330003',
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });

    const profile = await prisma.driverProfile.update({
      where: { userId: drv.user.id },
      data: {
        displayName: 'Test Eligible Driver',
        experienceYears: 5,
        languagesSpoken: ['en', 'mr'],
        transmissionExpertise: ['MANUAL', 'AUTOMATIC'],
        isPublicVisible: true,
        isOperationallyEligible: true,
      },
    });

    const start = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const end = new Date(Date.now() + 48 * 60 * 60 * 1000);
    await createDriverAvailability(drv.user.id, {
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      status: 'AVAILABLE',
    });

    return { drv, profile, start, end };
  }

  it('prevents overlapping driver availability windows via PostgreSQL GiST constraint', async () => {
    const { drv, start } = await setupEligibleDriver();

    const overlapStart = new Date(start.getTime() + 60 * 60 * 1000);
    const overlapEnd = new Date(start.getTime() + 4 * 60 * 60 * 1000);

    await expect(
      createDriverAvailability(drv.user.id, {
        startAt: overlapStart.toISOString(),
        endAt: overlapEnd.toISOString(),
        status: 'UNAVAILABLE',
      })
    ).rejects.toThrow(ConflictError);
  });

  it('searches only eligible drivers and hides private fields', async () => {
    const { profile } = await setupEligibleDriver();
    const res = await searchEligibleDrivers({ city: 'Jabalpur', page: 1, pageSize: 10 });
    const found = res.drivers.find((d) => d.driverProfileId === profile.id);
    expect(found).toBeDefined();
    expect((found as unknown as Record<string, unknown>).mobileNumber).toBeUndefined();
  });

  it('enforces idempotency, concurrent booking conflict protection, and ownership isolation', async () => {
    const { drv, profile, start } = await setupEligibleDriver();
    const cust1 = await registerCustomer({
      fullName: 'Customer One',
      mobileNumber: '+919900330001',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const cust2 = await registerCustomer({
      fullName: 'Customer Two',
      mobileNumber: '+919900330002',
      password: 'Password123',
      preferredLocale: 'en',
    });

    const slotStart = new Date(start.getTime() + 60 * 60 * 1000).toISOString();

    // Concurrent booking attempts for the exact same driver & time window
    const results = await Promise.allSettled([
      createBookingRequest(
        cust1.user.id,
        {
          driverProfileId: profile.id,
          bookingType: 'HOURLY',
          pickupAddressText: '10 FC Road',
          pickupCity: 'Jabalpur',
          scheduledStartAt: slotStart,
          durationHours: 3,
          idempotencyKey: 'idem-cust1-0001',
        },
        'corr-1'
      ),
      createBookingRequest(
        cust2.user.id,
        {
          driverProfileId: profile.id,
          bookingType: 'HOURLY',
          pickupAddressText: '20 JM Road',
          pickupCity: 'Jabalpur',
          scheduledStartAt: slotStart,
          durationHours: 3,
          idempotencyKey: 'idem-cust2-0001',
        },
        'corr-2'
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect(((rejected[0] as PromiseRejectedResult).reason as ConflictError).statusCode).toBe(409);

    const winnerBooking = (
      fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof createBookingRequest>>>
    ).value;
    const winnerCustomerId =
      winnerBooking.customerName === 'Customer One' ? cust1.user.id : cust2.user.id;
    const otherCustomerId = winnerCustomerId === cust1.user.id ? cust2.user.id : cust1.user.id;
    const winnerIdemKey =
      winnerCustomerId === cust1.user.id ? 'idem-cust1-0001' : 'idem-cust2-0001';

    // Idempotent replay returns the exact same booking
    const replay = await createBookingRequest(
      winnerCustomerId,
      {
        driverProfileId: profile.id,
        bookingType: 'HOURLY',
        pickupAddressText: '10 FC Road',
        pickupCity: 'Jabalpur',
        scheduledStartAt: slotStart,
        durationHours: 3,
        idempotencyKey: winnerIdemKey,
      },
      'corr-replay'
    );
    expect(replay.id).toBe(winnerBooking.id);

    // The driver is notified exactly once about the new request (no duplicate on replay, none for
    // the booking that lost the conflict), and customers receive no "requested" notification.
    const driverRequestNotifications = await prisma.notification.findMany({
      where: { recipientUserId: drv.user.id, eventKey: 'booking.requested' },
    });
    expect(driverRequestNotifications).toHaveLength(1);
    expect(driverRequestNotifications[0]!.idempotencyKey).toBe(
      `booking.requested:${winnerBooking.id}`
    );
    expect(driverRequestNotifications[0]!.actionUrl).toBe('/driver');
    expect(
      await prisma.notification.count({
        where: {
          recipientUserId: { in: [cust1.user.id, cust2.user.id] },
          eventKey: 'booking.requested',
        },
      })
    ).toBe(0);

    // Other customer cannot read or cancel winner's booking
    await expect(getBookingByIdForActor(winnerBooking.id, otherCustomerId)).rejects.toThrow(
      ForbiddenError
    );
    await expect(
      customerCancelBooking(otherCustomerId, winnerBooking.id, undefined, 'corr-hack')
    ).rejects.toThrow(ForbiddenError);

    // Driver accepts booking, then cannot reject it
    const accepted = await driverAcceptBooking(drv.user.id, winnerBooking.id, 'corr-accept');
    expect(accepted.status).toBe('ACCEPTED');

    await expect(
      driverRejectBooking(drv.user.id, winnerBooking.id, 'Too late', 'corr-reject')
    ).rejects.toThrow(ConflictError);

    // Sequential overlapping request must reject with 409 ConflictError
    await expect(
      createBookingRequest(
        cust1.user.id,
        {
          driverProfileId: profile.id,
          bookingType: 'HOURLY',
          pickupAddressText: '30 FC Road',
          pickupCity: 'Jabalpur',
          scheduledStartAt: new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString(),
          durationHours: 2,
          idempotencyKey: 'idem-seq-overlap-1',
        },
        'corr-seq-overlap'
      )
    ).rejects.toMatchObject({ statusCode: 409 });

    // Non-overlapping slot for the same driver succeeds
    const nonOverlapping = await createBookingRequest(
      cust2.user.id,
      {
        driverProfileId: profile.id,
        bookingType: 'HOURLY',
        pickupAddressText: '40 JM Road',
        pickupCity: 'Jabalpur',
        scheduledStartAt: new Date(start.getTime() + 5 * 60 * 60 * 1000).toISOString(),
        durationHours: 2,
        idempotencyKey: 'idem-non-overlap-1',
      },
      'corr-non-overlap'
    );
    expect(nonOverlapping.status).toBe('REQUESTED');

    // Cleanup availability slot helper test
    const slots = await prisma.driverAvailability.findMany({
      where: { driverProfileId: profile.id },
      select: { id: true },
    });
    if (slots[0]) {
      await deleteDriverAvailability(drv.user.id, slots[0].id);
    }
  });

  it("stores the chosen vehicle with a snapshot, rejects other customers' vehicles, keeps history after delete", async () => {
    const { profile, start } = await setupEligibleDriver();
    const owner = await registerCustomer({
      fullName: 'Vehicle Owner',
      mobileNumber: '+919900330001',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const other = await registerCustomer({
      fullName: 'Other Customer',
      mobileNumber: '+919900330002',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const car = await createCustomerVehicle(owner.user.id, {
      nickname: 'Daily',
      makeModel: 'Honda City',
      registrationNumber: 'MH 12 AB 3456',
      transmission: 'AUTOMATIC',
      category: 'SEDAN',
      fuelType: 'PETROL',
      isDefault: true,
    });

    const base = {
      driverProfileId: profile.id,
      bookingType: 'HOURLY' as const,
      pickupAddressText: '1 MG Road',
      pickupCity: 'Jabalpur',
      durationHours: 2,
    };

    // Someone else's vehicle id is rejected as "not found", never accepted
    await expect(
      createBookingRequest(
        other.user.id,
        {
          ...base,
          scheduledStartAt: new Date(start.getTime() + 6 * 60 * 60 * 1000).toISOString(),
          vehicleId: car.id,
          idempotencyKey: 'idem-veh-other-1',
        },
        'corr-veh-other'
      )
    ).rejects.toMatchObject({ statusCode: 404 });

    const booking = await createBookingRequest(
      owner.user.id,
      {
        ...base,
        scheduledStartAt: new Date(start.getTime() + 9 * 60 * 60 * 1000).toISOString(),
        vehicleId: car.id,
        preferredPaymentMethod: 'CASH',
        idempotencyKey: 'idem-veh-own-1',
      },
      'corr-veh-own'
    );
    expect(booking.vehicleMakeModel).toBe('Honda City');
    expect(booking.vehicleRegistration).toBe('MH 12 AB 3456');
    expect(booking.vehicleTransmission).toBe('AUTOMATIC');
    expect(booking.preferredPaymentMethod).toBe('CASH');

    // Deleting the vehicle keeps the booking's snapshot readable
    await deleteCustomerVehicle(owner.user.id, car.id);
    const after = await getBookingByIdForActor(booking.id, owner.user.id);
    expect(after.vehicleMakeModel).toBe('Honda City');
    expect(after.vehicleRegistration).toBe('MH 12 AB 3456');
  });
});
