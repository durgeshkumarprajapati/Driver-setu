import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { getAdminOperationsReconciliation } from '@/modules/administration';
import {
  getDriverEarningsSummary,
  getDriverPeriodEarnings,
  listDriverPayoutHistory,
} from '@/modules/driver';
import { registerCustomer, registerDriver } from '@/modules/identity';
import {
  createPaymentForCompletedTrip,
  initiateRefund,
  processPaymentWebhook,
  TestPaymentProvider,
} from '@/modules/payment';
import { prisma } from '@/shared/database/prisma';

describe('Phase 12 driver earnings ledger & reconciliation integration (PostgreSQL)', () => {
  const testMobiles = ['+919901210001', '+919901210002', '+919901210003'];

  async function cleanup() {
    await prisma.driverEarningLedgerEntry.deleteMany({
      where: { driverProfile: { user: { normalizedMobile: { in: testMobiles } } } },
    });
    await prisma.payment.deleteMany({
      where: { customer: { normalizedMobile: { in: testMobiles } } },
    });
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

  it('records immutable earning ledger entry on payment capture and isolates driver views', async () => {
    const cust = await registerCustomer({
      fullName: 'P12 Customer',
      mobileNumber: '+919901210001',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const drv1 = await registerDriver({
      fullName: 'P12 Driver 1',
      mobileNumber: '+919901210002',
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const drv2 = await registerDriver({
      fullName: 'P12 Driver 2',
      mobileNumber: '+919901210003',
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });

    const drv1Profile = await prisma.driverProfile.findUniqueOrThrow({
      where: { userId: drv1.user.id },
    });

    const now = new Date();
    const booking = await prisma.booking.create({
      data: {
        bookingRef: `BK-P12-${Date.now()}`,
        customerUserId: cust.user.id,
        driverProfileId: drv1Profile.id,
        bookingType: 'HOURLY',
        status: 'ACCEPTED',
        pickupAddressText: 'Bandra',
        pickupCity: 'Jabalpur',
        scheduledStartAt: now,
        scheduledEndAt: new Date(now.getTime() + 7_200_000),
        durationHours: 2,
      },
    });
    const trip = await prisma.trip.create({
      data: { bookingId: booking.id, status: 'TRIP_COMPLETED', completedAt: now },
    });

    const payment = await createPaymentForCompletedTrip(
      cust.user.id,
      { tripId: trip.id, idempotencyKey: `idem-p12-${trip.id}` },
      'corr-p12-1'
    );

    const providerPaymentId = `pay_test_${Date.now()}`;
    const rawWebhook = JSON.stringify({
      id: `evt_p12_${Date.now()}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: providerPaymentId,
            order_id: payment.providerOrderId,
            amount: payment.amountPaise,
            currency: 'INR',
          },
        },
      },
    });
    const sig = TestPaymentProvider.signTestWebhook(rawWebhook);

    await processPaymentWebhook(rawWebhook, sig, null, 'corr-p12-2');
    // Duplicate webhook replay does not duplicate ledger entry
    await processPaymentWebhook(rawWebhook, sig, null, 'corr-p12-3');

    const earnings1 = await getDriverEarningsSummary(drv1.user.id);
    expect(earnings1.entryCount).toBe(1);
    expect(earnings1.totalGrossPaise).toBe(payment.amountPaise);
    expect(earnings1.totalCommissionPaise + earnings1.totalNetEarningsPaise).toBe(
      earnings1.totalGrossPaise
    );
    expect(earnings1.pendingSettlementPaise).toBe(earnings1.totalNetEarningsPaise);

    // Driver 2 isolation
    // Dashboard tiles: ledger rows created just now count toward today / this week / this month,
    // net of commission, flagged as demo data, and never leak into another driver's totals.
    const period1 = await getDriverPeriodEarnings(drv1.user.id);
    expect(period1.todayPaise).toBe(earnings1.totalNetEarningsPaise);
    expect(period1.weekPaise).toBe(earnings1.totalNetEarningsPaise);
    expect(period1.monthPaise).toBe(earnings1.totalNetEarningsPaise);
    expect(period1.monthGrossPaise).toBe(earnings1.totalGrossPaise);
    expect(period1.monthCommissionPaise).toBe(earnings1.totalCommissionPaise);
    expect(period1.includesDemoData).toBe(true);
    const period2 = await getDriverPeriodEarnings(drv2.user.id);
    expect(period2).toMatchObject({
      todayPaise: 0,
      weekPaise: 0,
      monthPaise: 0,
      includesDemoData: false,
    });

    const earnings2 = await getDriverEarningsSummary(drv2.user.id);
    expect(earnings2.entryCount).toBe(0);
    expect(earnings2.totalNetEarningsPaise).toBe(0);

    const payouts1 = await listDriverPayoutHistory(drv1.user.id);
    expect(payouts1.pendingSettlementPaise).toBe(earnings1.totalNetEarningsPaise);
    expect(payouts1.payouts).toHaveLength(0);

    const recon = await getAdminOperationsReconciliation();
    expect(recon.capturedPaymentCount).toBeGreaterThanOrEqual(1);
    expect(recon.pendingSettlementCount).toBeGreaterThanOrEqual(1);
    expect(recon.originalEarningsCount).toBeGreaterThanOrEqual(1);

    // Partial refund appends immutable REFUND_ADJUSTMENT without mutating original EARNING
    const originalEntry = earnings1.entries[0]!;
    expect(originalEntry.entryType).toBe('EARNING');
    expect(originalEntry.isDemoDerived).toBe(true);
    expect(originalEntry.pricingSettingKey).toBe('pricing.demo.platform_commission_bps');

    const partialRefundPaise = Math.floor(payment.amountPaise / 2);
    const refundIdem = `ref-idem-${payment.id}`;
    await initiateRefund(
      cust.user.id,
      payment.id,
      {
        amountPaise: partialRefundPaise,
        reason: 'Partial trip refund',
        idempotencyKey: refundIdem,
      },
      'corr-p12-refund-1'
    );
    // Replay same idempotencyKey -> no duplicate adjustment
    await initiateRefund(
      cust.user.id,
      payment.id,
      {
        amountPaise: partialRefundPaise,
        reason: 'Partial trip refund',
        idempotencyKey: refundIdem,
      },
      'corr-p12-refund-2'
    );

    const afterRefund = await getDriverEarningsSummary(drv1.user.id);
    // refund adjustments reduce the period tiles as well
    expect((await getDriverPeriodEarnings(drv1.user.id)).monthPaise).toBe(
      afterRefund.totalNetEarningsPaise
    );
    expect(afterRefund.entryCount).toBe(2);
    const earningRow = afterRefund.entries.find((e) => e.entryType === 'EARNING')!;
    const adjRow = afterRefund.entries.find((e) => e.entryType === 'REFUND_ADJUSTMENT')!;
    expect(earningRow.driverNetPaise).toBe(originalEntry.driverNetPaise);
    expect(adjRow.parentEntryId).toBe(earningRow.id);
    expect(adjRow.driverNetPaise).toBeLessThan(0);
    expect(afterRefund.originalEarningsPaise).toBe(originalEntry.driverNetPaise);
    expect(afterRefund.refundAdjustmentsPaise).toBe(adjRow.driverNetPaise);
    expect(afterRefund.totalNetEarningsPaise).toBe(
      originalEntry.driverNetPaise + adjRow.driverNetPaise
    );

    const reconAfter = await getAdminOperationsReconciliation();
    expect(reconAfter.refundAdjustmentCount).toBeGreaterThanOrEqual(1);
    expect(reconAfter.refundAdjustmentNetPaise).toBeLessThan(0);
    expect(reconAfter.demoDerivedNetPaise).toBeGreaterThanOrEqual(0);
  });
});
