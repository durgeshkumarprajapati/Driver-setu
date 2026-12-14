import 'dotenv/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  BookingStatus,
  PaymentStatus,
  TripEventType,
  TripStatus,
} from '@/generated/prisma/client';
import {
  getCustomerBookingDetail,
  listCustomerBookingHistory,
} from '@/modules/booking/application/booking-history-service';
import { listBookingHistoryRepo } from '@/modules/booking/infrastructure/booking-history-repository';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { summarizeRefunds } from '@/modules/payment/domain/refund-tracking';
import { listCustomerRefunds } from '@/modules/payment/infrastructure/refund-tracking-repository';
import {
  buildDriverTripCsv,
  CSV_BOM,
  formatIstDateTime,
} from '@/modules/trip/domain/driver-trip-report';
import {
  getDriverTripReportRepo,
  listDriverTripReportForExportRepo,
} from '@/modules/trip/infrastructure/driver-trip-report-repository';
import { prisma } from '@/shared/database/prisma';
import { NotFoundError } from '@/shared/errors';

const MOBILES = {
  custA: '+919901030001',
  custB: '+919901030002',
  drv1: '+919901030003',
  drv2: '+919901030004',
  plain: '+919901030005',
};
const ALL_MOBILES = Object.values(MOBILES);
const DAY = 86_400_000;

describe('History, refunds & trip reports integration (PostgreSQL)', () => {
  let custA: string;
  let custB: string;
  let drv1User: string;
  let drv2User: string;
  let drv1Profile: string;
  let drv2Profile: string;
  let plainUser: string;
  const base = Date.now();
  const tag = String(base).slice(-7);
  const ref = (n: string) => `HRT-${tag}-${n}`;

  const ids: Record<string, string> = {};
  const tripIds: Record<string, string> = {};
  const paymentIds: Record<string, string> = {};

  async function cleanup() {
    const driverWhere = { driverProfile: { user: { normalizedMobile: { in: ALL_MOBILES } } } };
    await prisma.driverEarningLedgerEntry.deleteMany({
      where: { ...driverWhere, entryType: 'REFUND_ADJUSTMENT' },
    });
    await prisma.driverEarningLedgerEntry.deleteMany({ where: driverWhere });
    await prisma.payment.deleteMany({
      where: { customer: { normalizedMobile: { in: ALL_MOBILES } } },
    });
    await prisma.bookingPrepayment.deleteMany({
      where: { booking: { customer: { normalizedMobile: { in: ALL_MOBILES } } } },
    });
    await prisma.booking.deleteMany({
      where: { customer: { normalizedMobile: { in: ALL_MOBILES } } },
    });
    await prisma.user.deleteMany({ where: { normalizedMobile: { in: ALL_MOBILES } } });
  }

  async function mkBooking(opts: {
    key: string;
    customerUserId: string;
    driverProfileId: string;
    status: BookingStatus;
    dayOffset: number;
    hours?: number;
    preferred?: 'CASH' | 'ONLINE' | null;
    prepayRequired?: boolean;
    cancellationReason?: string;
    rejectionReason?: string;
  }) {
    const start = new Date(base + opts.dayOffset * DAY);
    const hours = opts.hours ?? 2;
    const b = await prisma.booking.create({
      data: {
        bookingRef: ref(opts.key),
        customerUserId: opts.customerUserId,
        driverProfileId: opts.driverProfileId,
        bookingType: 'HOURLY',
        status: opts.status,
        pickupAddressText: '15 Napier Town',
        pickupCity: 'Jabalpur',
        scheduledStartAt: start,
        scheduledEndAt: new Date(start.getTime() + hours * 3_600_000),
        durationHours: hours,
        vehicleMakeModel: 'Maruti Swift',
        vehicleRegistration: 'MP20AB1234',
        vehicleTransmission: 'MANUAL',
        preferredPaymentMethod: opts.preferred ?? null,
        prepayRequired: opts.prepayRequired ?? false,
        customerNotes: 'Please be on time',
        cancellationReason: opts.cancellationReason ?? null,
        cancelledAt: opts.status === 'CANCELLED' ? new Date() : null,
        cancelledByRole: opts.status === 'CANCELLED' ? 'CUSTOMER' : null,
        rejectionReason: opts.rejectionReason ?? null,
        respondedAt: opts.status === 'REQUESTED' || opts.status === 'CANCELLED' ? null : new Date(),
      },
    });
    ids[opts.key] = b.id;
    return b;
  }

  async function mkTrip(key: string, status: TripStatus) {
    const t = await prisma.trip.create({
      data: {
        bookingId: ids[key]!,
        status,
        completedAt: status === 'TRIP_COMPLETED' ? new Date() : null,
      },
    });
    tripIds[key] = t.id;
    return t;
  }

  async function mkTripEvent(key: string, eventType: TripEventType, at: Date) {
    await prisma.tripEvent.create({
      data: {
        tripId: tripIds[key]!,
        eventType,
        outcome: 'SUCCESS',
        correlationId: `corr-${key}-${eventType}`,
        createdAt: at,
      },
    });
  }

  async function mkPayment(
    key: string,
    customerUserId: string,
    provider: string,
    amountPaise: number,
    status: PaymentStatus = 'CAPTURED'
  ) {
    const p = await prisma.payment.create({
      data: {
        paymentRef: `PAY-HRT-${tag}-${key}`,
        tripId: tripIds[key]!,
        bookingId: ids[key]!,
        customerUserId,
        amountPaise,
        provider,
        status,
        pricingSnapshotJson: {},
        capturedAt: new Date(),
      },
    });
    paymentIds[key] = p.id;
    return p;
  }

  async function mkLedger(
    key: string,
    driverProfileId: string,
    gross: number,
    commission: number,
    net: number,
    status: 'CASH_COLLECTED' | 'PENDING_SETTLEMENT' | 'ADJUSTED' = 'PENDING_SETTLEMENT',
    extra: {
      entryType?: 'EARNING' | 'REFUND_ADJUSTMENT';
      refundId?: string;
      parentEntryId?: string;
    } = {}
  ) {
    return prisma.driverEarningLedgerEntry.create({
      data: {
        driverProfileId,
        tripId: tripIds[key]!,
        paymentId: paymentIds[key]!,
        entryType: extra.entryType ?? 'EARNING',
        refundId: extra.refundId,
        parentEntryId: extra.parentEntryId,
        grossAmountPaise: gross,
        commissionBpsSnapshot: 1500,
        commissionPaise: commission,
        driverNetPaise: net,
        status,
      },
    });
  }

  beforeAll(async () => {
    await cleanup();
  });

  beforeEach(async () => {
    await cleanup();

    const a = await registerCustomer({
      fullName: 'History Customer A',
      mobileNumber: MOBILES.custA,
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const b = await registerCustomer({
      fullName: 'History Customer B',
      mobileNumber: MOBILES.custB,
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const d1 = await registerDriver({
      fullName: 'History Driver One',
      mobileNumber: MOBILES.drv1,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const d2 = await registerDriver({
      fullName: 'History Driver Two',
      mobileNumber: MOBILES.drv2,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const plain = await registerCustomer({
      fullName: 'History Plain Customer',
      mobileNumber: MOBILES.plain,
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    custA = a.user.id;
    custB = b.user.id;
    drv1User = d1.user.id;
    drv2User = d2.user.id;
    plainUser = plain.user.id;

    const p1 = await prisma.driverProfile.update({
      where: { userId: drv1User },
      data: { displayName: 'History Driver One', experienceYears: 7 },
    });
    const p2 = await prisma.driverProfile.update({
      where: { userId: drv2User },
      data: { displayName: 'Other Pilot' },
    });
    drv1Profile = p1.id;
    drv2Profile = p2.id;

    // ---- Customer A bookings (driver 1 unless noted) --------------------------------------
    await mkBooking({
      key: 'b1',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'REQUESTED',
      dayOffset: 3,
    });
    await mkBooking({
      key: 'b2',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'ACCEPTED',
      dayOffset: 4,
    });
    await mkTrip('b2', 'ACCEPTED_PENDING_START');

    await mkBooking({
      key: 'b3',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'ACCEPTED',
      dayOffset: -2,
      preferred: 'CASH',
    });
    await mkTrip('b3', 'TRIP_IN_PROGRESS');

    // Completed CASH trip: 4 hours
    await mkBooking({
      key: 'b4',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'ACCEPTED',
      dayOffset: -3,
      hours: 4,
      preferred: 'CASH',
    });
    await mkTrip('b4', 'TRIP_COMPLETED');
    // Booking was made before the trip so the timeline is chronological
    await prisma.booking.update({
      where: { id: ids['b4']! },
      data: {
        createdAt: new Date(base - 4 * DAY),
        respondedAt: new Date(base - 4 * DAY + 3_600_000),
      },
    });
    await mkTripEvent('b4', 'TRIP_CREATED', new Date(base - 3 * DAY - 7_200_000));
    await mkTripEvent('b4', 'TRIP_STARTED', new Date(base - 3 * DAY));
    await mkTripEvent('b4', 'TRIP_COMPLETED', new Date(base - 3 * DAY + 4 * 3_600_000));
    await mkPayment('b4', custA, 'cash', 119_600);
    await mkLedger('b4', drv1Profile, 119_600, 17_940, 101_660, 'CASH_COLLECTED');

    await mkBooking({
      key: 'b5',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'CANCELLED',
      dayOffset: 7,
      cancellationReason: 'Plans changed',
    });
    await mkBooking({
      key: 'b6',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'REJECTED',
      dayOffset: 8,
      rejectionReason: 'Not available that day',
    });
    // Prepay-required booking that was never paid (must still be listed)
    await mkBooking({
      key: 'b7',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'REQUESTED',
      dayOffset: 6,
      preferred: 'ONLINE',
      prepayRequired: true,
    });
    // Another driver, accepted and upcoming
    await mkBooking({
      key: 'b9',
      customerUserId: custA,
      driverProfileId: drv2Profile,
      status: 'ACCEPTED',
      dayOffset: 5,
    });
    // Completed ONLINE trip with a partial refund + ledger adjustment: 2 hours
    await mkBooking({
      key: 'b10',
      customerUserId: custA,
      driverProfileId: drv1Profile,
      status: 'ACCEPTED',
      dayOffset: -5,
      preferred: 'ONLINE',
    });
    await mkTrip('b10', 'TRIP_COMPLETED');
    await mkPayment('b10', custA, 'test', 200_000, 'PARTIALLY_REFUNDED');
    const earning = await mkLedger(
      'b10',
      drv1Profile,
      200_000,
      30_000,
      170_000,
      'PENDING_SETTLEMENT'
    );
    const refund10 = await prisma.refund.create({
      data: {
        paymentId: paymentIds['b10']!,
        amountPaise: 20_000,
        reason: 'Partial refund for a late pickup',
        status: 'PROCESSED',
        idempotencyKey: `idem-${tag}-10`,
        processedAt: new Date(),
      },
    });
    await mkLedger('b10', drv1Profile, -20_000, -3_000, -17_000, 'ADJUSTED', {
      entryType: 'REFUND_ADJUSTMENT',
      refundId: refund10.id,
      parentEntryId: earning.id,
    });
    // A failed refund on the cash payment of b4
    await prisma.refund.create({
      data: {
        paymentId: paymentIds['b4']!,
        amountPaise: 5_000,
        reason: null,
        status: 'FAILED',
        idempotencyKey: `idem-${tag}-4`,
      },
    });

    // Prepayment refunds: one done (cancelled booking), one pending (declined booking), one that is
    // simply captured (not a refund)
    await prisma.bookingPrepayment.create({
      data: {
        bookingId: ids['b5']!,
        customerUserId: custA,
        amountPaise: 50_000,
        provider: 'test',
        status: 'REFUNDED',
        pricingSnapshotJson: {},
        capturedAt: new Date(base - 3_600_000),
        refundedAt: new Date(base),
        refundReason: 'Cancelled by customer',
        providerRefundId: `rfnd_${tag}_5`,
      },
    });
    await prisma.bookingPrepayment.create({
      data: {
        bookingId: ids['b6']!,
        customerUserId: custA,
        amountPaise: 60_000,
        provider: 'test',
        status: 'REFUND_PENDING',
        pricingSnapshotJson: {},
        capturedAt: new Date(base - 3_600_000),
        refundReason: 'Driver declined the booking',
      },
    });
    await prisma.bookingPrepayment.create({
      data: {
        bookingId: ids['b2']!,
        customerUserId: custA,
        amountPaise: 70_000,
        provider: 'test',
        status: 'CAPTURED',
        pricingSnapshotJson: {},
        capturedAt: new Date(base - 3_600_000),
      },
    });

    // ---- Customer B: one completed trip with a published review for driver 1 -----------------
    await mkBooking({
      key: 'bB',
      customerUserId: custB,
      driverProfileId: drv1Profile,
      status: 'ACCEPTED',
      dayOffset: -10,
    });
    await mkTrip('bB', 'TRIP_COMPLETED');
    await prisma.tripReview.create({
      data: {
        tripId: tripIds['bB']!,
        bookingId: ids['bB']!,
        customerUserId: custB,
        driverProfileId: drv1Profile,
        rating: 4,
        comment: 'Great drive',
      },
    });
  });

  afterAll(async () => {
    await cleanup();
  });

  // ==========================================================================================
  // (1) Customer booking history
  // ==========================================================================================
  describe('customer booking history', () => {
    const hist = (
      filters: {
        status?: 'ALL' | 'UPCOMING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'DECLINED';
        from?: string;
        to?: string;
        q?: string;
        page?: number;
      } = {}
    ) =>
      listCustomerBookingHistory(custA, {
        status: filters.status ?? 'ALL',
        from: filters.from,
        to: filters.to,
        q: filters.q,
        page: filters.page ?? 1,
      });
    const refsOf = (r: { items: Array<{ bookingRef: string }> }) =>
      r.items.map((i) => i.bookingRef).sort();

    it('lists EVERY booking of the customer (cancelled, declined, unpaid prepay included)', async () => {
      const r = await hist();
      expect(r.total).toBe(9);
      expect(refsOf(r)).toEqual(
        ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b9', 'b10'].map(ref).sort()
      );
      expect(r.pageSize).toBe(10);
      expect(r.totalPages).toBe(1);
      const unpaid = r.items.find((i) => i.bookingRef === ref('b7'))!;
      expect(unpaid.prepay).toBe('AWAITING_PAYMENT');
      expect(unpaid.displayStatus).toBe('REQUESTED');
    });

    it('filters by each status group', async () => {
      expect(refsOf(await hist({ status: 'UPCOMING' }))).toEqual(
        ['b1', 'b2', 'b7', 'b9'].map(ref).sort()
      );
      expect(refsOf(await hist({ status: 'IN_PROGRESS' }))).toEqual([ref('b3')]);
      expect(refsOf(await hist({ status: 'COMPLETED' }))).toEqual([ref('b10'), ref('b4')].sort());
      expect(refsOf(await hist({ status: 'CANCELLED' }))).toEqual([ref('b5')]);
      expect(refsOf(await hist({ status: 'DECLINED' }))).toEqual([ref('b6')]);
      const completed = await hist({ status: 'COMPLETED' });
      expect(completed.items.every((i) => i.displayStatus === 'COMPLETED')).toBe(true);
      expect(completed.items.every((i) => i.tripId !== null)).toBe(true);
    });

    it('filters by an IST date range on scheduledStartAt', async () => {
      const day = formatIstDateTime(new Date(base - 3 * DAY).toISOString()).slice(0, 10);
      expect(refsOf(await hist({ from: day, to: day }))).toEqual([ref('b4')]);

      const from = formatIstDateTime(new Date(base - 3 * DAY).toISOString()).slice(0, 10);
      const to = formatIstDateTime(new Date(base - 2 * DAY).toISOString()).slice(0, 10);
      expect(refsOf(await hist({ from, to }))).toEqual([ref('b3'), ref('b4')].sort());

      // open-ended
      const future = formatIstDateTime(new Date(base + 6 * DAY).toISOString()).slice(0, 10);
      expect(refsOf(await hist({ from: future }))).toEqual(['b5', 'b6', 'b7'].map(ref).sort());
    });

    it('combines status group and date range', async () => {
      const day = formatIstDateTime(new Date(base - 3 * DAY).toISOString()).slice(0, 10);
      expect((await hist({ status: 'CANCELLED', from: day, to: day })).total).toBe(0);
      expect((await hist({ status: 'COMPLETED', from: day, to: day })).total).toBe(1);
    });

    it('rejects invalid ranges', async () => {
      await expect(hist({ from: '2026-12-31', to: '2026-12-01' })).rejects.toThrow();
      await expect(hist({ from: '2020-01-01', to: '2026-12-01' })).rejects.toThrow();
    });

    it('searches by booking ref (case-insensitive, partial) and by driver display name', async () => {
      expect(refsOf(await hist({ q: ref('b5').toLowerCase() }))).toEqual([ref('b5')]);
      expect(refsOf(await hist({ q: `HRT-${tag}-b1` }))).toEqual([ref('b1'), ref('b10')].sort());
      expect((await hist({ q: 'driver one' })).total).toBe(8);
      expect(refsOf(await hist({ q: 'Other Pilot' }))).toEqual([ref('b9')]);
      expect((await hist({ q: 'no-such-thing-xyz' })).total).toBe(0);
    });

    it('also finds the driver by account name when no display name is set', async () => {
      await prisma.driverProfile.update({
        where: { id: drv2Profile },
        data: { displayName: null },
      });
      expect(refsOf(await hist({ q: 'History Driver Two' }))).toEqual([ref('b9')]);
    });

    it('paginates with a correct total, newest first, no duplicates or gaps', async () => {
      const seen: string[] = [];
      let lastCreated = Infinity;
      for (let page = 1; page <= 3; page += 1) {
        const r = await listBookingHistoryRepo(custA, { status: 'ALL', page }, 4);
        expect(r.total).toBe(9);
        expect(r.totalPages).toBe(3);
        expect(r.items.length).toBe(page < 3 ? 4 : 1);
        for (const it of r.items) {
          const created = Date.parse(it.createdAt);
          expect(created).toBeLessThanOrEqual(lastCreated);
          lastCreated = created;
          seen.push(it.id);
        }
      }
      expect(new Set(seen).size).toBe(9);
      // a page beyond the end is clamped to the last page
      const beyond = await listBookingHistoryRepo(custA, { status: 'ALL', page: 99 }, 4);
      expect(beyond.page).toBe(3);
      expect(beyond.items.length).toBe(1);
    });

    it('counts per filter match the item count (no join loss)', async () => {
      for (const status of [
        'UPCOMING',
        'IN_PROGRESS',
        'COMPLETED',
        'CANCELLED',
        'DECLINED',
      ] as const) {
        const r = await hist({ status });
        expect(r.items.length).toBe(r.total);
      }
    });

    it('isolates customers: another customer only sees their own bookings', async () => {
      const b = await listCustomerBookingHistory(custB, { status: 'ALL', page: 1 });
      expect(b.total).toBe(1);
      expect(b.items[0]?.bookingRef).toBe(ref('bB'));
      const none = await listCustomerBookingHistory(plainUser, { status: 'ALL', page: 1 });
      expect(none.total).toBe(0);
      expect(none.items).toEqual([]);
      // searching for someone else's ref finds nothing
      expect(
        (await listCustomerBookingHistory(custB, { status: 'ALL', q: ref('b1'), page: 1 })).total
      ).toBe(0);
    });
  });

  // ==========================================================================================
  // Booking detail
  // ==========================================================================================
  describe('customer booking detail', () => {
    const detail = (key: string, userId = custA) =>
      getCustomerBookingDetail(userId, ids[key]!, { hourlyBasePaise: 29_900 });

    it("returns 404 (NotFoundError) for someone else's booking and for unknown ids", async () => {
      await expect(detail('b1', custB)).rejects.toBeInstanceOf(NotFoundError);
      await expect(detail('b1', plainUser)).rejects.toBeInstanceOf(NotFoundError);
      await expect(detail('bB', custA)).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        getCustomerBookingDetail(custA, 'does-not-exist', { hourlyBasePaise: 1 })
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('completed cash trip: header, payment, trip, timeline order and actions', async () => {
      const d = await detail('b4');
      expect(d.booking.bookingRef).toBe(ref('b4'));
      expect(d.booking.displayStatus).toBe('COMPLETED');
      expect(d.booking.pickupAddressText).toBe('15 Napier Town');
      expect(d.booking.customerNotes).toBe('Please be on time');
      expect(d.booking.vehicleMakeModel).toBe('Maruti Swift');
      expect(d.trip?.status).toBe('TRIP_COMPLETED');
      expect(d.payment).toMatchObject({ method: 'CASH', status: 'CAPTURED', amountPaise: 119_600 });
      expect(d.fareEstimatePaise).toBe(119_600);
      expect(d.reviewRating).toBeNull();
      expect(d.actions).toEqual({
        canCancel: false,
        canReschedule: false,
        canReview: true,
        canDispute: true,
      });
      const codes = d.timeline.map((e) => e.code);
      expect(codes).toEqual([
        'BOOKING_REQUESTED',
        'BOOKING_ACCEPTED',
        'TRIP_CREATED',
        'TRIP_STARTED',
        'TRIP_COMPLETED',
      ]);
      const times = d.timeline.map((e) => Date.parse(e.at));
      expect([...times].sort((x, y) => x - y)).toEqual(times);
    });

    it('driver card exposes public info only (rating from PUBLISHED reviews, no contact/KYC)', async () => {
      const d = await detail('b4');
      expect(d.driver).toEqual({
        displayName: 'History Driver One',
        experienceYears: 7,
        ratingAverage: 4,
        reviewCount: 1,
      });
      const json = JSON.stringify(d);
      expect(json).not.toContain(MOBILES.drv1);
      expect(json).not.toContain('normalizedMobile');
      expect(json).not.toContain('kyc');

      // a hidden review no longer counts
      await prisma.tripReview.updateMany({
        where: { driverProfileId: drv1Profile },
        data: { moderationStatus: 'HIDDEN' },
      });
      const d2 = await detail('b4');
      expect(d2.driver.ratingAverage).toBeNull();
      expect(d2.driver.reviewCount).toBe(0);
    });

    it('requested / accepted bookings can be cancelled and rescheduled; fare is an estimate', async () => {
      const req = await detail('b1');
      expect(req.booking.displayStatus).toBe('REQUESTED');
      expect(req.actions).toMatchObject({ canCancel: true, canReschedule: true, canReview: false });
      expect(req.payment).toBeNull();
      expect(req.fareEstimatePaise).toBe(29_900 * 2);
      expect(req.trip).toBeNull();
      expect(req.timeline.map((e) => e.code)).toEqual(['BOOKING_REQUESTED']);

      const acc = await detail('b2');
      expect(acc.booking.displayStatus).toBe('ACCEPTED');
      expect(acc.actions.canReschedule).toBe(true);
      expect(acc.trip?.status).toBe('ACCEPTED_PENDING_START');
      // prepayment captured but trip payment does not exist yet
      expect(acc.prepayment).toMatchObject({ status: 'CAPTURED', amountPaise: 70_000 });
      expect(acc.fareEstimatePaise).toBe(70_000);
      expect(acc.refunds).toEqual([]);
    });

    it('in-progress booking is no longer changeable', async () => {
      const d = await detail('b3');
      expect(d.booking.displayStatus).toBe('IN_PROGRESS');
      expect(d.actions).toMatchObject({
        canCancel: false,
        canReschedule: false,
        canDispute: false,
      });
    });

    it('cancelled and declined bookings show reason and no actions; unpaid prepay is visible', async () => {
      const c = await detail('b5');
      expect(c.booking.displayStatus).toBe('CANCELLED');
      expect(c.booking.cancellationReason).toBe('Plans changed');
      expect(c.actions.canCancel).toBe(false);
      const cancelledEntry = c.timeline.find((e) => e.code === 'BOOKING_CANCELLED');
      expect(cancelledEntry?.reason).toBe('Plans changed');
      expect(c.timeline.map((e) => e.code)).toContain('PREPAYMENT_PAID');
      expect(c.timeline.map((e) => e.code)).toContain('PREPAYMENT_REFUNDED');

      const r = await detail('b6');
      expect(r.booking.displayStatus).toBe('DECLINED');
      expect(r.timeline.map((e) => e.code)).toEqual(
        expect.arrayContaining(['BOOKING_REQUESTED', 'BOOKING_DECLINED'])
      );
      expect(r.timeline.find((e) => e.code === 'BOOKING_DECLINED')?.reason).toBe(
        'Not available that day'
      );

      const u = await detail('b7');
      expect(u.booking.prepay).toBe('AWAITING_PAYMENT');
      expect(u.prepayment).toBeNull();
    });

    it('uses BookingAuditEvent rows when present (no duplicate transition)', async () => {
      await prisma.bookingAuditEvent.create({
        data: {
          bookingId: ids['b1']!,
          actorUserId: custA,
          fromStatus: null,
          toStatus: 'REQUESTED',
          correlationId: 'corr-audit-1',
          createdAt: new Date(base - 60_000),
        },
      });
      const d = await detail('b1');
      expect(d.timeline.filter((e) => e.code === 'BOOKING_REQUESTED')).toHaveLength(1);
      expect(d.timeline[0]?.id.startsWith('audit:')).toBe(true);
    });

    it('includes refunds of that booking only', async () => {
      const d = await detail('b5');
      expect(d.refunds).toHaveLength(1);
      expect(d.refunds[0]).toMatchObject({
        source: 'BOOKING_PREPAYMENT',
        status: 'REFUNDED',
        reasonCode: 'CUSTOMER_CANCELLED',
        amountPaise: 50_000,
      });
      const d10 = await detail('b10');
      expect(d10.refunds).toHaveLength(1);
      expect(d10.refunds[0]).toMatchObject({ source: 'PAYMENT_REFUND', status: 'REFUNDED' });
    });
  });

  // ==========================================================================================
  // (2) Refund tracking
  // ==========================================================================================
  describe('customer refund tracking', () => {
    it('merges Refund rows and BookingPrepayment refunds into normalised DTOs', async () => {
      const refunds = await listCustomerRefunds(custA);
      expect(refunds).toHaveLength(4);

      const byBooking = new Map(refunds.map((r) => [r.bookingRef, r]));
      expect(byBooking.get(ref('b5'))).toMatchObject({
        source: 'BOOKING_PREPAYMENT',
        status: 'REFUNDED',
        amountPaise: 50_000,
        reasonCode: 'CUSTOMER_CANCELLED',
        destination: 'ORIGINAL_PAYMENT_METHOD',
      });
      expect(byBooking.get(ref('b5'))?.processedAt).not.toBeNull();
      expect(byBooking.get(ref('b6'))).toMatchObject({
        source: 'BOOKING_PREPAYMENT',
        status: 'INITIATED',
        amountPaise: 60_000,
        reasonCode: 'DRIVER_DECLINED',
        processedAt: null,
      });
      expect(byBooking.get(ref('b10'))).toMatchObject({
        source: 'PAYMENT_REFUND',
        status: 'REFUNDED',
        amountPaise: 20_000,
        reasonCode: 'OTHER',
      });
      expect(byBooking.get(ref('b4'))).toMatchObject({
        source: 'PAYMENT_REFUND',
        status: 'FAILED',
        amountPaise: 5_000,
        processedAt: null,
      });
      // a merely CAPTURED prepayment (b2) is not a refund
      expect(byBooking.has(ref('b2'))).toBe(false);
    });

    it('summarises totals', async () => {
      const refunds = await listCustomerRefunds(custA);
      expect(summarizeRefunds(refunds)).toEqual({
        totalRefundedPaise: 70_000,
        pendingPaise: 60_000,
        failedPaise: 5_000,
        count: 4,
      });
    });

    it('is sorted newest first and can be scoped to one booking', async () => {
      const refunds = await listCustomerRefunds(custA);
      const times = refunds.map((r) => Date.parse(r.initiatedAt));
      expect([...times].sort((a, b) => b - a)).toEqual(times);

      const one = await listCustomerRefunds(custA, { bookingId: ids['b6']! });
      expect(one).toHaveLength(1);
      expect(one[0]?.bookingRef).toBe(ref('b6'));
    });

    it("never leaks another customer's refunds", async () => {
      expect(await listCustomerRefunds(custB)).toEqual([]);
      expect(await listCustomerRefunds(plainUser)).toEqual([]);
      // asking for A's booking while signed in as B yields nothing
      expect(await listCustomerRefunds(custB, { bookingId: ids['b5']! })).toEqual([]);
    });

    it('has an empty state for a customer without refunds', async () => {
      const refunds = await listCustomerRefunds(plainUser);
      expect(summarizeRefunds(refunds)).toEqual({
        totalRefundedPaise: 0,
        pendingPaise: 0,
        failedPaise: 0,
        count: 0,
      });
    });
  });

  // ==========================================================================================
  // (3) Driver trip report + CSV
  // ==========================================================================================
  describe('driver trip report', () => {
    const report = (
      filters: Partial<{
        from: string;
        to: string;
        status: 'ALL' | 'COMPLETED' | 'CANCELLED' | 'IN_PROGRESS';
        payment: 'ALL' | 'ONLINE' | 'CASH';
        q: string;
      }> = {},
      paging = { page: 1, pageSize: 10 },
      userId = drv1User
    ) =>
      getDriverTripReportRepo(
        userId,
        { status: filters.status ?? 'ALL', payment: filters.payment ?? 'ALL', ...filters },
        paging
      );
    const refsOf = (r: { rows: Array<{ bookingRef: string }> }) =>
      r.rows.map((x) => x.bookingRef).sort();

    it('lists accepted and cancelled trips only (not requested / declined / unpaid prepay)', async () => {
      const r = await report();
      // bB is driver 1's own completed trip (customer B reviewed it), so it belongs in the history
      expect(r.total).toBe(6);
      expect(refsOf(r)).toEqual(['b2', 'b3', 'b4', 'b5', 'b10', 'bB'].map(ref).sort());
      const byRef = new Map(r.rows.map((x) => [x.bookingRef, x]));
      expect(byRef.get(ref('b4'))?.status).toBe('COMPLETED');
      expect(byRef.get(ref('b3'))?.status).toBe('IN_PROGRESS');
      expect(byRef.get(ref('b2'))?.status).toBe('UPCOMING');
      expect(byRef.get(ref('b5'))?.status).toBe('CANCELLED');
      expect(byRef.get(ref('bB'))?.status).toBe('COMPLETED');
    });

    it('computes row money from the ledger (refund adjustments netted) and payment method', async () => {
      const r = await report();
      const byRef = new Map(r.rows.map((x) => [x.bookingRef, x]));
      expect(byRef.get(ref('b4'))).toMatchObject({
        paymentMethod: 'CASH',
        grossPaise: 119_600,
        commissionPaise: 17_940,
        netPaise: 101_660,
        earningStatus: 'CASH_COLLECTED',
        durationHours: 4,
        pickupCity: 'Jabalpur',
      });
      expect(byRef.get(ref('b10'))).toMatchObject({
        paymentMethod: 'ONLINE',
        grossPaise: 180_000,
        commissionPaise: 27_000,
        netPaise: 153_000,
        earningStatus: 'PENDING_SETTLEMENT',
      });
      expect(byRef.get(ref('b5'))).toMatchObject({
        grossPaise: 0,
        netPaise: 0,
        earningStatus: null,
      });
    });

    it('summary cards cover the whole filtered set', async () => {
      const r = await report();
      expect(r.summary).toEqual({
        trips: 6,
        completedTrips: 3,
        totalHours: 8,
        grossPaise: 299_600,
        commissionPaise: 44_940,
        netPaise: 254_660,
      });
      // summary is independent of the page size
      const paged = await report({}, { page: 1, pageSize: 2 });
      expect(paged.summary).toEqual(r.summary);
      expect(paged.rows).toHaveLength(2);
      expect(paged.totalPages).toBe(3);
      expect(paged.total).toBe(6);
    });

    it('filters by status', async () => {
      expect(refsOf(await report({ status: 'COMPLETED' }))).toEqual(
        [ref('b10'), ref('b4'), ref('bB')].sort()
      );
      expect(refsOf(await report({ status: 'CANCELLED' }))).toEqual([ref('b5')]);
      expect(refsOf(await report({ status: 'IN_PROGRESS' }))).toEqual([ref('b3')]);
      const completed = await report({ status: 'COMPLETED' });
      expect(completed.summary).toMatchObject({
        trips: 3,
        completedTrips: 3,
        totalHours: 8,
        grossPaise: 299_600,
      });
      const cancelled = await report({ status: 'CANCELLED' });
      expect(cancelled.summary).toMatchObject({ trips: 1, completedTrips: 0, grossPaise: 0 });
    });

    it('filters by payment method (actual payment, else stated preference)', async () => {
      expect(refsOf(await report({ payment: 'CASH' }))).toEqual([ref('b3'), ref('b4')].sort());
      expect(refsOf(await report({ payment: 'ONLINE' }))).toEqual([ref('b10')]);
      const cash = await report({ payment: 'CASH' });
      expect(cash.summary.grossPaise).toBe(119_600);
    });

    it('filters by IST date range and by booking-ref search', async () => {
      const day = formatIstDateTime(new Date(base - 3 * DAY).toISOString()).slice(0, 10);
      const one = await report({ from: day, to: day });
      expect(refsOf(one)).toEqual([ref('b4')]);
      expect(one.summary.netPaise).toBe(101_660);

      expect(refsOf(await report({ q: ref('b10').toLowerCase() }))).toEqual([ref('b10')]);
      expect((await report({ q: 'nothing-like-this' })).total).toBe(0);
    });

    it('orders by scheduled date, newest first, and paginates without gaps', async () => {
      const seen: string[] = [];
      for (let page = 1; page <= 3; page += 1) {
        const r = await report({}, { page, pageSize: 2 });
        seen.push(...r.rows.map((x) => x.bookingRef));
      }
      // scheduled dates: b5 +7d, b2 +4d, b3 -2d, b4 -3d, b10 -5d, bB -10d
      expect(seen).toEqual(['b5', 'b2', 'b3', 'b4', 'b10', 'bB'].map(ref));
      expect(new Set(seen).size).toBe(6);
      const times = (await report()).rows.map((x) => Date.parse(x.scheduledStartAt));
      expect([...times].sort((a, b) => b - a)).toEqual(times);
    });

    it("never leaks another driver's trips or earnings", async () => {
      const other = await report({}, { page: 1, pageSize: 10 }, drv2User);
      expect(other.total).toBe(1);
      expect(other.rows[0]?.bookingRef).toBe(ref('b9'));
      expect(other.summary).toEqual({
        trips: 1,
        completedTrips: 0,
        totalHours: 0,
        grossPaise: 0,
        commissionPaise: 0,
        netPaise: 0,
      });
      const mine = await report();
      expect(refsOf(mine)).not.toContain(ref('b9'));
      expect(refsOf(mine)).toContain(ref('bB')); // driver 1's own trip
      // searching another driver's ref finds nothing
      expect((await report({ q: ref('b9') })).total).toBe(0);
    });

    it('rejects users without a driver profile', async () => {
      await expect(report({}, { page: 1, pageSize: 10 }, custA)).rejects.toBeInstanceOf(
        NotFoundError
      );
    });

    it('rejects invalid ranges', async () => {
      await expect(report({ from: '2026-12-31', to: '2026-12-01' })).rejects.toThrow();
    });
  });

  describe('driver CSV export', () => {
    it('exports the filtered rows as BOM-prefixed CSV with INR amounts', async () => {
      const { rows, truncated } = await listDriverTripReportForExportRepo(drv1User, {
        status: 'COMPLETED',
        payment: 'ALL',
      });
      expect(truncated).toBe(false);
      expect(rows).toHaveLength(3);
      const csv = buildDriverTripCsv(rows);
      expect(csv.startsWith(CSV_BOM)).toBe(true);
      const lines = csv.slice(1).trim().split('\r\n');
      expect(lines).toHaveLength(4);
      expect(lines[0]).toBe(
        'date_ist,booking_ref,status,duration_hours,pickup_city,payment_method,gross_inr,commission_inr,driver_net_inr,earning_status'
      );
      const cashLine = lines.find((l) => l.includes(ref('b4')))!;
      expect(cashLine).toContain(
        ',COMPLETED,4,Jabalpur,CASH,1196.00,179.40,1016.60,CASH_COLLECTED'
      );
      const onlineLine = lines.find((l) => l.includes(ref('b10')))!;
      expect(onlineLine).toContain(
        ',COMPLETED,2,Jabalpur,ONLINE,1800.00,270.00,1530.00,PENDING_SETTLEMENT'
      );
    });

    it('honours the same filters as the list and never includes other drivers', async () => {
      const cash = await listDriverTripReportForExportRepo(drv1User, {
        status: 'ALL',
        payment: 'CASH',
      });
      expect(cash.rows.map((r) => r.bookingRef).sort()).toEqual([ref('b3'), ref('b4')].sort());

      const all = await listDriverTripReportForExportRepo(drv1User, {
        status: 'ALL',
        payment: 'ALL',
      });
      expect(all.rows).toHaveLength(6);
      expect(buildDriverTripCsv(all.rows)).not.toContain(ref('b9'));

      const other = await listDriverTripReportForExportRepo(drv2User, {
        status: 'ALL',
        payment: 'ALL',
      });
      expect(other.rows.map((r) => r.bookingRef)).toEqual([ref('b9')]);
    });
  });
});
