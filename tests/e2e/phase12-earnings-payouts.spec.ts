import { expect, test } from '@playwright/test';

test.describe('Phase 12 Driver Earnings, Payouts & Reconciliation E2E', () => {
  test('rejects unauthenticated access to Phase 12 APIs', async ({ request }) => {
    expect((await request.get('/api/driver/earnings')).status()).toBe(401);
    expect((await request.get('/api/driver/payouts')).status()).toBe(401);
    expect((await request.get('/api/admin/operations/reconciliation')).status()).toBe(401);
  });

  test('blocks customer from driver earnings/payouts and admin reconciliation (403)', async ({
    page,
  }) => {
    const mobile = `+9190${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Phase12 Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/customer$/);
    expect((await page.request.get('/api/driver/earnings')).status()).toBe(403);
    expect((await page.request.get('/api/driver/payouts')).status()).toBe(403);
    expect((await page.request.get('/api/admin/operations/reconciliation')).status()).toBe(403);
  });

  test('driver views earnings & payouts pages in English and Urdu RTL', async ({ page }) => {
    const mobile = `+9191${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Phase12 Driver');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('DriverPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/driver$/);
    await page.getByRole('link', { name: 'Earnings' }).click();
    await expect(page).toHaveURL(/\/en\/driver\/earnings$/);
    await expect(page.getByText('No captured trip earnings recorded yet.')).toBeVisible();
    await expect(page.getByText(/OBD-03/)).toBeVisible();

    await page.getByRole('link', { name: 'Payouts' }).click();
    await expect(page).toHaveURL(/\/en\/driver\/payouts$/);
    await expect(page.getByText('No payout settlements recorded yet.')).toBeVisible();

    await page.goto('/ur/driver/earnings');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
    await page.goto('/ur/driver/payouts');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  });
});
