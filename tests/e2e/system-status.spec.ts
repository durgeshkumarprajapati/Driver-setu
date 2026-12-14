import { expect, test, type Page } from '@playwright/test';

/**
 * Admin system status (/admin/system-status, GET /api/admin/system-status).
 * The admin-only parts need an existing admin (scripts/bootstrap-super-admin.ts):
 *   E2E_ADMIN_ID=<email-or-mobile> E2E_ADMIN_PASSWORD=<pw>   (SWEEP_ADMIN_* are accepted too)
 * and are skipped otherwise. The page text assertions need the "systemStatus" i18n fragment merged
 * into messages/en.json (i18n-fragments/system-status.json).
 */
const ADMIN_ID = process.env.E2E_ADMIN_ID ?? process.env.SWEEP_ADMIN_ID;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? process.env.SWEEP_ADMIN_PASSWORD;

async function loginAdmin(page: Page) {
  await page.goto('/en/admin/login');
  await page.locator('#admin-identifier').fill(ADMIN_ID!);
  await page.locator('#admin-password').fill(ADMIN_PASSWORD!);
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/en\/admin$/);
}

test.describe('System status', () => {
  test('signed-out API is 401 and the page redirects to admin login', async ({ request, page }) => {
    expect((await request.get('/api/admin/system-status')).status()).toBe(401);
    await page.goto('/en/admin/system-status');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);
  });

  test('a customer gets 403 from the API', async ({ page }) => {
    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Status Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer/);
    expect((await page.request.get('/api/admin/system-status')).status()).toBe(403);
  });

  test('admin sees providers and checks without any secret values', async ({ page }) => {
    test.skip(!ADMIN_ID || !ADMIN_PASSWORD, 'E2E_ADMIN_ID / E2E_ADMIN_PASSWORD not set');
    await loginAdmin(page);

    const api = await page.request.get('/api/admin/system-status');
    expect(api.status()).toBe(200);
    const text = await api.text();
    for (const key of ['SESSION_SECRET', 'KEY_SECRET', 'rzp_live_', 'postgresql://']) {
      expect(text).not.toContain(key);
    }
    const body = JSON.parse(text) as { status: { providers: { id: string; state: string }[] } };
    expect(body.status.providers.map((p) => p.id)).toContain('payments');

    await page.goto('/en/admin/system-status');
    await expect(page.getByRole('heading', { name: 'System status', level: 1 })).toBeVisible();
    await expect(page.getByTestId('provider-payments')).toBeVisible();
    await expect(page.getByTestId('provider-sms')).toBeVisible();
    await expect(page.getByTestId('check-app_environment')).toBeVisible();
    // no horizontal overflow on a phone
    await page.setViewportSize({ width: 390, height: 800 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });
});
