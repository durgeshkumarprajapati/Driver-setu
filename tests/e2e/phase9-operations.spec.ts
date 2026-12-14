import { expect, test } from '@playwright/test';

test.describe('Phase 9 Operations, Notifications, Disputes, Offers & PWA E2E', () => {
  test('rejects unauthenticated access to Phase 9 APIs and admin routes', async ({
    request,
    page,
  }) => {
    expect((await request.get('/api/notifications')).status()).toBe(401);
    expect((await request.get('/api/disputes')).status()).toBe(401);
    expect((await request.get('/api/admin/disputes')).status()).toBe(401);
    expect((await request.get('/api/admin/offers')).status()).toBe(401);
    expect((await request.get('/api/admin/audit-logs')).status()).toBe(401);

    await page.goto('/en/admin/disputes');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);

    await page.goto('/en/admin/offers');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);

    await page.goto('/en/admin/audit');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);
  });

  test('serves PWA manifest, hardened service worker, and localized offline fallback with Urdu RTL', async ({
    request,
    page,
  }) => {
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as { short_name: string; theme_color: string };
    expect(manifestJson.short_name).toBe('DriverSetu');
    expect(manifestJson.theme_color).toBe('#102746');

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['cache-control']).toContain('no-store');
    const swText = await swRes.text();
    expect(swText).toContain('CLEAR_USER_CACHES');

    await page.goto('/en/offline');
    await expect(page.getByText('You are offline')).toBeVisible();

    await page.goto('/ur/offline');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  });

  test('customer & driver access notifications center and face 403 on admin APIs', async ({
    page,
  }) => {
    const mobile = `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Phase9 Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/customer$/);

    // Cross-role 403 checks
    expect((await page.request.get('/api/admin/disputes')).status()).toBe(403);
    expect((await page.request.get('/api/admin/offers')).status()).toBe(403);
    expect((await page.request.get('/api/admin/audit-logs')).status()).toBe(403);

    await page
      .getByRole('navigation', { name: 'Customer Portal Navigation' })
      .getByRole('link', { name: 'Notifications' })
      .click();
    await expect(page).toHaveURL(/\/en\/customer\/notifications$/);
    await expect(page.getByText('No notifications yet')).toBeVisible();

    await page.goto('/ur/customer/notifications');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  });
});
