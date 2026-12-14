import 'dotenv/config';
import { createECDH, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Only the outbound HTTP call to the browser vendor's push service is mocked; everything else
// (database rows, ownership, delivery bookkeeping, localisation) is real.
vi.mock('web-push', async (importOriginal) => {
  const actual = await importOriginal<typeof import('web-push')>();
  return { ...actual, sendNotification: vi.fn() };
});

import { WebPushError, generateVAPIDKeys, sendNotification } from 'web-push';
import { registerCustomer, registerDriver } from '@/modules/identity';
import {
  dispatchNotification,
  removePushSubscription,
  savePushSubscription,
  sendTestPush,
} from '@/modules/notifications';
import { prisma } from '@/shared/database/prisma';
import { AppError, ConflictError } from '@/shared/errors';

const sendMock = vi.mocked(sendNotification);
const MOBILES = ['+919900440001', '+919900440002'];

const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function browserSubscription(id: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/it-${id}-${randomBytes(6).toString('hex')}`,
    expirationTime: null as number | null,
    keys: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(randomBytes(16)) },
  };
}

const ACCEPTED = { statusCode: 201, body: '', headers: {} };

describe('Web Push (VAPID) integration (PostgreSQL)', () => {
  const saved: Record<string, string | undefined> = {};

  async function cleanup() {
    await prisma.user.deleteMany({ where: { normalizedMobile: { in: MOBILES } } });
  }

  async function users() {
    const drv = await registerDriver({
      fullName: 'Push Driver',
      mobileNumber: MOBILES[0]!,
      password: 'Password123',
      preferredLocale: 'hi',
      primaryCity: 'Jabalpur',
    });
    const cust = await registerCustomer({
      fullName: 'Push Customer',
      mobileNumber: MOBILES[1]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    return { drv, cust };
  }

  const request = (userId: string, key: string) => ({
    recipientUserId: userId,
    category: 'BOOKING' as const,
    eventKey: 'booking.requested',
    idempotencyKey: `push-it:${key}`,
    titleKey: 'notifications.events.bookingRequestedTitle',
    bodyKey: 'notifications.events.bookingRequestedBody',
    params: { bookingRef: 'DS-IT1', pickupCity: 'Jabalpur' },
    actionUrl: '/driver',
  });

  beforeAll(() => {
    for (const k of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'])
      saved[k] = process.env[k];
    const keys = generateVAPIDKeys();
    process.env['VAPID_PUBLIC_KEY'] = keys.publicKey;
    process.env['VAPID_PRIVATE_KEY'] = keys.privateKey;
    process.env['VAPID_SUBJECT'] = 'mailto:ops@example.com';
  });

  beforeEach(async () => {
    sendMock.mockReset();
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('pushes a booking notification to a subscribed browser in the recipient language and records it', async () => {
    const { drv } = await users();
    const sub = browserSubscription('a');
    await savePushSubscription(drv.user.id, sub, 'Mozilla/5.0 Test');
    sendMock.mockResolvedValue(ACCEPTED);

    const n = await dispatchNotification(request(drv.user.id, 'a'));
    expect(n).not.toBeNull();

    const deliveries = await prisma.notificationDelivery.findMany({
      where: { notificationId: n!.id },
    });
    expect(deliveries.map((d) => d.channel).sort()).toEqual(['IN_APP', 'PUSH']);
    const push = deliveries.find((d) => d.channel === 'PUSH')!;
    expect(push.status).toBe('DELIVERED');
    expect(push.providerName).toBe('webpush');
    expect(push.lastError).toBeNull();

    expect(sendMock).toHaveBeenCalledTimes(1);
    const [target, body, options] = sendMock.mock.calls[0]!;
    expect((target as { endpoint: string }).endpoint).toBe(sub.endpoint);
    const payload = JSON.parse(body as string) as {
      title: string;
      body: string;
      url: string;
      tag: string;
    };
    expect(payload.title).toBe('नया बुकिंग अनुरोध'); // driver's preferredLocale is hi
    expect(payload.body).toContain('DS-IT1');
    expect(payload.url).toBe('/hi/driver');
    expect(payload.tag).toBe('booking.requested');
    expect(options?.vapidDetails?.subject).toBe('mailto:ops@example.com');

    const row = await prisma.pushSubscription.findUnique({ where: { endpoint: sub.endpoint } });
    expect(row?.lastSuccessAt).not.toBeNull();
    expect(row?.failureCount).toBe(0);
  });

  it('adds no PUSH channel for a user with no subscription', async () => {
    const { cust } = await users();
    const n = await dispatchNotification(request(cust.user.id, 'none'));
    const deliveries = await prisma.notificationDelivery.findMany({
      where: { notificationId: n!.id },
    });
    expect(deliveries.map((d) => d.channel)).toEqual(['IN_APP']);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('marks FAILED and deletes the subscription when the push service says it is gone (410)', async () => {
    const { cust } = await users();
    const sub = browserSubscription('gone');
    await savePushSubscription(cust.user.id, sub, null);
    sendMock.mockRejectedValue(new WebPushError('Gone', 410, {}, '', sub.endpoint));

    const n = await dispatchNotification(request(cust.user.id, 'gone'));
    const push = await prisma.notificationDelivery.findFirst({
      where: { notificationId: n!.id, channel: 'PUSH' },
    });
    expect(push?.status).toBe('FAILED');
    expect(push?.lastError).toContain('410');
    expect(push?.lastError).not.toContain('fcm.googleapis.com'); // no endpoint leakage
    expect(await prisma.pushSubscription.count({ where: { userId: cust.user.id } })).toBe(0);
    // The in-app notification is still delivered
    const inApp = await prisma.notificationDelivery.findFirst({
      where: { notificationId: n!.id, channel: 'IN_APP' },
    });
    expect(inApp?.status).toBe('DELIVERED');
  });

  it('keeps a subscription on transient errors until repeated failures, then prunes it', async () => {
    const { cust } = await users();
    const sub = browserSubscription('flaky');
    await savePushSubscription(cust.user.id, sub, null);
    sendMock.mockRejectedValue(new WebPushError('Server error', 500, {}, '', sub.endpoint));

    await dispatchNotification(request(cust.user.id, 'f1'));
    const after1 = await prisma.pushSubscription.findUnique({ where: { endpoint: sub.endpoint } });
    expect(after1?.failureCount).toBe(1);

    for (let i = 2; i <= 5; i += 1) await dispatchNotification(request(cust.user.id, `f${i}`));
    expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(0);
  });

  it('delivers if at least one of several browsers accepts', async () => {
    const { drv } = await users();
    const live = browserSubscription('live');
    const dead = browserSubscription('dead');
    await savePushSubscription(drv.user.id, live, null);
    await savePushSubscription(drv.user.id, dead, null);
    sendMock.mockImplementation(async (s) => {
      if ((s as { endpoint: string }).endpoint === dead.endpoint) {
        throw new WebPushError('Gone', 404, {}, '', dead.endpoint);
      }
      return ACCEPTED;
    });

    const n = await dispatchNotification(request(drv.user.id, 'multi'));
    const push = await prisma.notificationDelivery.findFirst({
      where: { notificationId: n!.id, channel: 'PUSH' },
    });
    expect(push?.status).toBe('DELIVERED');
    expect(push?.providerMessageId).toBe('1/2 endpoints accepted');
    const remaining = await prisma.pushSubscription.findMany({ where: { userId: drv.user.id } });
    expect(remaining.map((r) => r.endpoint)).toEqual([live.endpoint]);
  });

  it('enforces ownership: users can only remove their own subscription; a browser follows its latest login', async () => {
    const { drv, cust } = await users();
    const sub = browserSubscription('own');
    await savePushSubscription(drv.user.id, sub, null);

    await removePushSubscription(cust.user.id, sub.endpoint); // not the owner: no effect
    expect(
      (await prisma.pushSubscription.findUnique({ where: { endpoint: sub.endpoint } }))?.userId
    ).toBe(drv.user.id);

    await savePushSubscription(cust.user.id, sub, null); // same browser, signs in as another user
    expect(
      (await prisma.pushSubscription.findUnique({ where: { endpoint: sub.endpoint } }))?.userId
    ).toBe(cust.user.id);

    await removePushSubscription(cust.user.id, sub.endpoint);
    expect(await prisma.pushSubscription.count({ where: { endpoint: sub.endpoint } })).toBe(0);
  });

  it('caps stored subscriptions per user and refuses to subscribe when VAPID is not configured', async () => {
    const { drv } = await users();
    for (let i = 0; i < 12; i += 1)
      await savePushSubscription(drv.user.id, browserSubscription(`cap${i}`), null);
    expect(await prisma.pushSubscription.count({ where: { userId: drv.user.id } })).toBe(10);

    const priv = process.env['VAPID_PRIVATE_KEY'];
    delete process.env['VAPID_PRIVATE_KEY'];
    await expect(
      savePushSubscription(drv.user.id, browserSubscription('nocfg'), null)
    ).rejects.toThrow(AppError);
    process.env['VAPID_PRIVATE_KEY'] = priv;
  });

  it('sends a test push only to the caller, and tells a user with no subscription to enable it first', async () => {
    const { drv, cust } = await users();
    await savePushSubscription(drv.user.id, browserSubscription('t'), null);
    sendMock.mockResolvedValue(ACCEPTED);

    expect(await sendTestPush(drv.user.id)).toEqual({ sent: 1, failed: 0, total: 1 });
    expect(sendMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(sendMock.mock.calls[0]![1] as string) as { title: string };
    expect(payload.title).toBe('टेस्ट सूचना');

    await expect(sendTestPush(cust.user.id)).rejects.toThrow(ConflictError);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });
});
