import 'dotenv/config';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Only the session lookup is mocked (who is calling, with which permissions). All policy rules, money
// bookkeeping, refunds (test payment provider), notifications and the database are real.
vi.mock('@/modules/identity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/identity')>();
  return { ...actual, requirePermission: vi.fn() };
});

import { GET as cronGet, POST as cronPost } from '@/app/api/cron/booking-expiry/route';
import { GET as noShowReportsGet } from '@/app/api/admin/no-show-reports/route';
import { POST as reversePost } from '@/app/api/admin/bookings/[bookingId]/no-show/reverse/route';
import { GET as policiesGet, PUT as policiesPut } from '@/app/api/admin/policies/route';
import { GET as previewGet } from '@/app/api/bookings/[bookingId]/cancel-preview/route';
import { GET as noShowGet, POST as noShowPost } from '@/app/api/bookings/[bookingId]/no-show/route';
import { POST as driverCancelPost } from '@/app/api/driver/bookings/[bookingId]/cancel/route';
import {
  customerCancelBooking,
  driverAcceptBooking,
  driverCancelBooking,
  listCustomerBookings,
  previewCustomerCancel,
} from '@/modules/booking';
import {
  getNoShowStatus,
  reportNoShow,
  reverseNoShowReport,
} from '@/modules/booking/infrastructure/booking-policy-repository';
import {
  getBookingPolicySettings,
  updateBookingPolicySettings,
} from '@/modules/booking/infrastructure/booking-policy-settings';
import { expireUnansweredPaidRequests } from '@/modules/booking/infrastructure/unanswered-expiry-repository';
import { resolveCommissionSnapshot } from '@/modules/booking/domain/booking-policy';
import { registerCustomer, registerDriver, requirePermission } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { ForbiddenError, UnauthorizedError } from '@/shared/errors';

const requirePermissionMock = vi.mocked(requirePermission);

const MOBILES = ['+919902040001', '+919902040002', '+919902040003', '+919902040004'];
const POLICY_KEYS = [
  'booking.policy.free_cancel_hours_before_start',
  'booking.policy.late_cancel_fee_percent',
  'booking.policy.no_show_wait_minutes',
  'booking.policy.paid_request_expiry_minutes',
  'booking.policy.paid_request_expiry_before_start_minutes',
];
const MIN = 60_000;
const HOUR = 60 * MIN;
const CRON_SECRET = 'cron-secret-for-policy-tests-0123456789';

let actor: { userId: string; perms: string[] } | null = null;
function actAs(userId: string, ...perms: string[]) {
  actor = { userId, perms };
}

async function cleanup() {
  const mobiles = { in: MOBILES };
  const userIds = (
    await prisma.user.findMany({ where: { normalizedMobile: mobiles }, select: { id: true } })
  ).map((u) => u.id);
  await prisma.adminAuditLog.deleteMany({
    where: {
      adminUserId: { in: userIds },
      action: {
        in: [
          'BOOKING_POLICY_UPDATED',
          'BOOKING_NO_SHOW_REVERSED',
          'BOOKING_NO_SHOW_REVERSAL_BLOCKED',
        ],
      },
    },
  });
  await prisma.notification.deleteMany({ where: { recipientUserId: { in: userIds } } });
  await prisma.bookingCancellationFee.deleteMany({
    where: { booking: { customer: { normalizedMobile: mobiles } } },
  });
  await prisma.driverPayout.deleteMany({
    where: { driverProfile: { user: { normalizedMobile: mobiles } } },
  });
  await prisma.bookingPrepayment.deleteMany({
    where: { booking: { customer: { normalizedMobile: mobiles } } },
  });
  await prisma.booking.deleteMany({
    where: {
      OR: [
        { customer: { normalizedMobile: mobiles } },
        { driverProfile: { user: { normalizedMobile: mobiles } } },
      ],
    },
  });
  await prisma.user.deleteMany({ where: { normalizedMobile: mobiles } });
  await prisma.systemSetting.deleteMany({ where: { key: { in: POLICY_KEYS } } });
}

async function world() {
  const reg = (fullName: string, mobileNumber: string) =>
    registerCustomer({ fullName, mobileNumber, password: 'Password123', preferredLocale: 'en' });
  const regDriver = (fullName: string, mobileNumber: string) =>
    registerDriver({
      fullName,
      mobileNumber,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
  const c1 = await reg('Policy Customer One', MOBILES[0]!);
  const c2 = await reg('Policy Customer Two', MOBILES[1]!);
  const d1 = await regDriver('Policy Driver One', MOBILES[2]!);
  const d2 = await regDriver('Policy Driver Two', MOBILES[3]!);
  const profile = (userId: string) =>
    prisma.driverProfile.update({
      where: { userId },
      data: {
        displayName: 'Policy Driver',
        experienceYears: 3,
        languagesSpoken: ['en'],
        transmissionExpertise: ['MANUAL'],
        isPublicVisible: true,
        isOperationallyEligible: true,
      },
    });
  return {
    c1: c1.user.id,
    c2: c2.user.id,
    d1: d1.user.id,
    d2: d2.user.id,
    p1: (await profile(d1.user.id)).id,
    p2: (await profile(d2.user.id)).id,
  };
}

type World = Awaited<ReturnType<typeof world>>;

interface BookingSpec {
  ref: string;
  customerUserId: string;
  driverProfileId: string;
  /** Minutes from now to the scheduled start (negative = in the past). */
  startInMin: number;
  status?: 'REQUESTED' | 'ACCEPTED';
  /** Captured prepayment amount in paise; undefined = cash booking (no prepayment). */
  prepaid?: number;
  capturedAgoMin?: number;
  trip?: {
    status: 'ACCEPTED_PENDING_START' | 'DRIVER_EN_ROUTE' | 'DRIVER_ARRIVED' | 'TRIP_IN_PROGRESS';
    arrivedAgoMin?: number;
  };
}

async function makeBooking(s: BookingSpec) {
  const start = new Date(Date.now() + s.startInMin * MIN);
  const status = s.status ?? 'ACCEPTED';
  const capturedAt = new Date(Date.now() - (s.capturedAgoMin ?? 0) * MIN);
  const booking = await prisma.booking.create({
    data: {
      bookingRef: s.ref,
      customerUserId: s.customerUserId,
      driverProfileId: s.driverProfileId,
      bookingType: 'HOURLY',
      status,
      respondedAt: status === 'ACCEPTED' ? new Date() : null,
      pickupAddressText: '1 Policy Road',
      pickupCity: 'Jabalpur',
      scheduledStartAt: start,
      scheduledEndAt: new Date(start.getTime() + 2 * HOUR),
      durationHours: 2,
      preferredPaymentMethod: s.prepaid ? 'ONLINE' : 'CASH',
      prepayRequired: Boolean(s.prepaid),
      createdAt: capturedAt,
    },
  });
  if (s.prepaid) {
    await prisma.bookingPrepayment.create({
      data: {
        bookingId: booking.id,
        customerUserId: s.customerUserId,
        amountPaise: s.prepaid,
        provider: 'test',
        providerOrderId: `order_test_${s.ref}`,
        providerPaymentId: `pay_${s.ref}`,
        status: 'CAPTURED',
        capturedAt,
        pricingSnapshotJson: { isDemoPricing: true },
      },
    });
  }
  if (s.trip) {
    const trip = await prisma.trip.create({
      data: {
        bookingId: booking.id,
        status: s.trip.status,
        arrivedAt:
          s.trip.arrivedAgoMin !== undefined
            ? new Date(Date.now() - s.trip.arrivedAgoMin * MIN)
            : null,
      },
    });
    await prisma.tripLiveLocation.create({
      data: {
        tripId: trip.id,
        driverProfileId: s.driverProfileId,
        lat: 23.18,
        lng: 79.95,
        recordedAt: new Date(),
      },
    });
  }
  return booking;
}

const req = (method: string, url: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = (bookingId: string) => ({ params: Promise.resolve({ bookingId }) });
const strikesOf = async (profileId: string) =>
  (await prisma.driverProfile.findUniqueOrThrow({ where: { id: profileId } })).noShowStrikes;
const bookingOf = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });
const prepaymentOf = (bookingId: string) =>
  prisma.bookingPrepayment.findUniqueOrThrow({ where: { bookingId } });
const feeOf = (bookingId: string) =>
  prisma.bookingCancellationFee.findUniqueOrThrow({ where: { bookingId } });

async function expectedCommission() {
  const rows = await prisma.systemSetting.findMany({
    where: {
      key: {
        in: ['pricing.demo.platform_commission_bps', 'pricing.commercial.platform_commission_bps'],
      },
    },
  });
  const by = new Map(rows.map((r) => [r.key, r.valueJson]));
  return resolveCommissionSnapshot(
    by.get('pricing.demo.platform_commission_bps'),
    by.get('pricing.commercial.platform_commission_bps')
  );
}

describe('booking policy engine (PostgreSQL)', () => {
  beforeEach(async () => {
    await cleanup();
    actor = null;
    requirePermissionMock.mockImplementation((async (permission: string) => {
      if (!actor) throw new UnauthorizedError();
      if (!actor.perms.includes(permission)) throw new ForbiddenError();
      return { userId: actor.userId, roles: [] };
    }) as never);
  });
  afterEach(() => {
    delete process.env['CRON_SECRET'];
  });
  afterAll(cleanup);

  // ------------------------------------------------------------------------------------ customer cancel
  describe('customer cancellation', () => {
    it('REQUESTED prepaid: free, full refund, endReason CUSTOMER_CANCELLED, no fee', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-C1',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 60,
        status: 'REQUESTED',
        prepaid: 60000,
      });
      const dto = await customerCancelBooking(w.c1, b.id, undefined, 'corr-bp-c1');
      expect(dto.status).toBe('CANCELLED');
      expect(await bookingOf(b.id)).toMatchObject({
        endReason: 'CUSTOMER_CANCELLED',
        cancellationFeePaise: 0,
      });
      const p = await prepaymentOf(b.id);
      expect(p).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 0,
        refundAmountPaise: 60000,
      });
      expect(p.providerRefundId).toMatch(/^rfnd_/);
      expect(await prisma.bookingCancellationFee.count({ where: { bookingId: b.id } })).toBe(0);
    });

    it('ACCEPTED outside the window: free + full refund; the trip can no longer be started', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-C2',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 5 * 60,
        prepaid: 60000,
        trip: { status: 'DRIVER_EN_ROUTE' },
      });
      await customerCancelBooking(w.c1, b.id, 'plans changed', 'corr-bp-c2');
      expect(await bookingOf(b.id)).toMatchObject({
        status: 'CANCELLED',
        endReason: 'CUSTOMER_CANCELLED',
        cancellationFeePaise: 0,
        cancelledByRole: 'CUSTOMER',
        cancellationReason: 'plans changed',
      });
      expect(await prepaymentOf(b.id)).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 0,
        refundAmountPaise: 60000,
      });
      expect(await prisma.trip.count({ where: { bookingId: b.id } })).toBe(0);
      expect(await prisma.tripLiveLocation.count({ where: { driverProfileId: w.p1 } })).toBe(0);
    });

    it('ACCEPTED inside the window: floor(20%) retained, rest refunded, commission split recorded', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-C3',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 60,
        prepaid: 59999, // odd paise: floor(59999 * 20 / 100) = 11999
        trip: { status: 'ACCEPTED_PENDING_START' },
      });
      expect(await previewCustomerCancel(w.c1, b.id)).toMatchObject({
        free: false,
        allowed: true,
        feePaise: 11999,
        refundPaise: 48000,
        reasonCode: 'LATE_FEE',
        freeCancelHours: 2,
        feePercent: 20,
      });

      await customerCancelBooking(w.c1, b.id, undefined, 'corr-bp-c3');
      expect(await bookingOf(b.id)).toMatchObject({
        status: 'CANCELLED',
        endReason: 'CUSTOMER_LATE_CANCELLED',
        cancellationFeePaise: 11999,
      });
      const p = await prepaymentOf(b.id);
      expect(p).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 11999,
        refundAmountPaise: 48000,
      });
      expect(p.retainedFeePaise + (p.refundAmountPaise ?? 0)).toBe(p.amountPaise);

      const fee = await feeOf(b.id);
      const commission = await expectedCommission();
      expect(fee).toMatchObject({
        kind: 'LATE_CANCEL',
        feePaise: 11999,
        driverProfileId: w.p1,
        status: 'PENDING_SETTLEMENT',
        payoutId: null,
        commissionBpsSnapshot: commission.bps,
        isDemoDerived: commission.isDemoDerived,
      });
      expect(fee.commissionPaise).toBe(Math.floor((11999 * commission.bps) / 10000));
      expect(fee.driverNetPaise).toBe(11999 - fee.commissionPaise);
      expect(await prisma.trip.count({ where: { bookingId: b.id } })).toBe(0);

      const n = await prisma.notification.findFirst({
        where: { recipientUserId: w.d1, eventKey: 'booking.cancelled' },
      });
      expect(n?.titleKey).toBe('notifications.events.bpLateCancelDriverTitle');
    });

    it('boundary: free at exactly start - 2h, fee one millisecond later (injected clock)', async () => {
      const w = await world();
      const a = await makeBooking({
        ref: 'BP-C4A',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
        prepaid: 60000,
      });
      const c = await makeBooking({
        ref: 'BP-C4B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 900,
        prepaid: 60000,
      });
      await customerCancelBooking(
        w.c1,
        a.id,
        undefined,
        'corr-bp-c4a',
        new Date(a.scheduledStartAt.getTime() - 2 * HOUR)
      );
      await customerCancelBooking(
        w.c1,
        c.id,
        undefined,
        'corr-bp-c4b',
        new Date(c.scheduledStartAt.getTime() - 2 * HOUR + 1)
      );
      expect((await bookingOf(a.id)).endReason).toBe('CUSTOMER_CANCELLED');
      expect(await bookingOf(c.id)).toMatchObject({
        endReason: 'CUSTOMER_LATE_CANCELLED',
        cancellationFeePaise: 12000,
      });
    });

    it('cash booking inside the window: no fee and no fee row (endReason recorded)', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-C5',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 30,
      });
      expect(await previewCustomerCancel(w.c1, b.id)).toMatchObject({
        free: true,
        feePaise: 0,
        refundPaise: 0,
        reasonCode: 'LATE_NO_FEE',
      });
      await customerCancelBooking(w.c1, b.id, undefined, 'corr-bp-c5');
      expect(await bookingOf(b.id)).toMatchObject({
        endReason: 'CUSTOMER_LATE_CANCELLED',
        cancellationFeePaise: 0,
      });
      expect(await prisma.bookingCancellationFee.count({ where: { bookingId: b.id } })).toBe(0);
      expect(await prisma.bookingPrepayment.count({ where: { bookingId: b.id } })).toBe(0);
    });

    it('refuses a started trip, a closed booking, an accepted booking past its start; isolates owners', async () => {
      const w = await world();
      const started = await makeBooking({
        ref: 'BP-C6A',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
        prepaid: 60000,
        trip: { status: 'TRIP_IN_PROGRESS' },
      });
      await expect(customerCancelBooking(w.c1, started.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 409,
      });
      const past = await makeBooking({
        ref: 'BP-C6B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -10,
      });
      await expect(customerCancelBooking(w.c1, past.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 409,
      });
      const mine = await makeBooking({
        ref: 'BP-C6C',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 1500,
      });
      await expect(customerCancelBooking(w.c2, mine.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(previewCustomerCancel(w.c2, mine.id)).rejects.toMatchObject({ statusCode: 403 });
      await customerCancelBooking(w.c1, mine.id, undefined, 'x');
      await expect(customerCancelBooking(w.c1, mine.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 409,
      });
      expect((await bookingOf(started.id)).status).toBe('ACCEPTED');
    });

    it('two simultaneous cancels: exactly one wins, one fee row, one refund', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-C7',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 45,
        prepaid: 60000,
      });
      const results = await Promise.allSettled([
        customerCancelBooking(w.c1, b.id, undefined, 'corr-a'),
        customerCancelBooking(w.c1, b.id, undefined, 'corr-b'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ statusCode: 409 });
      expect(await prisma.bookingCancellationFee.count({ where: { bookingId: b.id } })).toBe(1);
      expect(await prepaymentOf(b.id)).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 12000,
        refundAmountPaise: 48000,
      });
    });

    it('cancel-preview route: permission, ownership, exact answer', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-C8',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 60,
        prepaid: 50000,
      });
      actAs(w.c1); // no permission
      expect((await previewGet(req('GET', '/x'), ctx(b.id))).status).toBe(403);
      actAs(w.c2, 'booking:cancel_own');
      expect((await previewGet(req('GET', '/x'), ctx(b.id))).status).toBe(403);
      actAs(w.c1, 'booking:cancel_own');
      const res = await previewGet(req('GET', '/x'), ctx(b.id));
      expect(res.status).toBe(200);
      expect(((await res.json()) as { preview: object }).preview).toMatchObject({
        feePaise: 10000,
        refundPaise: 40000,
        free: false,
        reasonCode: 'LATE_FEE',
      });
    });

    it('changed settings apply to the next decision only', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-C9',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 180,
        prepaid: 60000,
      });
      expect((await previewCustomerCancel(w.c1, b.id)).free).toBe(true); // 3h away, window 2h
      await updateBookingPolicySettings(w.c2, {
        freeCancelHoursBeforeStart: 6,
        lateCancelFeePercent: 10,
      });
      expect(await previewCustomerCancel(w.c1, b.id)).toMatchObject({
        feePaise: 6000,
        refundPaise: 54000,
        reasonCode: 'LATE_FEE',
      });
      await customerCancelBooking(w.c1, b.id, undefined, 'corr-bp-c9');
      expect((await feeOf(b.id)).feePaise).toBe(6000);
    });
  });

  // -------------------------------------------------------------------------------------- driver cancel
  describe('driver cancellation', () => {
    it('outside the window: full refund, DRIVER_CANCELLED, no strike', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-D1',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
        prepaid: 60000,
        trip: { status: 'DRIVER_EN_ROUTE' },
      });
      await driverCancelBooking(w.d1, b.id, undefined, 'corr-bp-d1');
      expect(await bookingOf(b.id)).toMatchObject({
        status: 'CANCELLED',
        endReason: 'DRIVER_CANCELLED',
        cancelledByRole: 'DRIVER',
        cancellationFeePaise: 0,
      });
      expect(await prepaymentOf(b.id)).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 0,
        refundAmountPaise: 60000,
      });
      expect(await strikesOf(w.p1)).toBe(0);
      expect(await prisma.trip.count({ where: { bookingId: b.id } })).toBe(0);
      expect(
        await prisma.notification.count({
          where: { recipientUserId: w.c1, eventKey: 'booking.driver_cancelled' },
        })
      ).toBe(1);
    });

    it('inside the window: full refund and a strike; outside the window no further strike', async () => {
      const w = await world();
      const paid = await makeBooking({
        ref: 'BP-D2A',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 60,
        prepaid: 60000,
      });
      const cash = await makeBooking({
        ref: 'BP-D2B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 400,
      });
      await driverCancelBooking(w.d1, paid.id, undefined, 'corr-bp-d2a');
      expect(await strikesOf(w.p1)).toBe(1);
      expect(await prepaymentOf(paid.id)).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 0,
        refundAmountPaise: 60000,
      });
      await driverCancelBooking(w.d1, cash.id, undefined, 'corr-bp-d2b');
      expect(await strikesOf(w.p1)).toBe(1);
    });

    it('rejects the wrong driver, a REQUESTED booking, a started trip; the route checks permission', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-D3A',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
      });
      await expect(driverCancelBooking(w.d2, b.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 403,
      });
      const r = await makeBooking({
        ref: 'BP-D3B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 900,
        status: 'REQUESTED',
      });
      await expect(driverCancelBooking(w.d1, r.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 409,
      });
      const s = await makeBooking({
        ref: 'BP-D3C',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 1200,
        trip: { status: 'TRIP_IN_PROGRESS' },
      });
      await expect(driverCancelBooking(w.d1, s.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 409,
      });

      actAs(w.d1, 'booking:cancel_own'); // customer permission only
      expect((await driverCancelPost(req('POST', '/x', {}), ctx(b.id))).status).toBe(403);
      actAs(w.d1, 'booking:respond_assigned');
      expect((await driverCancelPost(req('POST', '/x', { bogus: 1 }), ctx(b.id))).status).toBe(400);
      expect((await driverCancelPost(req('POST', '/x', {}), ctx(b.id))).status).toBe(200);
      expect((await bookingOf(b.id)).endReason).toBe('DRIVER_CANCELLED');
    });
  });

  // ------------------------------------------------------------------------------------------ no-show
  describe('no-show', () => {
    it('driver reports a customer no-show after the wait: fee kept, rest refunded, fee row, party notified', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-N1',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -30,
        prepaid: 60000,
        trip: { status: 'DRIVER_ARRIVED', arrivedAgoMin: 25 },
      });
      actAs(w.d1, 'noshow:report_own');
      expect(await (await noShowGet(req('GET', '/x'), ctx(b.id))).json()).toMatchObject({
        allowed: true,
        reasonCode: 'ALLOWED',
        reporter: 'DRIVER',
        feePaise: 12000,
        refundPaise: 48000,
      });

      const res = await noShowPost(req('POST', '/x', { note: 'waited at the gate' }), ctx(b.id));
      expect(res.status).toBe(200);
      expect(await bookingOf(b.id)).toMatchObject({
        status: 'CANCELLED',
        endReason: 'CUSTOMER_NO_SHOW',
        cancellationFeePaise: 12000,
        cancelledByRole: 'DRIVER',
      });
      expect(await prepaymentOf(b.id)).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 12000,
        refundAmountPaise: 48000,
      });
      const fee = await feeOf(b.id);
      expect(fee).toMatchObject({
        kind: 'CUSTOMER_NO_SHOW',
        feePaise: 12000,
        status: 'PENDING_SETTLEMENT',
      });
      expect(fee.commissionPaise + fee.driverNetPaise).toBe(12000);
      expect(
        await prisma.bookingNoShowReport.findUniqueOrThrow({ where: { bookingId: b.id } })
      ).toMatchObject({
        party: 'CUSTOMER',
        reportedByUserId: w.d1,
        reportedByRole: 'DRIVER',
        note: 'waited at the gate',
        status: 'APPLIED',
      });
      expect(await strikesOf(w.p1)).toBe(0);
      expect(await prisma.trip.count({ where: { bookingId: b.id } })).toBe(0);
      const n = await prisma.notification.findFirst({
        where: { recipientUserId: w.c1, eventKey: 'booking.no_show_customer' },
      });
      expect(n?.bodyKey).toBe('notifications.events.bpNoShowCustomerFeeBody');
    });

    it('driver report is refused with the exact remaining minutes, and unless the driver really arrived', async () => {
      const w = await world();
      const early = await makeBooking({
        ref: 'BP-N2A',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -10,
        prepaid: 60000,
        trip: { status: 'DRIVER_ARRIVED', arrivedAgoMin: 5 },
      });
      const err = (await reportNoShow(w.d1, early.id, undefined, 'x').catch((e) => e)) as {
        statusCode: number;
        message: string;
        details: Record<string, unknown>;
      };
      expect(err.statusCode).toBe(409);
      expect(err.details).toMatchObject({ reasonCode: 'WAIT_NOT_ELAPSED', remainingMinutes: 15 });
      expect(err.message).toContain('15 minutes');
      actAs(w.d1, 'noshow:report_own');
      const viaRoute = await noShowPost(req('POST', '/x', {}), ctx(early.id));
      expect(viaRoute.status).toBe(409);
      const body = (await viaRoute.json()) as { error: { details: { remainingMinutes: number } } };
      expect(body.error.details.remainingMinutes).toBe(15);
      expect((await getNoShowStatus(w.d1, early.id)).availableAtISO).not.toBeNull();

      const enRoute = await makeBooking({
        ref: 'BP-N2B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
        trip: { status: 'DRIVER_EN_ROUTE' },
      });
      await expect(reportNoShow(w.d1, enRoute.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(
        await prisma.bookingNoShowReport.count({
          where: { bookingId: { in: [early.id, enRoute.id] } },
        })
      ).toBe(0);
      expect((await bookingOf(early.id)).status).toBe('ACCEPTED');
    });

    it('customer no-show on a cash booking: recorded, but no fee and no fee row', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-N3',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -30,
        trip: { status: 'DRIVER_ARRIVED', arrivedAgoMin: 21 },
      });
      const out = await reportNoShow(w.d1, b.id, undefined, 'corr-bp-n3');
      expect(out).toMatchObject({ party: 'CUSTOMER', feePaise: 0, refundPaise: 0 });
      expect(await bookingOf(b.id)).toMatchObject({
        endReason: 'CUSTOMER_NO_SHOW',
        cancellationFeePaise: 0,
      });
      expect(await prisma.bookingCancellationFee.count({ where: { bookingId: b.id } })).toBe(0);
      expect(await prisma.bookingNoShowReport.count({ where: { bookingId: b.id } })).toBe(1);
    });

    it('customer reports a driver no-show: full refund, strike +1, DRIVER_NO_SHOW', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-N4',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -25,
        prepaid: 60000,
        trip: { status: 'DRIVER_EN_ROUTE' },
      });
      actAs(w.c1, 'noshow:report_own');
      expect(await (await noShowGet(req('GET', '/x'), ctx(b.id))).json()).toMatchObject({
        allowed: true,
        reporter: 'CUSTOMER',
      });
      expect((await noShowPost(req('POST', '/x', {}), ctx(b.id))).status).toBe(200);
      expect(await bookingOf(b.id)).toMatchObject({
        status: 'CANCELLED',
        endReason: 'DRIVER_NO_SHOW',
        cancellationFeePaise: 0,
      });
      expect(await prepaymentOf(b.id)).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 0,
        refundAmountPaise: 60000,
      });
      expect(await prisma.bookingCancellationFee.count({ where: { bookingId: b.id } })).toBe(0);
      expect(await strikesOf(w.p1)).toBe(1);
      expect(
        await prisma.notification.count({
          where: { recipientUserId: w.d1, eventKey: 'booking.no_show_driver' },
        })
      ).toBe(1);
    });

    it('customer report is refused before start + wait (exact minutes) and after the driver arrived', async () => {
      const w = await world();
      const early = await makeBooking({
        ref: 'BP-N5A',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -10,
        trip: { status: 'DRIVER_EN_ROUTE' },
      });
      const err = (await reportNoShow(w.c1, early.id, undefined, 'x').catch((e) => e)) as {
        statusCode: number;
        details: Record<string, unknown>;
      };
      expect(err.statusCode).toBe(409);
      expect(err.details['remainingMinutes']).toBe(10);
      const arrived = await makeBooking({
        ref: 'BP-N5B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -300,
        trip: { status: 'DRIVER_ARRIVED', arrivedAgoMin: 30 },
      });
      await expect(reportNoShow(w.c1, arrived.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(await strikesOf(w.p1)).toBe(0);
    });

    it('one report per booking: concurrent double submit gives one winner and one strike', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-N6',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -40,
        prepaid: 60000,
      });
      const results = await Promise.allSettled([
        reportNoShow(w.c1, b.id, undefined, 'a'),
        reportNoShow(w.c1, b.id, undefined, 'b'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        (results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason
      ).toMatchObject({
        statusCode: 409,
      });
      expect(await prisma.bookingNoShowReport.count({ where: { bookingId: b.id } })).toBe(1);
      expect(await strikesOf(w.p1)).toBe(1);
      await expect(reportNoShow(w.c1, b.id, undefined, 'c')).rejects.toMatchObject({
        statusCode: 409,
      });
    });

    it('ownership isolation and permission denial', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-N7',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -40,
      });
      await expect(reportNoShow(w.c2, b.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(reportNoShow(w.d2, b.id, undefined, 'x')).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(getNoShowStatus(w.c2, b.id)).rejects.toMatchObject({ statusCode: 403 });
      actAs(w.c1, 'booking:cancel_own');
      expect((await noShowGet(req('GET', '/x'), ctx(b.id))).status).toBe(403);
      expect((await noShowPost(req('POST', '/x', {}), ctx(b.id))).status).toBe(403);
      actAs(w.c1, 'noshow:report_own');
      expect(
        (await noShowPost(req('POST', '/x', { note: 'x'.repeat(501) }), ctx(b.id))).status
      ).toBe(400);
    });
  });

  // ------------------------------------------------------------------------------------------ reversal
  describe('admin reversal', () => {
    async function customerNoShow(ref: string, w: World) {
      const b = await makeBooking({
        ref,
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -30,
        prepaid: 60000,
        trip: { status: 'DRIVER_ARRIVED', arrivedAgoMin: 25 },
      });
      await reportNoShow(w.d1, b.id, undefined, `corr-${ref}`);
      return b;
    }

    it('unsettled fee: report + fee REVERSED, retained fee refunded, idempotent, audited', async () => {
      const w = await world();
      const b = await customerNoShow('BP-R1', w);
      actAs(w.c2, 'policy:manage'); // acts as the admin for the route
      const res = await reversePost(
        req('POST', '/x', { reason: 'customer was inside the gate' }),
        ctx(b.id)
      );
      expect(res.status).toBe(200);
      expect(((await res.json()) as { result: object }).result).toMatchObject({
        alreadyReversed: false,
        feeRefund: 'REFUNDED',
        strikeDecremented: false,
      });

      expect(
        await prisma.bookingNoShowReport.findUniqueOrThrow({ where: { bookingId: b.id } })
      ).toMatchObject({
        status: 'REVERSED',
        reversedByAdminId: w.c2,
        reversalReason: 'customer was inside the gate',
      });
      expect((await feeOf(b.id)).status).toBe('REVERSED');
      expect(await prepaymentOf(b.id)).toMatchObject({
        status: 'REFUNDED',
        retainedFeePaise: 0,
        refundAmountPaise: 60000,
      });
      expect((await bookingOf(b.id)).cancellationFeePaise).toBe(0);
      expect(
        await prisma.adminAuditLog.count({
          where: { action: 'BOOKING_NO_SHOW_REVERSED', adminUserId: w.c2 },
        })
      ).toBe(1);

      expect(await reverseNoShowReport(w.c2, b.id, 'second click is a no-op')).toMatchObject({
        alreadyReversed: true,
        feeRefund: 'NONE',
      });
      expect(
        await prisma.adminAuditLog.count({
          where: { action: 'BOOKING_NO_SHOW_REVERSED', adminUserId: w.c2 },
        })
      ).toBe(1);
    });

    it('fee already settled / in a payout: 409, nothing changes, the block is audited', async () => {
      const w = await world();
      const settled = await customerNoShow('BP-R2A', w);
      await prisma.bookingCancellationFee.update({
        where: { bookingId: settled.id },
        data: { status: 'SETTLED' },
      });
      await expect(reverseNoShowReport(w.c2, settled.id, 'try to reverse')).rejects.toMatchObject({
        statusCode: 409,
        details: { reasonCode: 'FEE_ALREADY_SETTLED' },
      });

      const paid = await makeBooking({
        ref: 'BP-R2B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -300,
        prepaid: 60000,
        trip: { status: 'DRIVER_ARRIVED', arrivedAgoMin: 40 },
      });
      await reportNoShow(w.d1, paid.id, undefined, 'corr-r2b');
      const payout = await prisma.driverPayout.create({
        data: {
          payoutRef: 'PO-BP-R2B',
          driverProfileId: w.p1,
          amountPaise: 10000,
          idempotencyKey: 'bp-r2b-key',
        },
      });
      await prisma.bookingCancellationFee.update({
        where: { bookingId: paid.id },
        data: { payoutId: payout.id },
      });
      actAs(w.c2, 'policy:manage');
      const res = await reversePost(
        req('POST', '/x', { reason: 'already paid out?' }),
        ctx(paid.id)
      );
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(
        /manual/i
      );

      for (const id of [settled.id, paid.id]) {
        expect(
          (await prisma.bookingNoShowReport.findUniqueOrThrow({ where: { bookingId: id } })).status
        ).toBe('APPLIED');
        expect(await prepaymentOf(id)).toMatchObject({
          retainedFeePaise: 12000,
          refundAmountPaise: 48000,
        });
        expect((await bookingOf(id)).cancellationFeePaise).toBe(12000);
      }
      expect((await feeOf(paid.id)).status).toBe('PENDING_SETTLEMENT');
      expect(
        await prisma.adminAuditLog.count({
          where: { action: 'BOOKING_NO_SHOW_REVERSAL_BLOCKED', adminUserId: w.c2 },
        })
      ).toBe(2);
    });

    it('reversing a driver no-show removes the strike but never goes below zero', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-R3A',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -40,
        prepaid: 60000,
      });
      await reportNoShow(w.c1, b.id, undefined, 'corr-r3a');
      expect(await strikesOf(w.p1)).toBe(1);
      expect(await reverseNoShowReport(w.c2, b.id, 'driver had a breakdown')).toMatchObject({
        strikeDecremented: true,
        feeRefund: 'NONE',
      });
      expect(await strikesOf(w.p1)).toBe(0);

      const b2 = await makeBooking({
        ref: 'BP-R3B',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -300,
      });
      await reportNoShow(w.c1, b2.id, undefined, 'corr-r3b');
      await prisma.driverProfile.update({ where: { id: w.p1 }, data: { noShowStrikes: 0 } });
      expect(await reverseNoShowReport(w.c2, b2.id, 'strike already cleared')).toMatchObject({
        strikeDecremented: false,
      });
      expect(await strikesOf(w.p1)).toBe(0);
    });

    it('cash reversal needs no refund; unknown report is 404; permission, validation and listing', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-R4',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: -30,
        trip: { status: 'DRIVER_ARRIVED', arrivedAgoMin: 30 },
      });
      await reportNoShow(w.d1, b.id, undefined, 'corr-r4');
      actAs(w.c1, 'noshow:report_own');
      expect(
        (await reversePost(req('POST', '/x', { reason: 'not an admin' }), ctx(b.id))).status
      ).toBe(403);
      expect((await noShowReportsGet()).status).toBe(403);
      actAs(w.c2, 'policy:manage');
      expect((await reversePost(req('POST', '/x', { reason: 'abc' }), ctx(b.id))).status).toBe(400);
      expect(
        (await reversePost(req('POST', '/x', { reason: 'long enough reason' }), ctx('missing')))
          .status
      ).toBe(404);
      expect(
        await reverseNoShowReport(w.c2, b.id, 'cash booking, nothing to refund')
      ).toMatchObject({
        feeRefund: 'NONE',
      });

      const list = await noShowReportsGet();
      expect(list.status).toBe(200);
      const body = (await list.json()) as {
        reports: Array<{ bookingRef: string; status: string; reporterName: string }>;
      };
      expect(body.reports.find((r) => r.bookingRef === 'BP-R4')).toMatchObject({
        status: 'REVERSED',
        reporterName: 'Policy Driver One',
      });
    });
  });

  // ------------------------------------------------------------------------------------------- expiry
  describe('unanswered paid request expiry', () => {
    it('expires by min(paid + 120m, start - 60m); full refund; notifies both; leaves the rest', async () => {
      const w = await world();
      const old = await makeBooking({
        ref: 'BP-E1',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 125,
      });
      const fresh = await makeBooking({
        ref: 'BP-E2',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 1000,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 5,
      });
      const soon = await makeBooking({
        ref: 'BP-E3',
        customerUserId: w.c1,
        driverProfileId: w.p2,
        startInMin: 50,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 1,
      });
      const cash = await makeBooking({
        ref: 'BP-E4',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 1500,
        status: 'REQUESTED',
        capturedAgoMin: 600,
      });
      const accepted = await makeBooking({
        ref: 'BP-E5',
        customerUserId: w.c1,
        driverProfileId: w.p2,
        startInMin: 2000,
        prepaid: 60000,
        capturedAgoMin: 500,
      });

      expect(await expireUnansweredPaidRequests(new Date())).toBe(2);
      for (const b of [old, soon]) {
        expect(await bookingOf(b.id)).toMatchObject({
          status: 'CANCELLED',
          endReason: 'EXPIRED_UNANSWERED',
          cancellationFeePaise: 0,
        });
        expect(await prepaymentOf(b.id)).toMatchObject({
          status: 'REFUNDED',
          retainedFeePaise: 0,
          refundAmountPaise: 60000,
        });
        expect(
          await prisma.bookingAuditEvent.count({
            where: { bookingId: b.id, toStatus: 'CANCELLED' },
          })
        ).toBe(1);
      }
      for (const b of [fresh, cash, accepted]) {
        expect((await bookingOf(b.id)).status).toBe(b.status);
      }
      expect(
        await prisma.notification.count({
          where: {
            eventKey: 'booking.expired_unanswered',
            recipientUserId: { in: [w.c1, w.d1, w.d2] },
          },
        })
      ).toBe(4);
    });

    it('is idempotent and safe under concurrent runs (one expiry, one refund)', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-E6',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 130,
      });
      const [a, c] = await Promise.all([
        expireUnansweredPaidRequests(new Date()),
        expireUnansweredPaidRequests(new Date()),
      ]);
      expect(a + c).toBe(1);
      expect(await expireUnansweredPaidRequests(new Date())).toBe(0);
      expect(
        await prisma.bookingAuditEvent.count({ where: { bookingId: b.id, toStatus: 'CANCELLED' } })
      ).toBe(1);
      expect((await prepaymentOf(b.id)).status).toBe('REFUNDED');
    });

    it('uses current settings, a driver accept wins over expiry, the customer list runs it lazily', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-E7',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 1000,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 20,
      });
      expect(await expireUnansweredPaidRequests(new Date())).toBe(0);
      await updateBookingPolicySettings(w.c2, { paidRequestExpiryMinutes: 15 });
      expect(await getBookingPolicySettings()).toMatchObject({ paidRequestExpiryMinutes: 15 });

      const answered = await makeBooking({
        ref: 'BP-E8',
        customerUserId: w.c1,
        driverProfileId: w.p2,
        startInMin: 1200,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 20,
      });
      await driverAcceptBooking(w.d2, answered.id, 'corr-bp-e8');
      expect(await expireUnansweredPaidRequests(new Date())).toBe(1); // only BP-E7
      expect((await bookingOf(answered.id)).status).toBe('ACCEPTED');
      expect((await bookingOf(b.id)).endReason).toBe('EXPIRED_UNANSWERED');

      const lazy = await makeBooking({
        ref: 'BP-E9',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 2000,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 30,
      });
      const listed = await listCustomerBookings(w.c1);
      expect(listed.find((x) => x.id === lazy.id)?.status).toBe('CANCELLED');
    });

    it('cron route: 503 without a secret, 401 for a wrong one, runs with the right one', async () => {
      const w = await world();
      const b = await makeBooking({
        ref: 'BP-E10',
        customerUserId: w.c1,
        driverProfileId: w.p1,
        startInMin: 600,
        status: 'REQUESTED',
        prepaid: 60000,
        capturedAgoMin: 130,
      });
      const call = (method: 'GET' | 'POST', auth?: string) =>
        (method === 'GET' ? cronGet : cronPost)(
          new Request('http://localhost/api/cron/booking-expiry', {
            method,
            headers: auth ? { authorization: auth } : {},
          })
        );
      delete process.env['CRON_SECRET'];
      expect((await call('GET', `Bearer ${CRON_SECRET}`)).status).toBe(503);
      process.env['CRON_SECRET'] = 'short';
      expect((await call('POST', 'Bearer short')).status).toBe(503);

      process.env['CRON_SECRET'] = CRON_SECRET;
      for (const auth of [undefined, 'Bearer nope', CRON_SECRET, 'Basic abc']) {
        expect((await call('GET', auth)).status).toBe(401);
      }
      expect((await bookingOf(b.id)).status).toBe('REQUESTED');

      const ok = await call('GET', `Bearer ${CRON_SECRET}`);
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({
        ok: true,
        expiredUnanswered: expect.any(Number),
        refundsRetried: expect.any(Number),
      });
      expect((await bookingOf(b.id)).endReason).toBe('EXPIRED_UNANSWERED');
      expect((await call('POST', `Bearer ${CRON_SECRET}`)).status).toBe(200);
    });
  });

  // ----------------------------------------------------------------------------------------- settings
  describe('policy settings API', () => {
    it('defaults without rows; needs policy:manage; invalid values are 400; saves are audited', async () => {
      const w = await world();
      expect(await getBookingPolicySettings()).toEqual({
        freeCancelHoursBeforeStart: 2,
        lateCancelFeePercent: 20,
        noShowWaitMinutes: 20,
        paidRequestExpiryMinutes: 120,
        paidRequestExpiryBeforeStartMinutes: 60,
      });
      actAs(w.c1, 'booking:cancel_own');
      expect((await policiesGet()).status).toBe(403);
      expect((await policiesPut(req('PUT', '/x', { lateCancelFeePercent: 30 }))).status).toBe(403);

      actAs(w.c2, 'policy:manage');
      const invalid = [
        { lateCancelFeePercent: 51 },
        { freeCancelHoursBeforeStart: 73 },
        { noShowWaitMinutes: 4 },
        { paidRequestExpiryMinutes: 14 },
        { paidRequestExpiryBeforeStartMinutes: 1441 },
        { lateCancelFeePercent: 1.5 },
        {},
        { nope: 1 },
      ];
      for (const bad of invalid) {
        expect((await policiesPut(req('PUT', '/x', bad))).status, JSON.stringify(bad)).toBe(400);
      }
      expect(await prisma.systemSetting.count({ where: { key: { in: POLICY_KEYS } } })).toBe(0);

      const res = await policiesPut(
        req('PUT', '/x', { lateCancelFeePercent: 30, noShowWaitMinutes: 15 })
      );
      expect(res.status).toBe(200);
      const saved = ((await res.json()) as { policy: Record<string, number> }).policy;
      expect(saved).toMatchObject({
        lateCancelFeePercent: 30,
        noShowWaitMinutes: 15,
        freeCancelHoursBeforeStart: 2,
      });
      const get = ((await (await policiesGet()).json()) as { policy: Record<string, unknown> })
        .policy;
      expect(get).toMatchObject({
        lateCancelFeePercent: 30,
        noShowWaitMinutes: 15,
        defaults: { lateCancelFeePercent: 20 },
      });

      const audit = await prisma.adminAuditLog.findMany({
        where: { action: 'BOOKING_POLICY_UPDATED', adminUserId: w.c2 },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]!.metadataJson).toMatchObject({
        changes: {
          lateCancelFeePercent: { from: 20, to: 30 },
          noShowWaitMinutes: { from: 20, to: 15 },
        },
      });
    });

    it('a corrupted stored value falls back to the default instead of breaking cancellations', async () => {
      await prisma.systemSetting.create({
        data: {
          key: 'booking.policy.late_cancel_fee_percent',
          valueJson: { value: 99 },
          environment: 'DEMO',
        },
      });
      expect((await getBookingPolicySettings()).lateCancelFeePercent).toBe(20);
    });
  });
});
