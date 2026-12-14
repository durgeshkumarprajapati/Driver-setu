import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  dispatchNotification,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/modules/notifications';
import {
  createTripDispute,
  createTripReview,
  listAdminDisputes,
  moderateTripReview,
  updateAdminDispute,
} from '@/modules/disputes';
import { createOfferCoupon, updateOfferCoupon } from '@/modules/offers';
import { createPaymentForCompletedTrip } from '@/modules/payment';
import { listUnifiedAuditLogs } from '@/modules/administration';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { prisma } from '@/shared/database/prisma';
import { ConflictError, ForbiddenError, NotFoundError } from '@/shared/errors';

describe('Phase 9 operations, notifications, disputes, offers & audit integration (PostgreSQL)', () => {
  const testMobiles = ['+919900990001', '+919900990002', '+919900990003', '+919900990004'];
  const testCouponCode = 'PHASE9TEST10';

  async function cleanup() {
    await prisma.couponRedemption.deleteMany({
      where: { coupon: { code: testCouponCode } },
    });
    await prisma.offerCoupon.deleteMany({
      where: { code: testCouponCode },
    });
    await prisma.payment.deleteMany({
      where: { customer: { normalizedMobile: { in: testMobiles } } },
    });
    await prisma.booking.deleteMany({
      where: { customer: { normalizedMobile: { in: testMobiles } } },
    });
    await prisma.adminAuditLog.deleteMany({
      where: {
        action: {
          in: ['DISPUTE_RESOLVED', 'REVIEW_FLAGGED', 'OFFER_CREATED', 'OFFER_DEACTIVATED'],
        },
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

  it('dispatches idempotent notifications, isolates recipients, and tracks read/delivery state', async () => {
    const cust = await registerCustomer({
      fullName: 'Notif Customer',
      mobileNumber: '+919900990001',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const other = await registerCustomer({
      fullName: 'Other User',
      mobileNumber: '+919900990002',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });

    const first = await dispatchNotification({
      recipientUserId: cust.user.id,
      category: 'BOOKING',
      eventKey: 'booking.accepted',
      idempotencyKey: `test-idem-${cust.user.id}`,
      titleKey: 'notifications.events.bookingAcceptedTitle',
      bodyKey: 'notifications.events.bookingAcceptedBody',
      params: { bookingRef: 'BK-999', otpCode: '123456' },
      actionUrl: '/customer/bookings',
    });

    expect(first).not.toBeNull();
    expect(first!.params).toEqual({ bookingRef: 'BK-999' });
    const inAppDelivery = first!.deliveries.find((d) => d.channel === 'IN_APP');
    expect(inAppDelivery?.status).toBe('DELIVERED');

    // Duplicate idempotencyKey returns existing record without creating a second notification
    await dispatchNotification({
      recipientUserId: cust.user.id,
      category: 'BOOKING',
      eventKey: 'booking.accepted',
      idempotencyKey: `test-idem-${cust.user.id}`,
      titleKey: 'notifications.events.bookingAcceptedTitle',
      bodyKey: 'notifications.events.bookingAcceptedBody',
      params: { bookingRef: 'BK-999' },
    });

    const list = await listUserNotifications(cust.user.id, { limit: 20 });
    expect(list.notifications).toHaveLength(1);
    expect(list.unreadCount).toBe(1);

    // Ownership isolation
    await expect(markNotificationRead(other.user.id, first!.id)).rejects.toBeInstanceOf(
      NotFoundError
    );

    await markAllNotificationsRead(cust.user.id);
    const afterRead = await listUserNotifications(cust.user.id, { limit: 20 });
    expect(afterRead.unreadCount).toBe(0);
  });

  it('handles trip disputes, single-review enforcement, offers/coupons, and unified audit logs', async () => {
    const cust = await registerCustomer({
      fullName: 'Dispute Customer',
      mobileNumber: '+919900990001',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const outsider = await registerCustomer({
      fullName: 'Outsider',
      mobileNumber: '+919900990002',
      password: 'Password123',
      preferredLocale: 'en',
      defaultCity: 'Jabalpur',
    });
    const drv = await registerDriver({
      fullName: 'Trip Driver',
      mobileNumber: '+919900990003',
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const admin = await prisma.user.create({
      data: {
        fullName: 'Ops Admin',
        normalizedMobile: '+919900990004',
        passwordHash: 'hash',
        roleAssignments: { create: { role: 'ADMIN' } },
      },
    });

    const drvProfile = await prisma.driverProfile.findUniqueOrThrow({
      where: { userId: drv.user.id },
    });

    const now = new Date();
    const booking = await prisma.booking.create({
      data: {
        bookingRef: `BK-P9-${Date.now()}`,
        customerUserId: cust.user.id,
        driverProfileId: drvProfile.id,
        bookingType: 'HOURLY',
        status: 'ACCEPTED',
        pickupAddressText: 'Bandra West',
        pickupCity: 'Jabalpur',
        scheduledStartAt: now,
        scheduledEndAt: new Date(now.getTime() + 7_200_000),
        durationHours: 2,
      },
    });
    const trip = await prisma.trip.create({
      data: {
        bookingId: booking.id,
        status: 'TRIP_COMPLETED',
        completedAt: now,
      },
    });

    // Outsider cannot dispute another user's trip
    await expect(
      createTripDispute(outsider.user.id, 'CUSTOMER', {
        tripId: trip.id,
        category: 'SERVICE_QUALITY',
        description: 'Trying to file a dispute for someone else trip',
      })
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Owner submits dispute
    const dispute = await createTripDispute(cust.user.id, 'CUSTOMER', {
      tripId: trip.id,
      category: 'BILLING_ISSUE',
      description: 'Need clarification on trip billing breakdown',
    });
    expect(dispute.status).toBe('OPEN');

    // Admin resolves dispute + writes audit log
    const resolved = await updateAdminDispute(admin.id, dispute.id, {
      status: 'RESOLVED',
      resolutionNote: 'Clarified fare breakdown with customer.',
      assignToSelf: true,
    });
    expect(resolved.status).toBe('RESOLVED');
    expect((await listAdminDisputes('RESOLVED')).some((d) => d.id === dispute.id)).toBe(true);

    // Review: 1 per completed trip
    const review = await createTripReview(cust.user.id, {
      tripId: trip.id,
      rating: 5,
      comment: 'Punctual and careful driver.',
    });
    expect(review.rating).toBe(5);
    await expect(
      createTripReview(cust.user.id, { tripId: trip.id, rating: 4 })
    ).rejects.toBeInstanceOf(ConflictError);

    const flagged = await moderateTripReview(admin.id, review.id, {
      moderationStatus: 'FLAGGED',
      moderationNote: 'Test moderation audit',
    });
    expect(flagged.moderationStatus).toBe('FLAGGED');

    // Offer coupon creation + server-side payment discount integration
    const offer = await createOfferCoupon(admin.id, {
      code: testCouponCode,
      title: 'Phase 9 10% Off',
      discountType: 'PERCENTAGE',
      discountValue: 1000, // 10%
      minBookingPaise: 10000,
      perCustomerLimit: 1,
      validFrom: new Date(now.getTime() - 60_000).toISOString(),
      validUntil: new Date(now.getTime() + 86_400_000).toISOString(),
      isActive: true,
    });
    expect(offer.code).toBe(testCouponCode);

    const payment = await createPaymentForCompletedTrip(
      cust.user.id,
      {
        tripId: trip.id,
        idempotencyKey: `idem-p9-${trip.id}`,
        couponCode: testCouponCode,
      },
      'corr-p9-1'
    );
    expect(payment.amountPaise).toBeLessThan(29900 * 2);

    const deactivated = await updateOfferCoupon(admin.id, offer.id, { isActive: false });
    expect(deactivated.isActive).toBe(false);

    const { logs: auditLogs } = await listUnifiedAuditLogs({ limit: 20 });
    expect(auditLogs.some((l) => l.action === 'DISPUTE_RESOLVED')).toBe(true);
    expect(auditLogs.some((l) => l.action === 'OFFER_CREATED')).toBe(true);
    expect(auditLogs.some((l) => l.action === 'OFFER_DEACTIVATED')).toBe(true);
  });
});
