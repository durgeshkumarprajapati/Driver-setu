import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { registerCustomer, registerDriver } from '@/modules/identity';
import { getRateLimiter } from '@/modules/identity/infrastructure/rate-limit/rate-limiter';
import {
  CHAT_MAX_MESSAGES_PER_BOOKING,
  adminViewChat,
  getChatThread,
  getUnreadChatCount,
  sendChatMessage,
} from '@/modules/chat';
import type { AuthSession } from '@/shared/auth';
import { prisma } from '@/shared/database/prisma';
import { AppError, ConflictError, NotFoundError } from '@/shared/errors';

const H = 3_600_000;
const DAY = 24 * H;

describe('booking chat (PostgreSQL)', () => {
  const mobiles = [
    '+919902020001', // customer A
    '+919902020002', // customer B (stranger)
    '+919902020003', // driver
    '+919902020004', // driver 2 (stranger)
    '+919902020005', // admin
  ];

  async function cleanup() {
    const users = await prisma.user.findMany({
      where: { normalizedMobile: { in: mobiles } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.adminAuditLog.deleteMany({ where: { adminUserId: { in: ids } } });
    await prisma.notification.deleteMany({ where: { recipientUserId: { in: ids } } });
    await prisma.booking.deleteMany({ where: { customerUserId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  beforeEach(cleanup);
  afterAll(cleanup);

  const session = (userId: string, role: 'CUSTOMER' | 'DRIVER' | 'ADMIN'): AuthSession => ({
    userId,
    roles: [role],
    role,
  });

  async function setup() {
    const a = await registerCustomer({
      fullName: 'Chat Customer A',
      mobileNumber: mobiles[0]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const b = await registerCustomer({
      fullName: 'Chat Customer B',
      mobileNumber: mobiles[1]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const d = await registerDriver({
      fullName: 'Chat Driver',
      mobileNumber: mobiles[2]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const d2 = await registerDriver({
      fullName: 'Chat Driver Two',
      mobileNumber: mobiles[3]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const admin = await prisma.user.create({
      data: {
        fullName: 'Chat Admin',
        normalizedMobile: mobiles[4]!,
        passwordHash: 'hash',
        status: 'ACTIVE',
        roleAssignments: { create: { role: 'ADMIN' } },
        adminProfile: { create: { department: 'Support', isSuperAdmin: false } },
      },
    });
    return {
      aId: a.user.id,
      dId: d.user.id,
      a: session(a.user.id, 'CUSTOMER'),
      b: session(b.user.id, 'CUSTOMER'),
      d: session(d.user.id, 'DRIVER'),
      d2: session(d2.user.id, 'DRIVER'),
      adminId: admin.id,
    };
  }

  async function makeBooking(
    customerUserId: string,
    driverUserId: string,
    over: Partial<{
      status: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
      respondedAt: Date | null;
      cancelledAt: Date | null;
      start: Date;
      end: Date;
    }> = {}
  ) {
    const driverProfile = await prisma.driverProfile.findUniqueOrThrow({
      where: { userId: driverUserId },
    });
    const start = over.start ?? new Date(Date.now() - H);
    const status = over.status ?? 'ACCEPTED';
    return prisma.booking.create({
      data: {
        bookingRef: `BK-CHT-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
        customerUserId,
        driverProfileId: driverProfile.id,
        bookingType: 'HOURLY',
        status,
        respondedAt:
          over.respondedAt !== undefined
            ? over.respondedAt
            : status === 'REQUESTED'
              ? null
              : new Date(),
        cancelledAt: over.cancelledAt ?? null,
        pickupAddressText: 'Napier Town',
        pickupCity: 'Jabalpur',
        scheduledStartAt: start,
        scheduledEndAt: over.end ?? new Date(start.getTime() + 2 * H),
        durationHours: 2,
      },
    });
  }

  it('lets customer and driver exchange messages, oldest first, with read receipts', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);

    const m1 = await sendChatMessage(s.a, booking.id, { body: '  I am at the gate  ' });
    expect(m1.body).toBe('I am at the gate');
    expect(m1.mine).toBe(true);
    expect(m1.senderRole).toBe('CUSTOMER');
    await sendChatMessage(s.d, booking.id, { body: 'On my way' });

    // Driver opens: sees both, the customer's message is marked read (1 newly read)
    const driverView = await getChatThread(s.d, booking.id, {});
    expect(driverView.chatState).toBe('OPEN');
    expect(driverView.otherPartyName).toBe('Chat Customer A');
    expect(driverView.messages.map((m) => m.body)).toEqual(['I am at the gate', 'On my way']);
    expect(driverView.messages.map((m) => m.mine)).toEqual([false, true]);
    expect(driverView.unreadCount).toBe(1);

    const row = await prisma.bookingMessage.findUniqueOrThrow({ where: { id: m1.id } });
    expect(row.readAt).not.toBeNull();
    const driverOwn = await prisma.bookingMessage.findMany({
      where: { bookingId: booking.id, senderRole: 'DRIVER' },
    });
    expect(driverOwn[0]!.readAt).toBeNull(); // not read until the customer opens

    const customerView = await getChatThread(s.a, booking.id, {});
    expect(customerView.otherPartyName).toBe('Chat Driver');
    expect(customerView.unreadCount).toBe(1);
    expect((await getChatThread(s.a, booking.id, {})).unreadCount).toBe(0);
  });

  it('supports the after cursor and limit', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    const sent = [];
    for (let i = 0; i < 5; i++) {
      sent.push(await sendChatMessage(s.a, booking.id, { body: `msg ${i}` }));
    }
    const last2 = await getChatThread(s.d, booking.id, { limit: 2 });
    expect(last2.messages.map((m) => m.body)).toEqual(['msg 3', 'msg 4']);
    const after = await getChatThread(s.d, booking.id, { after: sent[1]!.id });
    expect(after.messages.map((m) => m.body)).toEqual(['msg 2', 'msg 3', 'msg 4']);
    const none = await getChatThread(s.d, booking.id, { after: sent[4]!.id });
    expect(none.messages).toEqual([]);
  });

  it('gives strangers and unknown ids a 404, for read and write', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    await sendChatMessage(s.a, booking.id, { body: 'private' });
    for (const stranger of [s.b, s.d2]) {
      await expect(getChatThread(stranger, booking.id, {})).rejects.toBeInstanceOf(NotFoundError);
      await expect(sendChatMessage(stranger, booking.id, { body: 'hi' })).rejects.toBeInstanceOf(
        NotFoundError
      );
    }
    await expect(getChatThread(s.a, 'does-not-exist', {})).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.bookingMessage.count({ where: { bookingId: booking.id } })).toBe(1);
  });

  it('is closed for REQUESTED, REJECTED and CANCELLED-before-acceptance', async () => {
    const s = await setup();
    const cases = [
      await makeBooking(s.aId, s.dId, { status: 'REQUESTED' }),
      await makeBooking(s.aId, s.dId, { status: 'REJECTED' }),
      await makeBooking(s.aId, s.dId, {
        status: 'CANCELLED',
        respondedAt: null,
        cancelledAt: new Date(),
      }),
    ];
    for (const b of cases) {
      const thread = await getChatThread(s.a, b.id, {});
      expect(thread.chatState).toBe('CLOSED');
      expect(thread.messages).toEqual([]);
      await expect(sendChatMessage(s.a, b.id, { body: 'hello' })).rejects.toBeInstanceOf(
        ConflictError
      );
      await expect(sendChatMessage(s.d, b.id, { body: 'hello' })).rejects.toBeInstanceOf(
        ConflictError
      );
    }
  });

  it('keeps a booking cancelled after acceptance readable but read-only, then 404 after 30 days', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    await sendChatMessage(s.a, booking.id, { body: 'before cancel' });
    const cancelledAt = new Date();
    await prisma.booking.update({
      where: { id: booking.id },
      data: { status: 'CANCELLED', cancelledAt },
    });
    const thread = await getChatThread(s.d, booking.id, {});
    expect(thread.chatState).toBe('READ_ONLY');
    expect(thread.messages).toHaveLength(1);
    await expect(sendChatMessage(s.a, booking.id, { body: 'x' })).rejects.toBeInstanceOf(
      ConflictError
    );
    const later = new Date(cancelledAt.getTime() + 30 * DAY + 1000);
    await expect(getChatThread(s.d, booking.id, {}, later)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('turns READ_ONLY 24h after trip completion and 404 after 30 days (fake dates)', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    const completedAt = new Date(Date.now() - 2 * H);
    await prisma.trip.create({
      data: { bookingId: booking.id, status: 'TRIP_COMPLETED', completedAt },
    });
    await sendChatMessage(s.a, booking.id, { body: 'thanks' });

    const justBefore = new Date(completedAt.getTime() + DAY - 1000);
    const atBoundary = new Date(completedAt.getTime() + DAY);
    const expired = new Date(completedAt.getTime() + 30 * DAY);
    expect((await getChatThread(s.a, booking.id, {}, justBefore)).chatState).toBe('OPEN');
    await expect(
      sendChatMessage(s.d, booking.id, { body: 'welcome' }, justBefore)
    ).resolves.toBeTruthy();
    expect((await getChatThread(s.a, booking.id, {}, atBoundary)).chatState).toBe('READ_ONLY');
    await expect(
      sendChatMessage(s.d, booking.id, { body: 'late' }, atBoundary)
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(getChatThread(s.a, booking.id, {}, expired)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('uses the scheduled end when there is no completed trip', async () => {
    const s = await setup();
    const start = new Date(Date.now() - 3 * DAY);
    const booking = await makeBooking(s.aId, s.dId, {
      start,
      end: new Date(start.getTime() + 2 * H),
    });
    // ended ~2.9 days ago, so already past the 24h writable window
    expect((await getChatThread(s.a, booking.id, {})).chatState).toBe('READ_ONLY');
  });

  it('rate limits at 20 messages per minute per user per booking', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    await getRateLimiter().consume(`chat:${s.a.userId}:${booking.id}`, 0, 1); // touch limiter instance
    for (let i = 0; i < 20; i++) {
      await sendChatMessage(s.a, booking.id, { body: `m${i}` });
    }
    const err = await sendChatMessage(s.a, booking.id, { body: 'one too many' }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(429);
    // the other participant has their own bucket
    await expect(sendChatMessage(s.d, booking.id, { body: 'still fine' })).resolves.toBeTruthy();
  });

  it('caps a booking at 500 messages with a 409', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    await prisma.bookingMessage.createMany({
      data: Array.from({ length: CHAT_MAX_MESSAGES_PER_BOOKING }, (_, i) => ({
        bookingId: booking.id,
        senderUserId: s.aId,
        senderRole: 'CUSTOMER' as const,
        body: `bulk ${i}`,
      })),
    });
    await expect(sendChatMessage(s.d, booking.id, { body: 'over' })).rejects.toBeInstanceOf(
      ConflictError
    );
  });

  it('counts unread messages across bookings and clears them when a chat is opened', async () => {
    const s = await setup();
    const b1 = await makeBooking(s.aId, s.dId);
    const b2 = await makeBooking(s.aId, s.dId, { start: new Date(Date.now() + 5 * DAY) });
    await sendChatMessage(s.a, b1.id, { body: 'one' });
    await sendChatMessage(s.a, b1.id, { body: 'two' });
    await sendChatMessage(s.a, b2.id, { body: 'three' });
    expect(await getUnreadChatCount(s.d)).toBe(3);
    expect(await getUnreadChatCount(s.a)).toBe(0);
    expect(await getUnreadChatCount(s.b)).toBe(0);
    await getChatThread(s.d, b1.id, {});
    expect(await getUnreadChatCount(s.d)).toBe(1);
    await getChatThread(s.d, b2.id, {});
    expect(await getUnreadChatCount(s.d)).toBe(0);
  });

  it('creates at most one notification per recipient per 2-minute window, without the message text', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    const nowMs = Date.now();
    // Start of a 2-minute window, relative to now so the chat is still open when the test runs
    const t0 = new Date(nowMs - (nowMs % 120_000) + 10_000);
    await sendChatMessage(s.a, booking.id, { body: 'secret text one' }, t0);
    await sendChatMessage(
      s.a,
      booking.id,
      { body: 'secret text two' },
      new Date(t0.getTime() + 60_000)
    );
    const list = () =>
      prisma.notification.findMany({
        where: { recipientUserId: s.dId, eventKey: 'chat.message' },
      });
    const first = await list();
    expect(first).toHaveLength(1);
    expect(first[0]!.titleKey).toBe('notifications.events.chatMessageTitle');
    expect(first[0]!.bodyKey).toBe('notifications.events.chatMessageBody');
    expect(JSON.stringify(first[0]!.paramsJson)).not.toContain('secret');
    expect(first[0]!.paramsJson).toMatchObject({ name: 'Chat Customer A' });

    await sendChatMessage(
      s.a,
      booking.id,
      { body: 'secret text three' },
      new Date(t0.getTime() + 125_000)
    );
    expect(await list()).toHaveLength(2);
    // the sender is never notified of their own message
    expect(
      await prisma.notification.count({
        where: { recipientUserId: s.aId, eventKey: 'chat.message' },
      })
    ).toBe(0);
  });

  it('lets an admin read the chat and writes an audit row every time, without marking read', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    const m = await sendChatMessage(s.a, booking.id, { body: 'for the record' });
    const res1 = await adminViewChat(s.adminId, booking.id, {});
    await adminViewChat(s.adminId, booking.id, {});
    expect(res1.messages.map((x) => x.body)).toEqual(['for the record']);
    expect(res1.customerName).toBe('Chat Customer A');
    const audits = await prisma.adminAuditLog.findMany({
      where: { adminUserId: s.adminId, action: 'CHAT_VIEWED_BY_ADMIN' },
    });
    expect(audits).toHaveLength(2);
    expect(audits[0]!.targetId).toBe(booking.id);
    expect(audits[0]!.metadataJson).toMatchObject({ bookingId: booking.id });
    const row = await prisma.bookingMessage.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.readAt).toBeNull();
    await expect(adminViewChat(s.adminId, 'missing', {})).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses users without the chat:use permission', async () => {
    const s = await setup();
    const booking = await makeBooking(s.aId, s.dId);
    const admin = session(s.adminId, 'ADMIN');
    await expect(getChatThread(admin, booking.id, {})).rejects.toBeInstanceOf(AppError);
    await expect(sendChatMessage(admin, booking.id, { body: 'x' })).rejects.toBeInstanceOf(
      AppError
    );
  });
});
