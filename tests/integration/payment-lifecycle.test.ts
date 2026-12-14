import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingRequest, driverAcceptBooking } from '@/modules/booking';
import { createDriverAvailability } from '@/modules/driver';
import { provisionAdminAccount, registerCustomer, registerDriver } from '@/modules/identity';
import {
  createPaymentForCompletedTrip,
  getPaymentDetailForActor,
  initiateRefund,
  processPaymentWebhook,
  TestPaymentProvider,
  verifyCustomerPayment,
} from '@/modules/payment';
import {
  completeTrip,
  getCustomerTripPin,
  transitionDriverTripStatus,
  verifyTripStartPin,
} from '@/modules/trip';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, ForbiddenError, UnauthorizedError } from '@/shared/errors';

describe('payments, Razorpay verification, webhooks & refunds integration (PostgreSQL)', () => {
  const testMobiles = ['+919900550001', '+919900550002', '+919900550003', '+919900550004'];

  async function cleanup() {
    await prisma.driverEarningLedgerEntry.deleteMany({
      where: { payment: { customer: { normalizedMobile: { in: testMobiles } } } },
    });
    await prisma.payment.deleteMany({
      where: { customer: { normalizedMobile: { in: testMobiles } } },
    });
    await prisma.paymentWebhookEvent.deleteMany({
      where: { eventId: { startsWith: 'evt_test_' } },
    });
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

  async function setupCompletedTrip() {
    const cust = await registerCustomer({
      fullName: 'Pay Customer',
      mobileNumber: '+919900550001',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const otherCust = await registerCustomer({
      fullName: 'Other Pay Customer',
      mobileNumber: '+919900550002',
      password: 'Password123',
      preferredLocale: 'en',
    });
    const drv = await registerDriver({
      fullName: 'Pay Driver',
      mobileNumber: '+919900550003',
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
        pickupAddressText: 'Bandra West',
        pickupCity: 'Jabalpur',
        scheduledStartAt: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
        durationHours: 4,
        idempotencyKey: `pay-book-${Date.now()}`,
      },
      'corr-b'
    );
    await driverAcceptBooking(drv.user.id, booking.id, 'corr-a');
    const trip = await prisma.trip.findUniqueOrThrow({ where: { bookingId: booking.id } });

    return { cust, otherCust, drv, trip };
  }

  it('blocks payment before trip completion, verifies payment, handles webhook replay & refunds', async () => {
    const { cust, otherCust, drv, trip } = await setupCompletedTrip();

    // Cannot pay before TRIP_COMPLETED
    await expect(
      createPaymentForCompletedTrip(
        cust.user.id,
        { tripId: trip.id, idempotencyKey: 'pay-early-1234' },
        'c1'
      )
    ).rejects.toThrow(ConflictError);

    // Complete the trip
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c2');
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_ARRIVED', 'c3');
    await verifyTripStartPin(trip.id, drv.user.id, await getCustomerTripPin(cust.user.id), 'c4');
    await completeTrip(trip.id, drv.user.id, 'c5');

    // Create payment on server (29900 * 4 = 119600 paise)
    const payment = await createPaymentForCompletedTrip(
      cust.user.id,
      { tripId: trip.id, idempotencyKey: 'pay-idem-123456' },
      'c8'
    );
    expect(payment.amountPaise).toBe(119600);
    expect(payment.status).toBe('PENDING');
    expect(payment.providerOrderId).toBeDefined();

    // Idempotent replay returns same payment
    const replay = await createPaymentForCompletedTrip(
      cust.user.id,
      { tripId: trip.id, idempotencyKey: 'pay-idem-123456' },
      'c8b'
    );
    expect(replay.id).toBe(payment.id);

    // Cross-customer isolation
    await expect(getPaymentDetailForActor(payment.id, otherCust.user.id, false)).rejects.toThrow(
      ForbiddenError
    );

    // Invalid checkout signature rejected
    await expect(
      verifyCustomerPayment(
        cust.user.id,
        payment.id,
        {
          providerOrderId: payment.providerOrderId!,
          providerPaymentId: 'pay_test_999',
          providerSignature: 'invalid_sig',
        },
        'c9'
      )
    ).rejects.toThrow(UnauthorizedError);

    // Valid webhook captures payment & replay is ignored safely
    const rawWebhook = JSON.stringify({
      id: `evt_test_${Date.now()}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_test_${Date.now()}`,
            order_id: payment.providerOrderId,
            amount: payment.amountPaise,
            currency: 'INR',
          },
        },
      },
    });
    const whSig = TestPaymentProvider.signTestWebhook(rawWebhook);

    // Tampered webhook signature rejected
    await expect(processPaymentWebhook(rawWebhook, 'bad_sig', null, 'c10')).rejects.toThrow(
      UnauthorizedError
    );

    const wh1 = await processPaymentWebhook(rawWebhook, whSig, null, 'c11');
    expect(wh1).toEqual({ processed: true, duplicate: false });

    const wh2 = await processPaymentWebhook(rawWebhook, whSig, null, 'c12');
    expect(wh2).toEqual({ processed: true, duplicate: true });

    const captured = await getPaymentDetailForActor(payment.id, cust.user.id, false);
    expect(captured.status).toBe('CAPTURED');

    // Admin initiates partial & final refunds
    const admin = await provisionAdminAccount(
      {
        fullName: 'Finance Admin',
        email: 'finadmin@example.com',
        mobileNumber: '+919900550004',
        password: 'AdminPassword123',
      },
      null
    );

    const partial = await initiateRefund(
      admin.id,
      payment.id,
      { amountPaise: 50000, reason: 'Partial adjustment', idempotencyKey: 'ref-12345678' },
      'c13'
    );
    expect(partial.status).toBe('PARTIALLY_REFUNDED');
    expect(partial.refundedPaise).toBe(50000);

    // Over-refund rejected
    await expect(
      initiateRefund(
        admin.id,
        payment.id,
        { amountPaise: 70000, idempotencyKey: 'ref-over-12345' },
        'c14'
      )
    ).rejects.toThrow(ConflictError);

    // Exact remaining refund succeeds
    const full = await initiateRefund(
      admin.id,
      payment.id,
      { amountPaise: 69600, idempotencyKey: 'ref-final-1234' },
      'c15'
    );
    expect(full.status).toBe('REFUNDED');
    expect(full.refundedPaise).toBe(119600);
  });
});
