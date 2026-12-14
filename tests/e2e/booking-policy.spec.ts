import { expect, test, type Page } from '@playwright/test';

/**
 * Booking policy engine: cancel preview dialog (cash booking => free), the cron endpoint's guards and the
 * admin policies page. Money outcomes (fees, partial refunds, strikes, reversal, expiry) are covered by
 * tests/integration/booking-policy.test.ts against PostgreSQL.
 *
 * The admin page spec needs an existing admin account (scripts/bootstrap-super-admin.ts):
 *   E2E_ADMIN_ID=<email-or-mobile> E2E_ADMIN_PASSWORD=<pw>   (SWEEP_ADMIN_* are accepted too)
 * and is skipped otherwise.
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

test.describe('Booking policy E2E', () => {
  test('cron endpoint refuses unauthenticated and wrongly authenticated calls', async ({
    request,
  }) => {
    // 503 when CRON_SECRET is not configured for this server, 401 when it is: never 200 and never a run
    for (const headers of [{}, { authorization: 'Bearer definitely-wrong-secret-value' }]) {
      const get = await request.get('/api/cron/booking-expiry', { headers });
      expect([401, 503]).toContain(get.status());
      const post = await request.post('/api/cron/booking-expiry', { headers });
      expect([401, 503]).toContain(post.status());
    }
  });

  test('policy APIs reject unauthenticated callers', async ({ request }) => {
    for (const url of [
      '/api/admin/policies',
      '/api/admin/no-show-reports',
      '/api/bookings/none/cancel-preview',
      '/api/bookings/none/no-show',
    ]) {
      expect((await request.get(url)).status(), url).toBe(401);
    }
    const put = await request.put('/api/admin/policies', { data: { lateCancelFeePercent: 30 } });
    expect(put.status()).toBe(401);
    const driverCancel = await request.post('/api/driver/bookings/none/cancel', { data: {} });
    expect(driverCancel.status()).toBe(401);
    const reverse = await request.post('/api/admin/bookings/none/no-show/reverse', {
      data: { reason: 'not signed in' },
    });
    expect(reverse.status()).toBe(401);
  });

  test('customer sees the cancellation cost (free for a cash booking) before cancelling', async ({
    page,
  }) => {
    const { cancelStaleDemoRequests } = await import('./helpers/db');
    await cancelStaleDemoRequests('Policy Tester');
    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Policy Tester');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('PolicyPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });

    await page.goto('/en/drivers');
    await page.getByTestId('search-drivers-btn').click();
    await expect(page.getByText('Rajeshwar Kulkarni')).toBeVisible();
    await page.getByRole('link', { name: 'View Profile & Book' }).first().click();
    await page.getByTestId('book-this-driver-btn').click();
    await expect(page).toHaveURL(/\/en\/customer\/book\?driverId=/);

    const d = new Date();
    d.setDate(d.getDate() + 9 + Math.floor(Math.random() * 3));
    const pad = (n: number) => String(n).padStart(2, '0');
    await page.locator('#bk-pickup-addr').fill('9 Civil Lines');
    await page.getByTestId('pay-pref-cash').check();
    await page
      .locator('#bk-start')
      .fill(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`);
    await page.getByTestId('review-booking-btn').click();
    await expect(page.getByTestId('fare-estimate')).toBeVisible();
    await page.getByTestId('submit-booking-btn').click();
    await expect(page.getByTestId('booking-confirmed')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('link', { name: 'View My Bookings' }).click();
    await expect(page).toHaveURL(/\/en\/customer\/bookings$/, { timeout: 15_000 });

    // Detail page: the live policy sentence and the cancel dialog with the cost
    await page.locator('[data-testid^="booking-detail-link-"]').first().click();
    await expect(page.getByTestId('detail-policy-sentence')).toContainText('2 hours');
    await page.getByTestId('detail-cancel-button').click();
    await expect(page.getByTestId('cancel-preview-text')).toContainText('free', {
      timeout: 10_000,
    });
    await page.getByRole('button', { name: 'Keep booking' }).click();

    // List: same dialog, then really cancel (frees the demo driver's slot)
    await page.goto('/en/customer/bookings');
    await page.getByRole('button', { name: 'Cancel Booking' }).first().click();
    await expect(page.getByTestId('cancel-preview-text')).toContainText('free', {
      timeout: 10_000,
    });
    await page.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(page.locator('[data-testid^="booking-card-"]').first()).toContainText('Cancelled');
  });

  test('admin policies page renders the settings and saves a change', async ({ page }) => {
    test.skip(
      !ADMIN_ID || !ADMIN_PASSWORD,
      'Set E2E_ADMIN_ID / E2E_ADMIN_PASSWORD to run the admin policies spec'
    );
    await loginAdmin(page);
    await page.goto('/en/admin/policies');
    await expect(page.getByTestId('policy-settings-card')).toBeVisible();
    const field = page.getByTestId('policy-noShowWaitMinutes');
    const original = await field.inputValue();
    const next = original === '21' ? '22' : '21';

    await field.fill('4'); // below the minimum of 5
    await page.getByTestId('policy-save').click();
    await expect(page.getByTestId('policy-message')).toBeVisible();
    await expect(field).toHaveValue('4');

    await field.fill(next);
    await page.getByTestId('policy-save').click();
    await expect(page.getByTestId('policy-message')).toContainText(/saved/i);
    await page.reload();
    await expect(page.getByTestId('policy-noShowWaitMinutes')).toHaveValue(next);
    await expect(page.getByTestId('no-show-reports-card')).toBeVisible();
    await expect(page.getByTestId('strikes-card')).toBeVisible();

    // restore
    await page.getByTestId('policy-noShowWaitMinutes').fill(original);
    await page.getByTestId('policy-save').click();
    await expect(page.getByTestId('policy-message')).toContainText(/saved/i);
  });
});
