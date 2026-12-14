import 'dotenv/config';
import { createECDH, randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Only the outbound call to the browser vendor's push service and the session lookup are mocked;
// preferences, dispatch, delivery bookkeeping and the database are real.
vi.mock('web-push', async (importOriginal) => {
  const actual = await importOriginal<typeof import('web-push')>();
  return { ...actual, sendNotification: vi.fn() };
});
vi.mock('@/modules/identity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/identity')>();
  return { ...actual, requirePermission: vi.fn() };
});

import { generateVAPIDKeys, sendNotification } from 'web-push';
import { GET as prefsGet, PUT as prefsPut } from '@/app/api/notifications/preferences/route';
import { registerCustomer, registerDriver, requirePermission } from '@/modules/identity';
import {
  dispatchNotification,
  savePushSubscription,
  type DispatchNotificationInput,
} from '@/modules/notifications';
import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from '@/modules/notifications/application/notification-preference-service';
import { prisma } from '@/shared/database/prisma';
import { ForbiddenError, ValidationError } from '@/shared/errors';

const sendMock = vi.mocked(sendNotification);
const requirePermissionMock = vi.mocked(requirePermission);
const MOBILES = ['+919901040010', '+919901040011', '+919901040012'];
const ACCEPTED = { statusCode: 201, body: '', headers: {} };

const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function browserSubscription(id: string) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/prefs-${id}-${randomBytes(6).toString('hex')}`,
    expirationTime: null as number | null,
    keys: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(randomBytes(16)) },
  };
}

describe('notification preferences (PostgreSQL)', () => {
  const saved: Record<string, string | undefined> = {};
  let seq = 0;

  const cleanup = () => prisma.user.deleteMany({ where: { normalizedMobile: { in: MOBILES } } });

  async function users() {
    const drv = await registerDriver({
      fullName: 'Prefs Driver',
      mobileNumber: MOBILES[0]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const cust = await registerCustomer({
      fullName: 'Prefs Customer',
      mobileNumber: MOBILES[1]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const other = await registerCustomer({
      fullName: 'Prefs Other',
      mobileNumber: MOBILES[2]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    return { drv: drv.user.id, cust: cust.user.id, other: other.user.id };
  }

  const notify = (
    userId: string,
    category: DispatchNotificationInput['category'],
    extra: Partial<DispatchNotificationInput> = {}
  ) =>
    dispatchNotification({
      recipientUserId: userId,
      category,
      eventKey: 'prefs.test',
      idempotencyKey: `prefs-it:${userId}:${category}:${seq++}`,
      titleKey: 'notifications.events.bookingRequestedTitle',
      bodyKey: 'notifications.events.bookingRequestedBody',
      params: { bookingRef: 'DS-PREF', pickupCity: 'Jabalpur' },
      actionUrl: '/driver',
      ...extra,
    });

  const deliveriesOf = async (notificationId: string) => {
    const rows = await prisma.notificationDelivery.findMany({ where: { notificationId } });
    return Object.fromEntries(rows.map((r) => [r.channel, r]));
  };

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
    sendMock.mockResolvedValue(ACCEPTED);
    requirePermissionMock.mockReset();
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  describe('GET / PUT service', () => {
    it('returns the full default matrix with locked flags', async () => {
      const u = await users();
      const cust = await getNotificationPreferences(u.cust);
      expect(cust.preferences.map((p) => p.category)).toEqual([
        'BOOKING',
        'TRIP',
        'PAYMENT',
        'KYC',
        'DISPUTE',
        'SECURITY',
        'OFFER',
      ]);
      for (const p of cust.preferences) {
        expect(p.pushEnabled).toBe(p.category !== 'OFFER');
        expect(p.emailEnabled).toBe(p.category !== 'OFFER');
        expect(p.locked).toBe(p.category === 'SECURITY');
      }
      const drv = await getNotificationPreferences(u.drv);
      expect(drv.isDriver).toBe(true);
      expect(drv.preferences.filter((p) => p.locked).map((p) => p.category)).toEqual([
        'KYC',
        'SECURITY',
      ]);
      expect(await prisma.notificationPreference.count({ where: { userId: u.cust } })).toBe(0);
    });

    it('upserts per category, merges partial updates and never duplicates rows', async () => {
      const u = await users();
      await updateNotificationPreferences(u.cust, {
        preferences: [{ category: 'BOOKING', pushEnabled: false }],
      });
      let m = await getNotificationPreferences(u.cust);
      expect(m.preferences.find((p) => p.category === 'BOOKING')).toMatchObject({
        pushEnabled: false,
        emailEnabled: true,
      });

      await updateNotificationPreferences(u.cust, {
        preferences: [
          { category: 'BOOKING', emailEnabled: false },
          { category: 'OFFER', emailEnabled: true },
        ],
      });
      m = await getNotificationPreferences(u.cust);
      expect(m.preferences.find((p) => p.category === 'BOOKING')).toMatchObject({
        pushEnabled: false,
        emailEnabled: false,
      });
      // A new OFFER row keeps the OFFER default (push off) for the channel not mentioned
      expect(m.preferences.find((p) => p.category === 'OFFER')).toMatchObject({
        pushEnabled: false,
        emailEnabled: true,
      });
      expect(
        await prisma.notificationPreference.count({
          where: { userId: u.cust, category: 'BOOKING' },
        })
      ).toBe(1);
    });

    it('rejects switching off a locked category and stores nothing', async () => {
      const u = await users();
      await expect(
        updateNotificationPreferences(u.cust, {
          preferences: [
            { category: 'BOOKING', pushEnabled: false },
            { category: 'SECURITY', pushEnabled: false },
          ],
        })
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        updateNotificationPreferences(u.drv, {
          preferences: [{ category: 'KYC', emailEnabled: false }],
        })
      ).rejects.toBeInstanceOf(ValidationError);
      // Nothing from the rejected request was applied
      expect(await prisma.notificationPreference.count({ where: { userId: u.cust } })).toBe(0);
      expect(await prisma.notificationPreference.count({ where: { userId: u.drv } })).toBe(0);

      // KYC is only locked for drivers; "on" for a locked category is a harmless no-op
      await updateNotificationPreferences(u.cust, {
        preferences: [{ category: 'KYC', pushEnabled: false }],
      });
      await updateNotificationPreferences(u.cust, {
        preferences: [{ category: 'SECURITY', pushEnabled: true, emailEnabled: true }],
      });
      expect(
        await prisma.notificationPreference.count({
          where: { userId: u.cust, category: 'SECURITY' },
        })
      ).toBe(0);
    });

    it('isolates users from each other', async () => {
      const u = await users();
      await updateNotificationPreferences(u.cust, {
        preferences: [{ category: 'PAYMENT', pushEnabled: false }],
      });
      const other = await getNotificationPreferences(u.other);
      expect(other.preferences.find((p) => p.category === 'PAYMENT')?.pushEnabled).toBe(true);
    });

    it('shows legacy customer settings as switched off, with a legacyOff flag', async () => {
      const u = await users();
      const profile = await prisma.customerProfile.findUniqueOrThrow({
        where: { userId: u.cust },
      });
      await prisma.customerPreference.create({
        data: { customerProfileId: profile.id, emailNotifications: false },
      });
      const m = await getNotificationPreferences(u.cust);
      expect(m.preferences.find((p) => p.category === 'PAYMENT')).toMatchObject({
        emailEnabled: false,
        legacyOff: { push: false, email: true },
      });
      expect(m.preferences.find((p) => p.category === 'SECURITY')?.emailEnabled).toBe(true);
    });
  });

  describe('API route', () => {
    const put = (body: unknown) =>
      prefsPut(
        new NextRequest('http://localhost/api/notifications/preferences', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', origin: 'http://localhost' },
          body: JSON.stringify(body),
        })
      );

    it('GET returns the matrix for the signed-in user', async () => {
      const u = await users();
      requirePermissionMock.mockResolvedValue({ userId: u.cust } as never);
      const res = await prefsGet();
      expect(res.status).toBe(200);
      const json = (await res.json()) as { preferences: unknown[]; isDriver: boolean };
      expect(json.isDriver).toBe(false);
      expect(json.preferences).toHaveLength(7);
      expect(requirePermissionMock).toHaveBeenCalledWith('notification:manage_own');
    });

    it('PUT persists changes, and refuses locked / unknown / malformed input with 400', async () => {
      const u = await users();
      requirePermissionMock.mockResolvedValue({ userId: u.drv } as never);

      const ok = await put({ preferences: [{ category: 'PAYMENT', emailEnabled: false }] });
      expect(ok.status).toBe(200);
      expect(
        (await prisma.notificationPreference.findFirstOrThrow({ where: { userId: u.drv } }))
          .emailEnabled
      ).toBe(false);

      for (const body of [
        { preferences: [{ category: 'KYC', pushEnabled: false }] }, // locked for drivers
        { preferences: [{ category: 'SECURITY', emailEnabled: false }] },
        { preferences: [{ category: 'MARKETING', pushEnabled: false }] },
        { preferences: [{ category: 'TRIP', pushEnabled: false, role: 'ADMIN' }] },
        { userId: u.cust, preferences: [{ category: 'TRIP', pushEnabled: false }] },
        {},
      ]) {
        expect((await put(body)).status).toBe(400);
      }
      expect(await prisma.notificationPreference.count({ where: { userId: u.drv } })).toBe(1);
    });

    it('denies access without the permission and blocks cross-site writes', async () => {
      requirePermissionMock.mockRejectedValue(new ForbiddenError());
      expect((await prefsGet()).status).toBe(403);
      expect((await put({ preferences: [{ category: 'TRIP', pushEnabled: false }] })).status).toBe(
        403
      );

      requirePermissionMock.mockResolvedValue({ userId: 'x' } as never);
      const cross = await prefsPut(
        new NextRequest('http://localhost/api/notifications/preferences', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
          body: JSON.stringify({ preferences: [{ category: 'TRIP', pushEnabled: false }] }),
        })
      );
      expect(cross.status).toBe(403);
    });
  });

  describe('enforcement in the dispatch path', () => {
    it('with push off for BOOKING: in-app row exists, push is recorded as skipped, TRIP still pushes', async () => {
      const u = await users();
      await savePushSubscription(u.drv, browserSubscription('a'), 'Mozilla/5.0 Test');
      await updateNotificationPreferences(u.drv, {
        preferences: [{ category: 'BOOKING', pushEnabled: false }],
      });

      const booking = await notify(u.drv, 'BOOKING');
      expect(booking).not.toBeNull();
      expect(await prisma.notification.count({ where: { id: booking!.id } })).toBe(1);
      const d = await deliveriesOf(booking!.id);
      expect(d['IN_APP']?.status).toBe('DELIVERED');
      expect(d['PUSH']).toMatchObject({
        status: 'UNSUPPORTED',
        providerName: 'preference-disabled',
        attempts: 0,
      });
      expect(sendMock).not.toHaveBeenCalled();

      const trip = await notify(u.drv, 'TRIP');
      const t = await deliveriesOf(trip!.id);
      expect(t['PUSH']).toMatchObject({ status: 'DELIVERED', providerName: 'webpush' });
      expect(sendMock).toHaveBeenCalledTimes(1);
    });

    it('with default preferences push behaves exactly as before', async () => {
      const u = await users();
      await savePushSubscription(u.drv, browserSubscription('b'), null);
      const n = await notify(u.drv, 'BOOKING');
      const d = await deliveriesOf(n!.id);
      expect(Object.keys(d).sort()).toEqual(['IN_APP', 'PUSH']);
      expect(d['PUSH']?.status).toBe('DELIVERED');
      // No subscription + push off: still no phantom delivery for a different user/category
      const none = await notify(u.cust, 'PAYMENT');
      expect(Object.keys(await deliveriesOf(none!.id))).toEqual(['IN_APP']);
    });

    it('skips email when disabled for the category, but still attempts it for other categories', async () => {
      const u = await users();
      const profile = await prisma.customerProfile.findUniqueOrThrow({
        where: { userId: u.cust },
      });
      await prisma.customerPreference.create({ data: { customerProfileId: profile.id } });
      await updateNotificationPreferences(u.cust, {
        preferences: [{ category: 'PAYMENT', emailEnabled: false }],
      });

      const payment = await notify(u.cust, 'PAYMENT');
      const p = await deliveriesOf(payment!.id);
      expect(p['IN_APP']?.status).toBe('DELIVERED');
      expect(p['EMAIL']).toMatchObject({
        status: 'UNSUPPORTED',
        providerName: 'preference-disabled',
      });

      const trip = await notify(u.cust, 'TRIP');
      const t = await deliveriesOf(trip!.id);
      expect(t['EMAIL']).toBeDefined();
      expect(t['EMAIL']?.providerName).not.toBe('preference-disabled');
    });

    it('never suppresses locked categories, even if a disabled row exists in the database', async () => {
      const u = await users();
      await savePushSubscription(u.drv, browserSubscription('c'), null);
      await prisma.notificationPreference.createMany({
        data: [
          { userId: u.drv, category: 'SECURITY', pushEnabled: false, emailEnabled: false },
          { userId: u.drv, category: 'KYC', pushEnabled: false, emailEnabled: false },
        ],
      });
      for (const category of ['SECURITY', 'KYC'] as const) {
        sendMock.mockClear();
        const n = await notify(u.drv, category, { requestedChannels: ['PUSH'] });
        expect((await deliveriesOf(n!.id))['PUSH']).toMatchObject({
          status: 'DELIVERED',
          providerName: 'webpush',
        });
        expect(sendMock).toHaveBeenCalledTimes(1);
      }
    });

    it('treats OFFER as off by default for explicitly requested channels', async () => {
      const u = await users();
      await savePushSubscription(u.cust, browserSubscription('d'), null);
      const n = await notify(u.cust, 'OFFER', { requestedChannels: ['PUSH', 'EMAIL'] });
      const d = await deliveriesOf(n!.id);
      expect(d['IN_APP']?.status).toBe('DELIVERED');
      expect(d['PUSH']?.providerName).toBe('preference-disabled');
      expect(d['EMAIL']?.providerName).toBe('preference-disabled');
      expect(sendMock).not.toHaveBeenCalled();
    });

    it('honours legacy CustomerPreference: emailNotifications=false and bookingUpdatesEnabled=false', async () => {
      const u = await users();
      const profile = await prisma.customerProfile.findUniqueOrThrow({
        where: { userId: u.cust },
      });
      await prisma.customerPreference.create({
        data: { customerProfileId: profile.id, emailNotifications: false },
      });
      await savePushSubscription(u.cust, browserSubscription('e'), null);

      // emailNotifications=false: email off for a non-locked category, push untouched
      const pay = await notify(u.cust, 'PAYMENT', { requestedChannels: ['EMAIL', 'PUSH'] });
      const p = await deliveriesOf(pay!.id);
      expect(p['EMAIL']?.providerName).toBe('preference-disabled');
      expect(p['PUSH']?.status).toBe('DELIVERED');

      // ...but security email stays allowed
      const sec = await notify(u.cust, 'SECURITY', { requestedChannels: ['EMAIL'] });
      expect((await deliveriesOf(sec!.id))['EMAIL']?.providerName).not.toBe('preference-disabled');

      // bookingUpdatesEnabled=false: push and email off for BOOKING/TRIP only
      await prisma.customerPreference.update({
        where: { customerProfileId: profile.id },
        data: { bookingUpdatesEnabled: false },
      });
      sendMock.mockClear();
      const booking = await notify(u.cust, 'BOOKING');
      expect((await deliveriesOf(booking!.id))['PUSH']?.providerName).toBe('preference-disabled');
      expect(sendMock).not.toHaveBeenCalled();
      const pay2 = await notify(u.cust, 'PAYMENT', { requestedChannels: ['PUSH'] });
      expect((await deliveriesOf(pay2!.id))['PUSH']?.status).toBe('DELIVERED');
    });

    it('legacy settings cannot re-enable a channel the matrix turned off', async () => {
      const u = await users();
      const profile = await prisma.customerProfile.findUniqueOrThrow({
        where: { userId: u.cust },
      });
      await prisma.customerPreference.create({
        data: {
          customerProfileId: profile.id,
          emailNotifications: true,
          bookingUpdatesEnabled: true,
        },
      });
      await updateNotificationPreferences(u.cust, {
        preferences: [{ category: 'DISPUTE', emailEnabled: false }],
      });
      const n = await notify(u.cust, 'DISPUTE');
      expect((await deliveriesOf(n!.id))['EMAIL']?.providerName).toBe('preference-disabled');
    });

    it('is idempotent: a duplicate event creates no second notification or delivery', async () => {
      const u = await users();
      await updateNotificationPreferences(u.cust, {
        preferences: [{ category: 'TRIP', pushEnabled: false }],
      });
      const input = {
        recipientUserId: u.cust,
        category: 'TRIP' as const,
        eventKey: 'prefs.dup',
        idempotencyKey: `prefs-it:dup:${u.cust}`,
        titleKey: 'notifications.events.bookingRequestedTitle',
        bodyKey: 'notifications.events.bookingRequestedBody',
      };
      const first = await dispatchNotification(input);
      const second = await dispatchNotification(input);
      expect(second?.id).toBe(first?.id);
      expect(await prisma.notification.count({ where: { recipientUserId: u.cust } })).toBe(1);
    });
  });
});
