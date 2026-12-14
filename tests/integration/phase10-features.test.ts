import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { completeCustomerOnboarding, getCustomerOnboardingState } from '@/modules/customer';
import { getDriverPerformanceSummary } from '@/modules/driver';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';

describe('Phase 10 onboarding & driver performance integration (PostgreSQL)', () => {
  const testMobiles = ['+919901010001', '+919901010002'];

  async function cleanup() {
    await prisma.booking.deleteMany({
      where: { customer: { normalizedMobile: { in: testMobiles } } },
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

  it('completes customer onboarding atomically with optional vehicle and location', async () => {
    const cust = await registerCustomer({
      fullName: 'Initial Name',
      mobileNumber: '+919901010001',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });

    const initial = await getCustomerOnboardingState(cust.user.id);
    expect(initial.onboardingCompletedAt).toBeNull();

    const completed = await completeCustomerOnboarding(cust.user.id, {
      fullName: 'Rhea Sharma',
      defaultCity: 'Jabalpur',
      preferredLocale: 'hi',
      emailNotifications: true,
      smsNotifications: false,
      whatsappNotifications: true,
      vehicle: {
        nickname: 'City Car',
        makeModel: 'Honda City',
        registrationNumber: 'MH 02 AB 5544',
        transmission: 'AUTOMATIC',
        category: 'SEDAN',
        fuelType: 'PETROL',
        isDefault: true,
      },
      location: {
        label: 'HOME',
        addressLine1: '10 Marine Drive',
        city: 'Jabalpur',
        state: 'Madhya Pradesh',
        country: 'IN',
        pinCode: '482001',
        isDefault: true,
      },
    });

    expect(completed.fullName).toBe('Rhea Sharma');
    expect(completed.defaultCity).toBe('Jabalpur');
    expect(completed.preferredLocale).toBe('hi');
    expect(completed.onboardingCompletedAt).not.toBeNull();
    expect(completed.vehicleCount).toBe(1);
    expect(completed.savedLocationCount).toBe(1);
  });

  it('aggregates real driver performance metrics and excludes HIDDEN reviews', async () => {
    const cust = await registerCustomer({
      fullName: 'Review Customer',
      mobileNumber: '+919901010001',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const drv = await registerDriver({
      fullName: 'Perf Driver',
      mobileNumber: '+919901010002',
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });

    const drvProfile = await prisma.driverProfile.findUniqueOrThrow({
      where: { userId: drv.user.id },
    });

    const now = new Date();
    const b1 = await prisma.booking.create({
      data: {
        bookingRef: `BK-P10-1-${Date.now()}`,
        customerUserId: cust.user.id,
        driverProfileId: drvProfile.id,
        bookingType: 'HOURLY',
        status: 'ACCEPTED',
        pickupAddressText: 'Colaba',
        pickupCity: 'Jabalpur',
        scheduledStartAt: now,
        scheduledEndAt: new Date(now.getTime() + 3_600_000),
        durationHours: 1,
      },
    });
    const t1 = await prisma.trip.create({
      data: { bookingId: b1.id, status: 'TRIP_COMPLETED', completedAt: now },
    });
    await prisma.tripReview.create({
      data: {
        tripId: t1.id,
        bookingId: b1.id,
        customerUserId: cust.user.id,
        driverProfileId: drvProfile.id,
        rating: 5,
        comment: 'Smooth drive',
        moderationStatus: 'PUBLISHED',
      },
    });

    const b2 = await prisma.booking.create({
      data: {
        bookingRef: `BK-P10-2-${Date.now()}`,
        customerUserId: cust.user.id,
        driverProfileId: drvProfile.id,
        bookingType: 'HOURLY',
        status: 'ACCEPTED',
        pickupAddressText: 'Dadar',
        pickupCity: 'Jabalpur',
        scheduledStartAt: new Date(now.getTime() + 7_200_000),
        scheduledEndAt: new Date(now.getTime() + 10_800_000),
        durationHours: 1,
      },
    });
    const t2 = await prisma.trip.create({
      data: { bookingId: b2.id, status: 'TRIP_COMPLETED', completedAt: now },
    });
    await prisma.tripReview.create({
      data: {
        tripId: t2.id,
        bookingId: b2.id,
        customerUserId: cust.user.id,
        driverProfileId: drvProfile.id,
        rating: 1,
        comment: 'Hidden spam',
        moderationStatus: 'HIDDEN',
      },
    });

    const perf = await getDriverPerformanceSummary(drv.user.id);
    expect(perf.completedTrips).toBe(2);
    expect(perf.publishedReviewCount).toBe(1);
    expect(perf.averageRating).toBe(5);
    expect(perf.ratingBreakdown[5]).toBe(1);
    expect(perf.ratingBreakdown[1]).toBe(0);
    expect(perf.recentReviews).toHaveLength(1);
  });
});
