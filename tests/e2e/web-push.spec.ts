import { createECDH, randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function fakeSubscription() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${randomBytes(8).toString('hex')}`,
    expirationTime: null,
    keys: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(randomBytes(16)) },
  };
}

async function registerCustomer(page: Page) {
  const mobile = `+9196${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#reg-fullname').fill('Push E2E Customer');
  await page.locator('#reg-mobile').fill(mobile);
  await page.locator('#reg-password').fill('PushPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
}

test.describe('Web Push API & UI', () => {
  test('rejects unauthenticated access to every push endpoint', async ({ request }) => {
    expect((await request.get('/api/push/config')).status()).toBe(401);
    expect(
      (await request.post('/api/push/subscriptions', { data: fakeSubscription() })).status()
    ).toBe(401);
    expect(
      (
        await request.delete('/api/push/subscriptions', {
          data: { endpoint: 'https://x.example/e' },
        })
      ).status()
    ).toBe(401);
    expect((await request.post('/api/push/test')).status()).toBe(401);
  });

  test('serves only the PUBLIC key, validates input, blocks cross-site requests, and has no-store', async ({
    page,
  }) => {
    await registerCustomer(page);

    const cfg = await page.request.get('/api/push/config');
    expect(cfg.status()).toBe(200);
    expect(cfg.headers()['cache-control']).toContain('no-store');
    const cfgBody = (await cfg.json()) as { configured: boolean; publicKey: string | null };
    expect(typeof cfgBody.configured).toBe('boolean');
    expect(Object.keys(cfgBody).sort()).toEqual(['configured', 'publicKey']);
    if (!cfgBody.configured) expect(cfgBody.publicKey).toBeNull();

    // invalid shapes are rejected before touching the database
    const bad = [
      { endpoint: 'http://insecure.example/x', keys: fakeSubscription().keys },
      { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'x', auth: 'y' } },
      { endpoint: 'https://fcm.googleapis.com/x' },
    ];
    for (const data of bad) {
      expect((await page.request.post('/api/push/subscriptions', { data })).status()).toBe(400);
    }

    // CSRF: cross-origin writes are refused
    const cross = await page.request.post('/api/push/subscriptions', {
      data: fakeSubscription(),
      headers: { Origin: 'https://evil.example' },
    });
    expect(cross.status()).toBe(403);

    // valid subscription: 201 when VAPID is configured, 503 (clear message) when it is not
    const ok = await page.request.post('/api/push/subscriptions', { data: fakeSubscription() });
    expect(ok.status()).toBe(cfgBody.configured ? 201 : 503);

    // test push with nothing subscribed for THIS user's real browser: conflict or unavailable, never 5xx crash
    const test = await page.request.post('/api/push/test');
    expect([200, 409, 503]).toContain(test.status());
  });

  test('shows the notification toggle on customer notifications and serves a push-capable service worker', async ({
    page,
  }) => {
    await registerCustomer(page);
    await page.goto('/en/customer/notifications');
    await expect(page.getByTestId('push-notification-toggle')).toBeVisible();
    await expect(page.getByTestId('push-status')).toBeVisible();

    const sw = await page.request.get('/sw.js');
    expect(sw.status()).toBe(200);
    const text = await sw.text();
    expect(text).toContain("addEventListener('push'");
    expect(text).toContain("addEventListener('notificationclick'");
    expect(text).toContain('showNotification');

    await page.goto('/ur/customer/notifications');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
    await expect(page.getByTestId('push-notification-toggle')).toBeVisible();
  });
});
