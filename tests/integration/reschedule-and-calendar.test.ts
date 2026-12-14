import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingRequest, driverAcceptBooking } from '@/modules/booking';
import {
  cancelPendingReschedule,
  checkRescheduleFeasibility,
  getRescheduleState,
  listDriverPendingReschedules,
  requestReschedule,
  respondToReschedule,
} from '@/modules/booking/application/reschedule-service';
import {
  createDriverAvailability,
  deleteDriverAvailability,
  updateDriverAvailability,
} from '@/modules/driver';
import { getDriverCalendar } from '@/modules/driver/application/driver-calendar-service';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors';

const H = 60 * 60 * 1000;
const MOBILES = ['+919901020001', '+919901020002', '+919901020003', '+919901020004'] as const;

describe('booking rescheduling + driver calendar (PostgreSQL)', () => {
  async function cleanup() {
    await prisma.booking.deleteMany({
      where: {
        OR: [
          { customer: { normalizedMobile: { in: [...MOBILES] } } },
          { driverProfile: { user: { normalizedMobile: { in: [...MOBILES] } } } },
        ],
      },
    });
    await prisma.user.deleteMany({ where: { normalizedMobile: { in: [...MOBILES] } } });
  }
  beforeEach(cleanup);
  afterAll(cleanup);

  const iso = (hoursFromNow: number) => new Date(Date.now() + hoursFromNow * H).toISOString();

  async function makeDriver(mobile: string, name: string) {
    const drv = await registerDriver({
      fullName: name,
      mobileNumber: mobile,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const profile = await prisma.driverProfile.update({
      where: { userId: drv.user.id },
      data: {
        displayName: name,
        experienceYears: 5,
        languagesSpoken: ['en'],
        transmissionExpertise: ['MANUAL'],
        isPublicVisible: true,
        isOperationallyEligible: true,
      },
    });
    const window = await createDriverAvailability(drv.user.id, {
      startAt: iso(1),
      endAt: iso(24 * 20),
      status: 'AVAILABLE',
    });
    return { userId: drv.user.id, profileId: profile.id, windowId: window.id };
  }

  async function makeCustomer(mobile: string, name: string) {
    const c = await registerCustomer({
      fullName: name,
      mobileNumber: mobile,
      password: 'Password123',
      preferredLocale: 'en',
    });
    return c.user.id;
  }

  let seq = 0;
  async function book(
    customerId: string,
    driverProfileId: string,
    startHours: number,
    durationHours = 2
  ) {
    seq += 1;
    return createBookingRequest(
      customerId,
      {
        driverProfileId,
        bookingType: 'HOURLY',
        pickupAddressText: '10 Napier Town',
        pickupCity: 'Jabalpur',
        scheduledStartAt: iso(startHours),
        durationHours,
        preferredPaymentMethod: 'CASH',
        idempotencyKey: `resched-idem-${Date.now()}-${seq}`,
      },
      `corr-book-${seq}`
    );
  }

  async function setup() {
    const driver = await makeDriver(MOBILES[0], 'Reschedule Driver');
    const customer = await makeCustomer(MOBILES[2], 'Reschedule Customer');
    return { driver, customer };
  }

  it('applies a reschedule immediately while the booking is REQUESTED and audits + notifies', async () => {
    const { driver, customer } = await setup();
    const booking = await book(customer, driver.profileId, 24, 3);

    const state = await getRescheduleState(customer, booking.id);
    expect(state.mode).toBe('IMMEDIATE');
    expect(state.canRequest).toBe(true);

    const newStart = iso(48);
    const { request, applied } = await requestReschedule(
      customer,
      booking.id,
      { newStartAt: newStart, reason: 'Meeting moved' },
      'corr-r1'
    );
    expect(applied).toBe(true);
    expect(request.status).toBe('APPROVED');

    const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(row.scheduledStartAt.toISOString()).toBe(newStart);
    expect(row.scheduledEndAt.getTime() - row.scheduledStartAt.getTime()).toBe(3 * H);

    const audit = await prisma.bookingAuditEvent.findMany({
      where: { bookingId: booking.id, reason: { startsWith: 'RESCHEDULE_APPLIED' } },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.actorUserId).toBe(customer);

    const notes = await prisma.notification.findMany({
      where: { recipientUserId: driver.userId, eventKey: 'booking.reschedule_applied' },
    });
    expect(notes).toHaveLength(1);
  });

  it('creates a PENDING request for an ACCEPTED booking and moves it only on approval', async () => {
    const { driver, customer } = await setup();
    const booking = await book(customer, driver.profileId, 24);
    await driverAcceptBooking(driver.userId, booking.id, 'corr-acc');

    const newStart = iso(60);
    const { request, applied } = await requestReschedule(
      customer,
      booking.id,
      { newStartAt: newStart },
      'corr-r2'
    );
    expect(applied).toBe(false);
    expect(request.status).toBe('PENDING');

    const unchanged = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(unchanged.scheduledStartAt.toISOString()).toBe(booking.scheduledStartAt);

    const pendingList = await listDriverPendingReschedules(driver.userId);
    expect(pendingList).toHaveLength(1);
    expect(pendingList[0]).toMatchObject({ id: request.id, feasible: true, violation: null });
    expect(await checkRescheduleFeasibility(driver.userId, request.id)).toMatchObject({
      feasible: true,
    });

    const driverNotes = await prisma.notification.count({
      where: { recipientUserId: driver.userId, eventKey: 'booking.reschedule_requested' },
    });
    expect(driverNotes).toBe(1);

    const approved = await respondToReschedule(
      driver.userId,
      request.id,
      { decision: 'APPROVE' },
      'corr-ap'
    );
    expect(approved.status).toBe('APPROVED');
    const moved = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(moved.scheduledStartAt.toISOString()).toBe(newStart);
    expect(moved.status).toBe('ACCEPTED');

    expect(
      await prisma.bookingAuditEvent.count({
        where: { bookingId: booking.id, reason: { startsWith: 'RESCHEDULE_APPROVED' } },
      })
    ).toBe(1);
    expect(
      await prisma.notification.count({
        where: { recipientUserId: customer, eventKey: 'booking.reschedule_approved' },
      })
    ).toBe(1);

    // Responding twice is a conflict, and the calendar shows the new time
    await expect(
      respondToReschedule(driver.userId, request.id, { decision: 'APPROVE' }, 'corr-ap2')
    ).rejects.toThrow(ConflictError);
    const cal = await getDriverCalendar(
      driver.userId,
      new Date(Date.now()),
      new Date(Date.now() + 10 * 24 * H)
    );
    expect(cal.bookings.find((b) => b.id === booking.id)?.startAt).toBe(newStart);
  });

  it('rejecting leaves the booking unchanged, stores the note, and allows a new request', async () => {
    const { driver, customer } = await setup();
    const booking = await book(customer, driver.profileId, 24);
    await driverAcceptBooking(driver.userId, booking.id, 'corr-acc');
    const { request } = await requestReschedule(
      customer,
      booking.id,
      { newStartAt: iso(60) },
      'corr-r3'
    );
    const rejected = await respondToReschedule(
      driver.userId,
      request.id,
      { decision: 'REJECT', note: 'Not possible that day' },
      'corr-rej'
    );
    expect(rejected).toMatchObject({ status: 'REJECTED', responseNote: 'Not possible that day' });
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(row.scheduledStartAt.toISOString()).toBe(booking.scheduledStartAt);

    const state = await getRescheduleState(customer, booking.id);
    expect(state.last).toMatchObject({ status: 'REJECTED', responseNote: 'Not possible that day' });
    expect(state.canRequest).toBe(true);
    expect(
      await prisma.notification.count({
        where: { recipientUserId: customer, eventKey: 'booking.reschedule_rejected' },
      })
    ).toBe(1);
    await requestReschedule(customer, booking.id, { newStartAt: iso(70) }, 'corr-r3b');
  });

  it('lets the customer cancel a pending request and rejects a second pending one', async () => {
    const { driver, customer } = await setup();
    const booking = await book(customer, driver.profileId, 24);
    await driverAcceptBooking(driver.userId, booking.id, 'corr-acc');
    await requestReschedule(customer, booking.id, { newStartAt: iso(60) }, 'corr-r4');

    await expect(
      requestReschedule(customer, booking.id, { newStartAt: iso(72) }, 'corr-r4b')
    ).rejects.toThrow(ConflictError);
    // concurrent attempts: at most one PENDING row ever exists
    const results = await Promise.allSettled([
      requestReschedule(customer, booking.id, { newStartAt: iso(80) }, 'c1'),
      requestReschedule(customer, booking.id, { newStartAt: iso(90) }, 'c2'),
    ]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(
      await prisma.bookingRescheduleRequest.count({
        where: { bookingId: booking.id, status: 'PENDING' },
      })
    ).toBe(1);

    const cancelled = await cancelPendingReschedule(customer, booking.id, 'corr-c');
    expect(cancelled.status).toBe('CANCELLED');
    await expect(cancelPendingReschedule(customer, booking.id, 'corr-c2')).rejects.toThrow(
      NotFoundError
    );
    expect(
      await prisma.notification.count({
        where: { recipientUserId: driver.userId, eventKey: 'booking.reschedule_cancelled' },
      })
    ).toBe(1);
    expect((await listDriverPendingReschedules(driver.userId)).length).toBe(0);
  });

  it('rejects overlap with another booking, a slot outside availability and too-soon / same start', async () => {
    const { driver, customer } = await setup();
    const other = await makeCustomer(MOBILES[3], 'Other Customer');
    const mine = await book(customer, driver.profileId, 24, 2);
    await book(other, driver.profileId, 50, 3); // occupies 50h-53h

    // overlap (immediate path, REQUESTED)
    await expect(
      requestReschedule(customer, mine.id, { newStartAt: iso(51) }, 'c')
    ).rejects.toThrow(/another booking/);
    // outside the availability window (ends at +480h)
    await expect(
      requestReschedule(customer, mine.id, { newStartAt: iso(24 * 20) }, 'c')
    ).rejects.toThrow(ConflictError);
    // too soon (inside 2 hours)
    await expect(requestReschedule(customer, mine.id, { newStartAt: iso(1) }, 'c')).rejects.toThrow(
      ValidationError
    );
    // same start
    await expect(
      requestReschedule(customer, mine.id, { newStartAt: mine.scheduledStartAt }, 'c')
    ).rejects.toThrow(ValidationError);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: mine.id } });
    expect(row.scheduledStartAt.toISOString()).toBe(mine.scheduledStartAt);
  });

  it('re-validates on approval when the driver became unavailable, and expires stale requests', async () => {
    const { driver, customer } = await setup();
    const booking = await book(customer, driver.profileId, 24);
    await driverAcceptBooking(driver.userId, booking.id, 'corr-acc');
    const { request } = await requestReschedule(customer, booking.id, { newStartAt: iso(60) }, 'c');

    // Split the AVAILABLE window so an UNAVAILABLE block covers the requested slot
    await updateDriverAvailability(driver.userId, driver.windowId, {
      startAt: iso(1),
      endAt: iso(40),
    });
    await createDriverAvailability(driver.userId, {
      startAt: iso(40),
      endAt: iso(70),
      status: 'UNAVAILABLE',
    });
    const feas = await checkRescheduleFeasibility(driver.userId, request.id);
    expect(feas.feasible).toBe(false);
    await expect(
      respondToReschedule(driver.userId, request.id, { decision: 'APPROVE' }, 'c')
    ).rejects.toThrow(ConflictError);
    const stillPending = await prisma.bookingRescheduleRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(stillPending.status).toBe('PENDING');

    // Expiry: push the requested start into the past, approve => EXPIRED + error
    await prisma.bookingRescheduleRequest.update({
      where: { id: request.id },
      data: { newStartAt: new Date(Date.now() - H), newEndAt: new Date(Date.now() + H) },
    });
    await expect(
      respondToReschedule(driver.userId, request.id, { decision: 'APPROVE' }, 'c')
    ).rejects.toThrow(/expired/i);
    expect(
      (await prisma.bookingRescheduleRequest.findUniqueOrThrow({ where: { id: request.id } }))
        .status
    ).toBe('EXPIRED');
  });

  it('lazily expires pending requests when listed', async () => {
    const { driver, customer } = await setup();
    const booking = await book(customer, driver.profileId, 24);
    await driverAcceptBooking(driver.userId, booking.id, 'corr-acc');
    const { request } = await requestReschedule(customer, booking.id, { newStartAt: iso(60) }, 'c');
    await prisma.bookingRescheduleRequest.update({
      where: { id: request.id },
      data: { newStartAt: new Date(Date.now() - H), newEndAt: new Date(Date.now() + H) },
    });
    expect(await listDriverPendingReschedules(driver.userId)).toHaveLength(0);
    expect(
      (await prisma.bookingRescheduleRequest.findUniqueOrThrow({ where: { id: request.id } }))
        .status
    ).toBe('EXPIRED');
    const state = await getRescheduleState(customer, booking.id);
    expect(state.pending).toBeNull();
    expect(state.last?.status).toBe('EXPIRED');
  });

  it('allows at most two approved reschedules per booking', async () => {
    const { driver, customer } = await setup();
    const booking = await book(customer, driver.profileId, 24);
    await driverAcceptBooking(driver.userId, booking.id, 'corr-acc');
    for (const hours of [60, 84]) {
      const { request } = await requestReschedule(
        customer,
        booking.id,
        { newStartAt: iso(hours) },
        'c'
      );
      await respondToReschedule(driver.userId, request.id, { decision: 'APPROVE' }, 'c');
    }
    await expect(
      requestReschedule(customer, booking.id, { newStartAt: iso(120) }, 'c')
    ).rejects.toThrow(/at most 2 times/);
    const state = await getRescheduleState(customer, booking.id);
    expect(state).toMatchObject({
      canRequest: false,
      blockedReason: 'MAX_RESCHEDULES',
      approvedCount: 2,
    });
  });

  it('rejects a cancelled booking and keeps ownership isolated', async () => {
    const { driver, customer } = await setup();
    const driver2 = await makeDriver(MOBILES[1], 'Second Driver');
    const other = await makeCustomer(MOBILES[3], 'Other Customer');
    const booking = await book(customer, driver.profileId, 24);
    await driverAcceptBooking(driver.userId, booking.id, 'corr-acc');
    const { request } = await requestReschedule(customer, booking.id, { newStartAt: iso(60) }, 'c');

    // another customer: 404 everywhere
    await expect(getRescheduleState(other, booking.id)).rejects.toThrow(NotFoundError);
    await expect(
      requestReschedule(other, booking.id, { newStartAt: iso(70) }, 'c')
    ).rejects.toThrow(NotFoundError);
    await expect(cancelPendingReschedule(other, booking.id, 'c')).rejects.toThrow(NotFoundError);
    // another driver: cannot see or answer
    expect(await listDriverPendingReschedules(driver2.userId)).toHaveLength(0);
    await expect(
      respondToReschedule(driver2.userId, request.id, { decision: 'APPROVE' }, 'c')
    ).rejects.toThrow(NotFoundError);
    await expect(checkRescheduleFeasibility(driver2.userId, request.id)).rejects.toThrow(
      NotFoundError
    );
    // the customer cannot approve their own request (a customer has no driver profile scope)
    await expect(
      respondToReschedule(customer, request.id, { decision: 'APPROVE' }, 'c')
    ).rejects.toThrow(NotFoundError);

    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED' } });
    await prisma.bookingRescheduleRequest.update({
      where: { id: request.id },
      data: { status: 'CANCELLED' },
    });
    await expect(
      requestReschedule(customer, booking.id, { newStartAt: iso(70) }, 'c')
    ).rejects.toThrow(ConflictError);
  });

  it('protects accepted bookings from UNAVAILABLE blocks and window shrinking; warns for requested ones', async () => {
    const { driver, customer } = await setup();
    const other = await makeCustomer(MOBILES[3], 'Other Customer');
    const accepted = await book(customer, driver.profileId, 24, 2);
    await driverAcceptBooking(driver.userId, accepted.id, 'corr-acc');
    await book(other, driver.profileId, 100, 2); // stays REQUESTED

    await expect(
      createDriverAvailability(driver.userId, {
        startAt: iso(23),
        endAt: iso(27),
        status: 'UNAVAILABLE',
      })
    ).rejects.toThrow(/1 accepted booking/);

    // shrinking the AVAILABLE window so it no longer covers the accepted booking is blocked too
    await expect(
      updateDriverAvailability(driver.userId, driver.windowId, { startAt: iso(30) })
    ).rejects.toThrow(ConflictError);

    // requested-only overlap: allowed, with a warning
    const slot = await createDriverAvailability(driver.userId, {
      startAt: iso(99.5),
      endAt: iso(103),
      status: 'UNAVAILABLE',
    }).catch((e) => e);
    // The AVAILABLE window overlaps, so the DB exclusion constraint answers first: ConflictError
    expect(slot).toBeInstanceOf(ConflictError);
    expect(String((slot as Error).message)).not.toMatch(/accepted booking/);

    // After carving out a gap the UNAVAILABLE block over the REQUESTED booking returns a warning
    await updateDriverAvailability(driver.userId, driver.windowId, { endAt: iso(90) });
    const free = await createDriverAvailability(driver.userId, {
      startAt: iso(95),
      endAt: iso(110),
      status: 'UNAVAILABLE',
    });
    expect(free.warnings).toEqual({ affectedRequestedBookings: 1 });

    // deleting windows stays possible; the calendar then reports uncovered bookings as conflicts
    await deleteDriverAvailability(driver.userId, driver.windowId);
    const cal = await getDriverCalendar(
      driver.userId,
      new Date(),
      new Date(Date.now() + 10 * 24 * H)
    );
    expect(
      cal.conflicts.some((c) => c.kind === 'BOOKING_NOT_COVERED' && c.bookingId === accepted.id)
    ).toBe(true);
  });

  it('serves the driver calendar scoped to the signed-in driver', async () => {
    const { driver, customer } = await setup();
    const driver2 = await makeDriver(MOBILES[1], 'Second Driver');
    const booking = await book(customer, driver.profileId, 24, 2);
    const mine = await getDriverCalendar(
      driver.userId,
      new Date(),
      new Date(Date.now() + 5 * 24 * H)
    );
    const bk = mine.bookings.find((b) => b.id === booking.id);
    expect(bk).toMatchObject({
      phase: 'REQUESTED',
      customerFirstName: 'Reschedule',
      paymentPreference: 'CASH',
    });
    expect(mine.availability.length).toBe(1);
    const theirs = await getDriverCalendar(
      driver2.userId,
      new Date(),
      new Date(Date.now() + 5 * 24 * H)
    );
    expect(theirs.bookings).toHaveLength(0);
    await expect(
      getDriverCalendar(driver.userId, new Date(), new Date(Date.now() + 90 * 24 * H))
    ).rejects.toThrow(ValidationError);
  });
});
