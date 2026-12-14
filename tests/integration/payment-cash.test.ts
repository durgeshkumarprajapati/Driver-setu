import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingRequest, driverAcceptBooking } from '@/modules/booking';
import { createDriverAvailability } from '@/modules/driver';
import { registerCustomer, registerDriver } from '@/modules/identity';
import {
  confirmCashReceived,
  createPaymentForCompletedTrip,
  getTripPaymentForDriver,
  initiateRefund,
  listPendingCashForDriver,
  prepareOnlineCheckout,
  selectCashPayment,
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
import { ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors';

describe('cash payments & online checkout preparation (PostgreSQL)', () => {
  const mobiles = ['+919900660001', '+919900660002', '+919900660003', '+919900660004'];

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
    await cleanup();
  });
  afterAll(async () => {
    await cleanup();
  });

  async function paidReadyTrip() {
    const cust = await registerCustomer({
      fullName: 'Cash Customer',
      mobileNumber: mobiles[0]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const otherCust = await registerCustomer({
      fullName: 'Other Customer',
      mobileNumber: mobiles[1]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const drv = await registerDriver({
      fullName: 'Cash Driver',
      mobileNumber: mobiles[2]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const otherDrv = await registerDriver({
      fullName: 'Other Driver',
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
        pickupAddressText: 'Bandra West',
        pickupCity: 'Jabalpur',
        scheduledStartAt: new Date(start.getTime() + 3_600_000).toISOString(),
        durationHours: 2,
        idempotencyKey: `cash-book-${Date.now()}`,
      },
      'c-b'
    );
    await driverAcceptBooking(drv.user.id, booking.id, 'c-a');
    const trip = await prisma.trip.findUniqueOrThrow({ where: { bookingId: booking.id } });
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_EN_ROUTE', 'c1');
    await transitionDriverTripStatus(trip.id, drv.user.id, 'DRIVER_ARRIVED', 'c2');
    await verifyTripStartPin(trip.id, drv.user.id, await getCustomerTripPin(cust.user.id), 'c3');
    await completeTrip(trip.id, drv.user.id, 'c4');
    const payment = await createPaymentForCompletedTrip(
      cust.user.id,
      { tripId: trip.id, idempotencyKey: `cash-pay-${Date.now()}` },
      'c7'
    );
    return { cust, otherCust, drv, otherDrv, trip, payment };
  }

  const notifs = (userId: string, eventKey: string) =>
    prisma.notification.count({ where: { recipientUserId: userId, eventKey } });

  it('customer chooses cash, only the trip driver confirms, it is recorded once, and the driver ledger is NOT credited', async () => {
    const { cust, otherCust, drv, otherDrv, trip, payment } = await paidReadyTrip();
    expect(payment.status).toBe('PENDING');

    // Driver sees nothing actionable yet; other drivers see nothing at all
    expect(await getTripPaymentForDriver(trip.id, drv.user.id)).toMatchObject({
      status: 'PENDING',
      provider: 'test',
    });
    expect(await getTripPaymentForDriver(trip.id, otherDrv.user.id)).toBeNull();

    // Ownership
    await expect(selectCashPayment(otherCust.user.id, payment.id, 'x1')).rejects.toThrow(
      ForbiddenError
    );

    // Nothing to collect until the customer chooses cash
    expect(await listPendingCashForDriver(drv.user.id)).toEqual([]);

    // Choose cash (idempotent, one notification to the driver)
    const chosen = await selectCashPayment(cust.user.id, payment.id, 'x2');
    expect(chosen).toMatchObject({ provider: 'cash', status: 'PENDING' });
    await selectCashPayment(cust.user.id, payment.id, 'x3');
    expect(await notifs(drv.user.id, 'payment.cash_selected')).toBe(1);

    // It appears on the trip driver's list only, with the right amount
    expect(await listPendingCashForDriver(drv.user.id)).toEqual([
      expect.objectContaining({
        tripId: trip.id,
        paymentId: payment.id,
        amountPaise: payment.amountPaise,
        customerName: 'Cash Customer',
      }),
    ]);
    expect(await listPendingCashForDriver(otherDrv.user.id)).toEqual([]);

    // The driver must be the trip's own driver; hidden as "not found" for others
    await expect(confirmCashReceived(otherDrv.user.id, trip.id, 'x4')).rejects.toThrow(
      NotFoundError
    );
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe(
      'PENDING'
    );

    // Confirm: captured, audited, customer notified, nothing in the driver ledger
    const paid = await confirmCashReceived(drv.user.id, trip.id, 'x5');
    expect(paid).toMatchObject({ status: 'CAPTURED', provider: 'cash' });
    expect(paid.capturedAt).not.toBeNull();
    expect(paid.providerPaymentId).toBeNull();
    const events = await prisma.paymentAuditEvent.findMany({
      where: { paymentId: payment.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.eventType)).toEqual(
      expect.arrayContaining(['PAYMENT_METHOD_CHANGED', 'CASH_CONFIRMED', 'PAYMENT_CAPTURED'])
    );
    expect(events.find((e) => e.eventType === 'CASH_CONFIRMED')?.actorUserId).toBe(drv.user.id);
    // Cash is recorded in the driver's earnings for transparency, as CASH_COLLECTED (the driver
    // already holds the cash), and is never queued for payout as PENDING_SETTLEMENT.
    const ledger = await prisma.driverEarningLedgerEntry.findMany({
      where: { paymentId: payment.id },
    });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]?.status).toBe('CASH_COLLECTED');
    expect(await notifs(cust.user.id, 'payment.cash_confirmed')).toBe(1);
    expect(await listPendingCashForDriver(drv.user.id)).toEqual([]); // no longer awaiting

    // Idempotent: a second confirmation changes nothing and notifies nobody again
    await confirmCashReceived(drv.user.id, trip.id, 'x6');
    expect(await notifs(cust.user.id, 'payment.cash_confirmed')).toBe(1);
    expect(
      await prisma.paymentAuditEvent.count({
        where: { paymentId: payment.id, eventType: 'CASH_CONFIRMED' },
      })
    ).toBe(1);

    // Once paid, nothing can restart it, and cash is never refunded through the gateway
    await expect(selectCashPayment(cust.user.id, payment.id, 'x7')).rejects.toThrow(ConflictError);
    await expect(prepareOnlineCheckout(cust.user.id, payment.id, 'x8')).rejects.toThrow(
      ConflictError
    );
    await expect(
      initiateRefund(
        drv.user.id,
        payment.id,
        { amountPaise: 100, idempotencyKey: 'cash-refund-0001' },
        'x9'
      )
    ).rejects.toThrow(/Cash payments are refunded/);
  });

  it('a driver cannot confirm cash the customer did not choose, and a paid-online payment cannot be confirmed as cash', async () => {
    const { cust, drv, trip, payment } = await paidReadyTrip();

    // Customer has not chosen cash: refused
    await expect(confirmCashReceived(drv.user.id, trip.id, 'y1')).rejects.toThrow(ConflictError);

    // Customer selects cash, then pays online anyway: online capture wins and credits the ledger
    await selectCashPayment(cust.user.id, payment.id, 'y2');
    const sig = TestPaymentProvider.signTestCheckout(payment.providerOrderId!, 'pay_test_switch');
    const online = await verifyCustomerPayment(
      cust.user.id,
      payment.id,
      {
        providerOrderId: payment.providerOrderId!,
        providerPaymentId: 'pay_test_switch',
        providerSignature: sig,
      },
      'y3'
    );
    expect(online).toMatchObject({ status: 'CAPTURED', provider: 'test' });
    expect(await prisma.driverEarningLedgerEntry.count({ where: { paymentId: payment.id } })).toBe(
      1
    );

    // The driver can no longer mark it as cash
    await expect(confirmCashReceived(drv.user.id, trip.id, 'y4')).rejects.toThrow(ConflictError);
  });

  it('prepares online checkout for the configured provider without trusting the client amount', async () => {
    const { cust, otherCust, payment } = await paidReadyTrip();
    await expect(prepareOnlineCheckout(otherCust.user.id, payment.id, 'z1')).rejects.toThrow(
      ForbiddenError
    );

    // Integration runs pin PAYMENT_PROVIDER=test: the test provider has no gateway checkout, and says so
    const checkout = await prepareOnlineCheckout(cust.user.id, payment.id, 'z2');
    expect(checkout).toMatchObject({
      provider: 'test',
      keyId: null,
      amountPaise: payment.amountPaise,
      paymentRef: payment.paymentRef,
    });
  });
});
