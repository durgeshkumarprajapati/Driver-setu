import { expect, test, type Page } from '@playwright/test';

/**
 * Payout workflow: driver payout account (masked display) and the admin bulk-payout preview.
 *
 * The driver spec needs the server to have SESSION_SECRET (account numbers are stored encrypted);
 * it skips with a message when the server answers that storage is not configured.
 * The admin spec needs an existing admin account:
 *   E2E_ADMIN_ID=<email-or-mobile> E2E_ADMIN_PASSWORD=<pw>   (SWEEP_ADMIN_* are accepted too)
 * and is skipped otherwise. Money logic is covered by tests/integration/payout-workflow*.test.ts.
 *
 * Mobile numbers are random (8 digits) so reruns never collide with accounts left by earlier runs.
 */
const ADMIN_ID = process.env.E2E_ADMIN_ID ?? process.env.SWEEP_ADMIN_ID;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? process.env.SWEEP_ADMIN_PASSWORD;

const ACCOUNT_NUMBER = '918273645501';

async function registerDriver(page: Page, mobile: string) {
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill('Payout Account Driver');
  await page.locator('#driver-reg-mobile').fill(mobile);
  await page.locator('#driver-reg-password').fill('DriverPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/);
}

async function loginAdmin(page: Page) {
  await page.goto('/en/admin/login');
  await page.locator('#admin-identifier').fill(ADMIN_ID!);
  await page.locator('#admin-password').fill(ADMIN_PASSWORD!);
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/en\/admin$/);
}

test.describe('Payout workflow E2E', () => {
  test('new APIs reject unauthenticated callers', async ({ request }) => {
    expect((await request.get('/api/driver/payout-account')).status()).toBe(401);
    expect((await request.get('/api/admin/settlements/bulk')).status()).toBe(401);
    expect((await request.get('/api/admin/settlements/export?type=settlement_run')).status()).toBe(
      401
    );
    // POST routes answer 401 (same-origin check passes for a header-less API client)
    const reveal = await request.post(
      '/api/admin/settlements/drivers/some-driver/payout-account/reveal'
    );
    expect([401, 403]).toContain(reveal.status());
  });

  test('driver saves a bank account on /driver/payouts and only sees masked data; admin APIs are 403', async ({
    page,
  }) => {
    const mobile = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;
    await registerDriver(page, mobile);
    await page.goto('/en/driver/payouts');

    const card = page.getByTestId('payout-account-card');
    await expect(card.getByRole('heading', { name: 'Payout account' })).toBeVisible();
    await expect(card.getByText('Not added', { exact: true }).first()).toBeVisible();

    // client-side validation: bad IFSC, mismatching confirmation
    await card.locator('#pa-holder').fill('Payout Account Driver');
    await card.locator('#pa-account').fill(ACCOUNT_NUMBER);
    await card.locator('#pa-account-confirm').fill('918273645500');
    await card.locator('#pa-ifsc').fill('HDFC0001234');
    await card.getByRole('button', { name: 'Save payout account' }).click();
    await expect(card.getByRole('alert')).toContainText('do not match');

    await card.locator('#pa-account-confirm').fill(ACCOUNT_NUMBER);
    await card.locator('#pa-ifsc').fill('HDFC1001234');
    await card.getByRole('button', { name: 'Save payout account' }).click();
    await expect(card.getByRole('alert')).toContainText('IFSC');

    await card.locator('#pa-ifsc').fill('HDFC0001234');
    await card.locator('#pa-upi').fill('driver@okhdfcbank');
    await card.getByRole('button', { name: 'Save payout account' }).click();

    const masked = page.getByTestId('payout-account-masked');
    const alert = card.getByRole('alert');
    await expect(masked.or(alert)).toBeVisible();
    if (await alert.isVisible()) {
      const text = (await alert.innerText()).toLowerCase();
      test.skip(
        text.includes('not configured'),
        'SKIPPED: server has no SESSION_SECRET, payout account storage is not configured'
      );
      throw new Error(`Saving the payout account failed: ${text}`);
    }

    await expect(masked).toContainText('Payout Account Driver');
    await expect(masked).toContainText('5501'); // last 4 digits
    await expect(masked).toContainText('HDFC0001234');
    await expect(masked).toContainText('driver@okhdfcbank');
    expect(await page.content()).not.toContain(ACCOUNT_NUMBER);

    // still masked after a reload and through the API
    await page.reload();
    await expect(page.getByTestId('payout-account-masked')).toContainText('5501');
    expect(await page.content()).not.toContain(ACCOUNT_NUMBER);
    const api = await page.request.get('/api/driver/payout-account');
    expect(api.status()).toBe(200);
    const text = await api.text();
    expect(text).not.toContain(ACCOUNT_NUMBER);
    expect(api.headers()['cache-control']).toContain('no-store');
    expect(JSON.parse(text).account).toMatchObject({ accountLast4: '5501', ifsc: 'HDFC0001234' });

    // the statement shows the new rows
    await expect(page.getByText('Cash dues outstanding', { exact: true })).toBeVisible();
    await expect(page.getByTestId('driver-statement')).toBeVisible();

    // a driver can never reach admin settlement or reveal endpoints
    expect((await page.request.get('/api/admin/settlements/bulk')).status()).toBe(403);
    expect(
      (await page.request.post('/api/admin/settlements/drivers/x/payout-account/reveal')).status()
    ).toBe(403);
  });

  test.describe('admin', () => {
    test.skip(!ADMIN_ID || !ADMIN_PASSWORD, 'SKIPPED: set E2E_ADMIN_ID and E2E_ADMIN_PASSWORD');

    test('settlements page renders the bulk payout preview before anything is created', async ({
      page,
    }) => {
      await loginAdmin(page);
      await page.goto('/en/admin/settlements');
      const bulk = page.getByTestId('bulk-payouts');
      await expect(
        bulk.getByRole('heading', { name: 'Create payouts for all drivers with a balance' })
      ).toBeVisible();
      await bulk.getByTestId('bulk-preview').click();
      await expect(
        bulk
          .getByTestId('bulk-preview-table')
          .or(bulk.getByText('No driver has an unpaid balance.'))
      ).toBeVisible();
      // nothing is created by the preview: no result block until confirmed
      await expect(bulk.getByTestId('bulk-result')).toHaveCount(0);

      const csv = await page.request.get('/api/admin/settlements/export?type=settlement_run');
      expect(csv.status()).toBe(200);
      expect(csv.headers()['content-type']).toContain('text/csv');
      const text = await csv.text();
      expect(text).toContain('final_payout_paise');
      expect(text).not.toMatch(/\b[A-Z]{4}0[A-Z0-9]{6}\b/); // no IFSC in the run CSV

      // payouts can be filtered by status
      await page.locator('#po-status').selectOption('FAILED');
      await expect(page.locator('#po-status')).toHaveValue('FAILED');
    });
  });
});
