import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { getAnalyticsReport } from '@/modules/administration/application/analytics-service';
import { prisma } from '@/shared/database/prisma';
import {
  cleanupByMobiles,
  createBooking,
  createCompletedTrip,
  createDriver,
  createRefundWithAdjustment,
  createUser,
} from './settlement-fixtures';

const MOBILES = ['+919901050001', '+919901050002', '+919901050003'];

// A fixed historic day keeps the assertions exact even when the database holds other data.
const D15 = new Date('2020-03-15T10:00:00Z'); // 15:30 IST on 2020-03-15
const D14 = new Date('2020-03-14T10:00:00Z');
const D15_LATE = new Date('2020-03-15T19:00:00Z'); // 00:30 IST on 2020-03-16

const DAY15 = { preset: 'custom' as const, from: '2020-03-15', to: '2020-03-15' };

describe('admin analytics (PostgreSQL)', () => {
  beforeEach(async () => {
    await cleanupByMobiles(MOBILES);
  });
  afterAll(async () => {
    await cleanupByMobiles(MOBILES);
  });

  async function seed() {
    const cust = await createUser(MOBILES[0]!, 'CUSTOMER', 'Analytics Customer', D15);
    const dp1 = await createDriver(MOBILES[1]!, 'Analytics Driver One', { createdAt: D15 });
    const dp2 = await createDriver(MOBILES[2]!, 'Analytics Driver Demo', {
      isDemoData: true,
      createdAt: D15,
    });
    const base = { customerId: cust.id, at: D15 };

    const b1 = await createCompletedTrip({
      ...base,
      driverProfileId: dp1.profileId,
      method: 'online',
      amountPaise: 100_000,
      paymentStatus: 'PARTIALLY_REFUNDED',
      refundedPaise: 20_000,
    });
    await createRefundWithAdjustment({
      paymentId: b1.paymentId,
      tripId: b1.tripId,
      parentEntryId: b1.entryId!,
      driverProfileId: dp1.profileId,
      amountPaise: 20_000,
      at: D15,
    });
    await createCompletedTrip({
      ...base,
      driverProfileId: dp1.profileId,
      method: 'cash',
      amountPaise: 60_000,
    });
    // demo-flagged trip on the demo driver
    await createCompletedTrip({
      ...base,
      driverProfileId: dp2.profileId,
      method: 'online',
      amountPaise: 40_000,
      demo: true,
    });
    const cancelled = await createBooking({
      ...base,
      driverProfileId: dp1.profileId,
      status: 'CANCELLED',
    });
    const rejected = await createBooking({
      ...base,
      driverProfileId: dp1.profileId,
      status: 'REJECTED',
    });
    const requested = await createBooking({
      ...base,
      driverProfileId: dp1.profileId,
      status: 'REQUESTED',
    });

    const prepay = (
      bookingId: string,
      status: 'REFUNDED' | 'EXPIRED' | 'CAPTURED',
      captured: boolean
    ) =>
      prisma.bookingPrepayment.create({
        data: {
          bookingId,
          customerUserId: cust.id,
          amountPaise: 100_000,
          status,
          provider: 'razorpay',
          pricingSnapshotJson: {},
          capturedAt: captured ? D15 : null,
          refundedAt: status === 'REFUNDED' ? D15 : null,
          createdAt: D15,
        },
      });
    await prepay(cancelled.id, 'REFUNDED', true);
    await prepay(rejected.id, 'EXPIRED', false);
    await prepay(requested.id, 'CAPTURED', true);

    // previous period (2020-03-14): one completed online trip
    await createCompletedTrip({
      customerId: cust.id,
      at: D14,
      driverProfileId: dp1.profileId,
      method: 'online',
      amountPaise: 50_000,
    });
    // 00:30 IST on 03-16 must not land in the 03-15 bucket
    await createBooking({
      customerId: cust.id,
      driverProfileId: dp1.profileId,
      at: D15_LATE,
      status: 'REQUESTED',
    });
    return { dp1, dp2 };
  }

  it('computes exact KPIs with demo data included', async () => {
    const baseline = await getAnalyticsReport({ ...DAY15, includeDemo: '1' });
    expect(baseline.isEmpty).toBe(true);
    const baseSnapshot = baseline.snapshot;

    await seed();
    const r = await getAnalyticsReport({ ...DAY15, includeDemo: '1' });
    const k = r.kpis;

    expect(k.bookingsRequested).toBe(6);
    expect(k.bookingsAccepted).toBe(3);
    expect(k.bookingsCompleted).toBe(3);
    expect(k.bookingsCancelled).toBe(1);
    expect(k.bookingsRejected).toBe(1);
    expect(k.completionRate).toBeCloseTo(0.6, 10);

    expect(k.gmvPaise).toBe(200_000);
    expect(k.cashPaise).toBe(60_000);
    expect(k.cashTrips).toBe(1);
    expect(k.onlinePaise).toBe(140_000);
    expect(k.onlineTrips).toBe(2);
    expect(k.averageFarePaise).toBe(66_667);

    expect(k.refundsPaise).toBe(20_000);
    expect(k.refundsCount).toBe(1);
    // 15000 + 9000 + 6000 earned, minus 3000 reversed by the refund adjustment
    expect(k.commissionPaise).toBe(27_000);
    // online net only: 85000 + 34000 - 17000
    expect(k.driverNetPayablePaise).toBe(102_000);

    expect(k.newCustomers).toBe(1);
    expect(k.newDrivers).toBe(2);
    expect(k.activeDrivers).toBe(2);
    expect(k.prepayPaid).toBe(2);
    expect(k.prepayRefunded).toBe(1);
    expect(k.prepayExpired).toBe(1);

    // snapshot figures: unpaid online net (85000 + 34000 - 17000) and cash commission 9000
    expect(
      r.snapshot.pendingSettlementLiabilityPaise - baseSnapshot.pendingSettlementLiabilityPaise
    ).toBe(
      102_000 + 42_500 // plus the previous-period trip's net (50000 - 7500)
    );
    expect(r.snapshot.cashCommissionDuePaise - baseSnapshot.cashCommissionDuePaise).toBe(9_000);

    expect(r.bookingsByStatus).toEqual([
      { status: 'REQUESTED', count: 1 },
      { status: 'ACCEPTED', count: 3 },
      { status: 'REJECTED', count: 1 },
      { status: 'CANCELLED', count: 1 },
    ]);

    // previous period (03-14): one booking, one 50000 trip, 7500 commission
    expect(r.previousRange).toEqual({ from: '2020-03-14', to: '2020-03-14' });
    expect(r.previous.bookingsRequested).toBe(1);
    expect(r.previous.gmvPaise).toBe(50_000);
    expect(r.deltas.gmvPaise).toBe(300);
    expect(r.deltas.bookingsRequested).toBe(500);
    expect(r.deltas.refundsPaise).toBeNull();

    expect(r.isEmpty).toBe(false);
  });

  it('excludes demo-flagged rows when demo data is off', async () => {
    await seed();
    const r = await getAnalyticsReport({ ...DAY15, includeDemo: '0' });
    const k = r.kpis;
    expect(r.includeDemo).toBe(false);
    expect(k.bookingsRequested).toBe(5);
    expect(k.bookingsAccepted).toBe(2);
    expect(k.bookingsCompleted).toBe(2);
    expect(k.gmvPaise).toBe(160_000);
    expect(k.onlinePaise).toBe(100_000);
    expect(k.onlineTrips).toBe(1);
    expect(k.commissionPaise).toBe(21_000);
    expect(k.driverNetPayablePaise).toBe(68_000);
    expect(k.newDrivers).toBe(1);
    expect(k.activeDrivers).toBe(1);
    expect(r.topByTrips.map((t) => t.name)).toEqual(['Analytics Driver One']);
  });

  it('ranks top drivers and buckets the daily series in IST', async () => {
    const { dp1, dp2 } = await seed();
    const r = await getAnalyticsReport({
      preset: 'custom',
      from: '2020-03-14',
      to: '2020-03-16',
      includeDemo: '1',
    });

    expect(r.topByTrips.map((t) => [t.driverProfileId, t.completedTrips])).toEqual([
      [dp1.profileId, 3],
      [dp2.profileId, 1],
    ]);
    // net incl. cash and the negative adjustment: 85000 + 51000 - 17000 + 42500 ; demo driver 34000
    expect(r.topByEarnings.map((t) => [t.driverProfileId, t.netEarningsPaise])).toEqual([
      [dp1.profileId, 161_500],
      [dp2.profileId, 34_000],
    ]);

    expect(r.daily.map((d) => d.date)).toEqual(['2020-03-14', '2020-03-15', '2020-03-16']);
    expect(r.daily[0]).toEqual({
      date: '2020-03-14',
      bookings: 1,
      completed: 1,
      gmvPaise: 50_000,
      commissionPaise: 7_500,
    });
    expect(r.daily[1]).toEqual({
      date: '2020-03-15',
      bookings: 6,
      completed: 3,
      gmvPaise: 200_000,
      commissionPaise: 27_000,
    });
    expect(r.daily[2]).toEqual({
      date: '2020-03-16',
      bookings: 1,
      completed: 0,
      gmvPaise: 0,
      commissionPaise: 0,
    });
  });

  it('reports an empty period without errors and rejects bad ranges', async () => {
    const r = await getAnalyticsReport({
      preset: 'custom',
      from: '2019-01-01',
      to: '2019-01-07',
      includeDemo: '1',
    });
    expect(r.isEmpty).toBe(true);
    expect(r.kpis.completionRate).toBeNull();
    expect(r.kpis.averageFarePaise).toBe(0);
    expect(r.daily).toHaveLength(7);
    expect(r.topByTrips).toEqual([]);
    await expect(
      getAnalyticsReport({ preset: 'custom', from: '2019-01-01', to: '2020-03-01' })
    ).rejects.toThrow(/366/);
  });
});
