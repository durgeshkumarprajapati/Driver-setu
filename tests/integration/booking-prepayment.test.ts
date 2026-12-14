import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  customerCancelBooking,
  driverAcceptBooking,
  driverRejectBooking,
  listDriverBookings,
} from '@/modules/booking';
import { createDriverAvailability } from '@/modules/driver';
import { registerCustomer, registerDriver } from '@/modules/identity';
import {
  expireUnpaidPrepaidBookings,
  refundPrepaymentForBooking,
  settlePrepaymentOnTripCompletionInTx,
} from '@/modules/payment/infrastructure/prepayment-repository';
import { prisma } from '@/shared/database/prisma';

/**
 * Full-fare prepayment policy: unpaid prepaid bookings are invisible to (and not acceptable by) the
 * driver; full refund when the driver declines or the customer cancels; unpaid ones expire; a captured
 * prepayment becomes the trip's Payment and the driver's earning when the trip completes.
 * Bookings are inserted with prepayRequired directly because tests run with the test payment provider
 * (online checkout needs live Razorpay), so prepayRequired is not set by the create API here.
 */
describe('booking prepayment (PostgreSQL)', () => {
  const mobiles = ['+919900440001', '+919900440002'];

  async function cleanup() {
    await prisma.driverEarningLedgerEntry.deleteMany({
      where: { payment: { customer: { normalizedMobile: { in: mobiles } } } },
    });
    await prisma.payment.deleteMany({ where: { customer: { normalizedMobile: { in: mobiles } } } });
    await prisma.bookingPrepayment.deleteMany({
      where: { booking: { customer: { normalizedMobile: { in: mobiles } } } },
    });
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

  beforeEach(cleanup);
  afterAll(cleanup);

  async function setup() {
    const cust = await registerCustomer({
      fullName: 'Prepay Customer',
      mobileNumber: mobiles[0]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const drv = await registerDriver({
      fullName: 'Prepay Driver',
      mobileNumber: mobiles[1]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const profile = await prisma.driverProfile.update({
      where: { userId: drv.user.id },
      data: {
        displayName: 'Prepay Driver',
        experienceYears: 4,
        languagesSpoken: ['en'],
        transmissionExpertise: ['MANUAL'],
        isPublicVisible: true,
        isOperationallyEligible: true,
      },
    });
    const start = new Date(Date.now() + 3 * 60 * 60 * 1000);
    await createDriverAvailability(drv.user.id, {
      startAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      endAt: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
      status: 'AVAILABLE',
    });
    return { cust, drv, profile, start };
  }

  async function prepaidBooking(
    customerUserId: string,
    driverProfileId: string,
    start: Date,
    ref: string,
    prepayment: 'none' | 'created' | 'captured'
  ) {
    const booking = await prisma.booking.create({
      data: {
        bookingRef: ref,
        customerUserId,
        driverProfileId,
        bookingType: 'HOURLY',
        status: 'REQUESTED',
        pickupAddressText: '1 Test Road',
        pickupCity: 'Jabalpur',
        scheduledStartAt: start,
        scheduledEndAt: new Date(start.getTime() + 2 * 60 * 60 * 1000),
        durationHours: 2,
        preferredPaymentMethod: 'ONLINE',
        prepayRequired: true,
      },
    });
    if (prepayment !== 'none') {
      await prisma.bookingPrepayment.create({
        data: {
          bookingId: booking.id,
          customerUserId,
          amountPaise: 60000,
          provider: 'razorpay',
          providerOrderId: `order_${ref}`,
          providerPaymentId: prepayment === 'captured' ? `pay_${ref}` : null,
          status: prepayment === 'captured' ? 'CAPTURED' : 'CREATED',
          capturedAt: prepayment === 'captured' ? new Date() : null,
          pricingSnapshotJson: {
            baseHourlyPaise: 30000,
            durationHours: 2,
            baseAmountPaise: 60000,
            isDemoPricing: true,
            settingKey: 'pricing.demo.city_hourly_base_paise',
          },
        },
      });
    }
    return booking;
  }

  it('hides unpaid prepaid bookings from the driver and refuses to accept them', async () => {
    const { cust, drv, profile, start } = await setup();
    const unpaid = await prepaidBooking(cust.user.id, profile.id, start, 'BK-PP-1', 'created');

    expect((await listDriverBookings(drv.user.id)).map((b) => b.id)).not.toContain(unpaid.id);
    await expect(driverAcceptBooking(drv.user.id, unpaid.id, 'corr-pp-1')).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('shows a captured prepaid booking to the driver, who can accept it', async () => {
    const { cust, drv, profile, start } = await setup();
    const paid = await prepaidBooking(cust.user.id, profile.id, start, 'BK-PP-2', 'captured');

    const listed = (await listDriverBookings(drv.user.id)).find((b) => b.id === paid.id);
    expect(listed?.prepay).toBe('PAID');
    const accepted = await driverAcceptBooking(drv.user.id, paid.id, 'corr-pp-2');
    expect(accepted.status).toBe('ACCEPTED');
  });

  it('refunds in full when the driver declines', async () => {
    const { cust, drv, profile, start } = await setup();
    const paid = await prepaidBooking(cust.user.id, profile.id, start, 'BK-PP-3', 'captured');

    await driverRejectBooking(drv.user.id, paid.id, 'Not available', 'corr-pp-3');
    const p = await prisma.bookingPrepayment.findUniqueOrThrow({ where: { bookingId: paid.id } });
    expect(p.status).toBe('REFUNDED');
    expect(p.providerRefundId).toMatch(/^rfnd_/);
    expect(p.refundedAt).not.toBeNull();
  });

  it('refunds in full when the customer cancels, even after the driver accepted', async () => {
    const { cust, drv, profile, start } = await setup();
    const paid = await prepaidBooking(cust.user.id, profile.id, start, 'BK-PP-4', 'captured');
    await driverAcceptBooking(drv.user.id, paid.id, 'corr-pp-4a');

    await customerCancelBooking(cust.user.id, paid.id, undefined, 'corr-pp-4b');
    const p = await prisma.bookingPrepayment.findUniqueOrThrow({ where: { bookingId: paid.id } });
    expect(p.status).toBe('REFUNDED');
    // A second refund request is a no-op, never a double refund
    expect(await refundPrepaymentForBooking(paid.id, 'again')).toBe('NONE');
  });

  it('expires unpaid prepaid bookings after the payment window and keeps paid ones', async () => {
    const { cust, profile, start } = await setup();
    const unpaid = await prepaidBooking(cust.user.id, profile.id, start, 'BK-PP-5', 'created');
    const paid = await prepaidBooking(
      cust.user.id,
      profile.id,
      new Date(start.getTime() + 6 * 60 * 60 * 1000),
      'BK-PP-6',
      'captured'
    );

    const later = new Date(Date.now() + 31 * 60 * 1000);
    expect(await expireUnpaidPrepaidBookings(later, cust.user.id)).toBe(1);

    expect((await prisma.booking.findUniqueOrThrow({ where: { id: unpaid.id } })).status).toBe(
      'CANCELLED'
    );
    expect(
      (await prisma.bookingPrepayment.findUniqueOrThrow({ where: { bookingId: unpaid.id } })).status
    ).toBe('EXPIRED');
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe(
      'REQUESTED'
    );
  });

  it('turns the captured prepayment into the trip payment and driver earning at completion', async () => {
    const { cust, drv, profile, start } = await setup();
    const paid = await prepaidBooking(cust.user.id, profile.id, start, 'BK-PP-7', 'captured');
    await driverAcceptBooking(drv.user.id, paid.id, 'corr-pp-7');
    const trip = await prisma.trip.findUniqueOrThrow({ where: { bookingId: paid.id } });

    // No earning exists before the trip completes
    expect(await prisma.driverEarningLedgerEntry.count({ where: { tripId: trip.id } })).toBe(0);

    await prisma.$transaction((tx) =>
      settlePrepaymentOnTripCompletionInTx(tx, { bookingId: paid.id, tripId: trip.id })
    );
    // Idempotent
    await prisma.$transaction((tx) =>
      settlePrepaymentOnTripCompletionInTx(tx, { bookingId: paid.id, tripId: trip.id })
    );

    const payment = await prisma.payment.findUniqueOrThrow({ where: { tripId: trip.id } });
    expect(payment.status).toBe('CAPTURED');
    expect(payment.amountPaise).toBe(60000);
    expect(payment.providerPaymentId).toBe('pay_BK-PP-7');
    const entries = await prisma.driverEarningLedgerEntry.findMany({ where: { tripId: trip.id } });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.grossAmountPaise).toBe(60000);
  });
});
