import { createECDH, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { WebPushError, generateRequestDetails, generateVAPIDKeys } from 'web-push';
import {
  buildPushPayload,
  interpolate,
  pushSubscriptionSchema,
  resolvePushLocale,
  toSafeLocalizedUrl,
} from '@/modules/notifications/domain/push-rules';
import { renderNotificationText } from '@/modules/notifications/infrastructure/notification-text';
import {
  deliverPushNotification,
  type PushDeliveryDeps,
} from '@/modules/notifications/infrastructure/push-delivery';
import {
  getVapidStatus,
  sendWebPush,
  type StoredPushSubscription,
} from '@/modules/notifications/infrastructure/web-push-sender';

const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A subscription shaped exactly like a browser's PushSubscription.toJSON(). */
function browserLikeSubscription(endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint,
    // Real PushSubscription.toJSON() always includes expirationTime (usually null)
    expirationTime: null as number | null,
    keys: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(randomBytes(16)) },
  };
}

const VAPID = (() => {
  const k = generateVAPIDKeys();
  return { ...k, subject: 'mailto:ops@example.com' };
})();
const CONFIG = { publicKey: VAPID.publicKey, privateKey: VAPID.privateKey, subject: VAPID.subject };

describe('push subscription validation', () => {
  it('accepts a real browser-shaped subscription', () => {
    expect(pushSubscriptionSchema.safeParse(browserLikeSubscription()).success).toBe(true);
  });

  it('accepts the exact JSON a browser produces, including expirationTime (null or a timestamp)', () => {
    const sub = browserLikeSubscription();
    expect(Object.keys(sub)).toContain('expirationTime');
    expect(pushSubscriptionSchema.safeParse(sub).success).toBe(true);
    expect(
      pushSubscriptionSchema.safeParse({ ...sub, expirationTime: 1893456000000 }).success
    ).toBe(true);
    expect(pushSubscriptionSchema.safeParse({ ...sub, expirationTime: 'soon' }).success).toBe(
      false
    );
  });

  it('rejects non-https endpoints, embedded credentials, bad keys and unknown fields', () => {
    const ok = browserLikeSubscription();
    const bad = [
      { ...ok, endpoint: 'http://fcm.googleapis.com/x' },
      { ...ok, endpoint: 'https://user:pw@fcm.googleapis.com/x' },
      { ...ok, endpoint: 'javascript:alert(1)' },
      { ...ok, keys: { ...ok.keys, p256dh: 'short' } },
      { ...ok, keys: { ...ok.keys, auth: 'not base64 !!!!!!!!!!!!!!!!' } },
      { ...ok, extra: 'field' },
      { endpoint: ok.endpoint },
    ];
    for (const candidate of bad) {
      expect(pushSubscriptionSchema.safeParse(candidate).success).toBe(false);
    }
  });
});

describe('push payload safety', () => {
  it('only emits same-origin, locale-prefixed paths', () => {
    expect(toSafeLocalizedUrl('en', '/driver')).toBe('/en/driver');
    expect(toSafeLocalizedUrl('ur', '/')).toBe('/ur');
    expect(toSafeLocalizedUrl('en', null)).toBe('/en');
    expect(toSafeLocalizedUrl('en', '//evil.com/x')).toBe('/en');
    expect(toSafeLocalizedUrl('en', 'https://evil.com')).toBe('/en');
    expect(toSafeLocalizedUrl('en', 'javascript:alert(1)')).toBe('/en');
  });

  it('interpolates known placeholders and leaves unknown ones', () => {
    expect(
      interpolate('Booking {bookingRef} in {pickupCity} {x}', {
        bookingRef: 'DS-1',
        pickupCity: 'Jabalpur',
      })
    ).toBe('Booking DS-1 in Jabalpur {x}');
  });

  it('falls back to English for unknown locales and truncates oversized text', () => {
    expect(resolvePushLocale('xx')).toBe('en');
    expect(resolvePushLocale(null)).toBe('en');
    expect(resolvePushLocale('hi')).toBe('hi');
    const p = buildPushPayload({
      title: 'a'.repeat(500),
      body: 'b'.repeat(900),
      locale: 'en',
      tag: 't',
    });
    expect(p.title.length).toBeLessThanOrEqual(120);
    expect(p.body.length).toBeLessThanOrEqual(300);
  });

  it('renders localized text, falling back to English and then to a generic string', async () => {
    const params = { bookingRef: 'DS-77', pickupCity: 'Jabalpur' };
    const en = await renderNotificationText(
      'en',
      'notifications.events.bookingRequestedTitle',
      'notifications.events.bookingRequestedBody',
      params
    );
    expect(en.title).toBe('New Booking Request');
    expect(en.body).toContain('DS-77');
    expect(en.body).toContain('Jabalpur');

    const hi = await renderNotificationText(
      'hi',
      'notifications.events.bookingRequestedTitle',
      'notifications.events.bookingRequestedBody',
      params
    );
    expect(hi.title).toBe('नया बुकिंग अनुरोध');
    expect(hi.body).toContain('DS-77');

    const generic = await renderNotificationText('en', 'nope.title', 'nope.body', {});
    expect(generic.title).toBe('DriverSetu');
  });
});

describe('VAPID configuration', () => {
  it('requires all three variables and a valid subject', () => {
    expect(getVapidStatus({}).configured).toBe(false);
    expect(getVapidStatus({ VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b' }).configured).toBe(
      false
    );
    expect(
      getVapidStatus({ VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b', VAPID_SUBJECT: 'ftp://x' })
        .configured
    ).toBe(false);
    const ok = getVapidStatus({
      VAPID_PUBLIC_KEY: VAPID.publicKey,
      VAPID_PRIVATE_KEY: VAPID.privateKey,
      VAPID_SUBJECT: 'mailto:ops@example.com',
    });
    expect(ok.configured).toBe(true);
    expect(
      getVapidStatus({
        VAPID_PUBLIC_KEY: VAPID.publicKey,
        VAPID_PRIVATE_KEY: VAPID.privateKey,
        VAPID_SUBJECT: 'https://driversetu.example/contact',
      }).configured
    ).toBe(true);
  });

  it('treats malformed VAPID keys as not configured, with a regeneration hint', () => {
    const good = {
      VAPID_PUBLIC_KEY: VAPID.publicKey,
      VAPID_PRIVATE_KEY: VAPID.privateKey,
      VAPID_SUBJECT: 'mailto:ops@example.com',
    };
    expect(getVapidStatus(good).configured).toBe(true);
    const badPublic = getVapidStatus({ ...good, VAPID_PUBLIC_KEY: 'AAAA' });
    expect(badPublic).toMatchObject({ configured: false });
    expect(JSON.stringify(badPublic)).toContain('generate-vapid-keys');
    // keys swapped: the private key is 32 bytes, so it cannot be used as the public key
    expect(getVapidStatus({ ...good, VAPID_PUBLIC_KEY: VAPID.privateKey }).configured).toBe(false);
    expect(getVapidStatus({ ...good, VAPID_PRIVATE_KEY: VAPID.publicKey }).configured).toBe(false);
    expect(getVapidStatus({ ...good, VAPID_PUBLIC_KEY: 'not base64 !!' }).configured).toBe(false);
  });

  it('never exposes the private key through failure reasons', () => {
    const s = getVapidStatus({
      VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'SECRET',
      VAPID_SUBJECT: 'bad',
    });
    expect(JSON.stringify(s)).not.toContain('SECRET');
  });
});

describe('real Web Push cryptography (no network)', () => {
  it('produces a valid encrypted, VAPID-signed request for a browser-style subscription', () => {
    const sub = browserLikeSubscription();
    const payload = JSON.stringify(
      buildPushPayload({
        title: 'New Booking Request',
        body: 'x',
        locale: 'en',
        actionUrl: '/driver',
        tag: 'booking.requested',
      })
    );
    const details = generateRequestDetails(sub, payload, {
      vapidDetails: {
        subject: CONFIG.subject,
        publicKey: CONFIG.publicKey,
        privateKey: CONFIG.privateKey,
      },
      TTL: 3600,
      urgency: 'high',
    });
    expect(details.endpoint).toBe(sub.endpoint);
    expect(details.method).toBe('POST');
    expect(String(details.headers['Authorization'])).toMatch(/^vapid t=.+, k=.+$/);
    expect(details.headers['Content-Encoding']).toBe('aes128gcm');
    expect(Number(details.headers['TTL'])).toBe(3600);
    // The body is ciphertext: plaintext title must not appear in it
    expect(Buffer.from(details.body as Buffer).toString('utf8')).not.toContain(
      'New Booking Request'
    );
  });
});

describe('sendWebPush result mapping', () => {
  const stored: StoredPushSubscription = {
    id: 's1',
    endpoint: 'https://push.example/e',
    p256dhKey: 'k',
    authKey: 'a',
  };
  const payload = buildPushPayload({ title: 't', body: 'b', locale: 'en', tag: 'x' });

  it('reports success and passes VAPID details, TTL and the JSON payload', async () => {
    const send = vi.fn().mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    const res = await sendWebPush(stored, payload, CONFIG, send as never);
    expect(res).toEqual({ ok: true, statusCode: 201, gone: false, error: null });
    const [sub, body, options] = send.mock.calls[0]!;
    expect(sub).toEqual({ endpoint: stored.endpoint, keys: { p256dh: 'k', auth: 'a' } });
    expect(JSON.parse(body as string)).toEqual(payload);
    expect(options.vapidDetails).toEqual({
      subject: CONFIG.subject,
      publicKey: CONFIG.publicKey,
      privateKey: CONFIG.privateKey,
    });
    expect(options.TTL).toBeGreaterThan(0);
  });

  it('flags 404 and 410 as gone, other HTTP errors as plain failures, and never leaks the endpoint', async () => {
    for (const code of [404, 410]) {
      const send = vi
        .fn()
        .mockRejectedValue(new WebPushError('x', code, {}, 'body', stored.endpoint));
      const res = await sendWebPush(stored, payload, CONFIG, send as never);
      expect(res.ok).toBe(false);
      expect(res.gone).toBe(true);
      expect(res.statusCode).toBe(code);
      expect(JSON.stringify(res)).not.toContain('push.example');
    }
    const send500 = vi.fn().mockRejectedValue(new WebPushError('x', 500, {}, '', stored.endpoint));
    expect(await sendWebPush(stored, payload, CONFIG, send500 as never)).toMatchObject({
      ok: false,
      gone: false,
      statusCode: 500,
    });
    const netErr = vi.fn().mockRejectedValue(new Error('ECONNRESET https://push.example/e'));
    const res = await sendWebPush(stored, payload, CONFIG, netErr as never);
    expect(res).toMatchObject({ ok: false, gone: false, statusCode: null });
    expect(JSON.stringify(res)).not.toContain('ECONNRESET');
  });
});

describe('deliverPushNotification status mapping', () => {
  const subs: StoredPushSubscription[] = [
    { id: 'a', endpoint: 'https://push.example/a', p256dhKey: 'k', authKey: 'k' },
    { id: 'b', endpoint: 'https://push.example/b', p256dhKey: 'k', authKey: 'k' },
  ];
  const req = {
    recipientUserId: 'u1',
    eventKey: 'booking.requested',
    titleKey: 'notifications.events.bookingRequestedTitle',
    bodyKey: 'notifications.events.bookingRequestedBody',
    params: { bookingRef: 'DS-9', pickupCity: 'Jabalpur' },
    actionUrl: '/driver',
  };

  function deps(
    over: Partial<PushDeliveryDeps> = {}
  ): PushDeliveryDeps & { recorded: Array<[string, { ok: boolean; gone: boolean }]> } {
    const recorded: Array<[string, { ok: boolean; gone: boolean }]> = [];
    return {
      getStatus: () => ({ configured: true, config: CONFIG }),
      listSubscriptions: async () => subs,
      recordResult: async (id, r) => {
        recorded.push([id, r]);
      },
      getUserLocale: async () => 'hi',
      render: renderNotificationText,
      send: async () => ({ ok: true, statusCode: 201, gone: false, error: null }),
      ...over,
      recorded,
    };
  }

  it('is UNSUPPORTED (nothing attempted) when VAPID is not configured', async () => {
    const send = vi.fn();
    const d = deps({ getStatus: () => ({ configured: false, reason: 'not configured' }), send });
    const out = await deliverPushNotification(req, d);
    expect(out).toMatchObject({
      status: 'UNSUPPORTED',
      providerName: 'webpush-unconfigured',
      total: 0,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('is UNSUPPORTED when the user has no subscription', async () => {
    const send = vi.fn();
    const out = await deliverPushNotification(
      req,
      deps({ listSubscriptions: async () => [], send })
    );
    expect(out).toMatchObject({ status: 'UNSUPPORTED', providerName: 'webpush-no-subscription' });
    expect(send).not.toHaveBeenCalled();
  });

  it('is DELIVERED when push services accept, in the recipient language, to every endpoint', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true, statusCode: 201, gone: false, error: null });
    const d = deps({ send });
    const out = await deliverPushNotification(req, d);
    expect(out).toMatchObject({
      status: 'DELIVERED',
      providerName: 'webpush',
      sent: 2,
      failed: 0,
      total: 2,
    });
    expect(send).toHaveBeenCalledTimes(2);
    const payload = send.mock.calls[0]![1];
    expect(payload.title).toBe('नया बुकिंग अनुरोध'); // recipient's preferred locale
    expect(payload.url).toBe('/hi/driver');
    expect(JSON.stringify(payload)).not.toContain('push.example');
    expect(d.recorded).toEqual([
      ['a', { ok: true, gone: false }],
      ['b', { ok: true, gone: false }],
    ]);
  });

  it('is DELIVERED if at least one endpoint accepts, and removes the dead (410) one', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, statusCode: 201, gone: false, error: null })
      .mockResolvedValueOnce({ ok: false, statusCode: 410, gone: true, error: 'HTTP 410' });
    const d = deps({ send });
    const out = await deliverPushNotification(req, d);
    expect(out).toMatchObject({ status: 'DELIVERED', sent: 1, failed: 1 });
    expect(d.recorded[1]).toEqual(['b', { ok: false, gone: true }]);
  });

  it('is FAILED when every endpoint is rejected, and never throws', async () => {
    const d = deps({
      send: async () => ({ ok: false, statusCode: 500, gone: false, error: 'HTTP 500' }),
    });
    expect(await deliverPushNotification(req, d)).toMatchObject({
      status: 'FAILED',
      sent: 0,
      failed: 2,
    });
    const broken = deps({
      listSubscriptions: async () => {
        throw new Error('db down');
      },
    });
    expect(await deliverPushNotification(req, broken)).toMatchObject({ status: 'FAILED' });
  });
});

describe('service worker push handlers', () => {
  const sw = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8');

  it('shows a notification for every push, opens only same-origin paths, and re-subscribes on change', () => {
    expect(sw).toContain("addEventListener('push'");
    expect(sw).toContain('showNotification');
    expect(sw).toContain("addEventListener('notificationclick'");
    expect(sw).toContain("addEventListener('pushsubscriptionchange'");
    expect(sw).toContain('url.origin === self.location.origin');
    expect(sw).toContain('userVisibleOnly: true');
  });

  it('still excludes private routes and API from caching, and static assets are network-first', () => {
    for (const s of ["'/api/'", "'/customer'", "'/driver'", "'/admin'", 'CLEAR_USER_CACHES']) {
      expect(sw).toContain(s);
    }
    expect(sw).not.toMatch(/caches\.match\(request\)\.then\(\s*\(cached\)\s*=>\s*cached \|\|/);
  });
});
