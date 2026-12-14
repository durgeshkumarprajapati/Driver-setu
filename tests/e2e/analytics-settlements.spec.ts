import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Admin analytics, settlements & reconciliation, and the driver earnings statement.
 *
 * Admin specs need an existing admin account (create one with scripts/bootstrap-super-admin.ts):
 *   E2E_ADMIN_ID=<email-or-mobile> E2E_ADMIN_PASSWORD=<pw>   (SWEEP_ADMIN_* are accepted too)
 * and are skipped otherwise. Creating real earnings needs a full online trip, which is impractical
 * in e2e, so the driver statement is asserted via its structure / empty state, and the payout
 * create + mark paid flow only runs when the admin's database already has a driver with a pending
 * balance (it then pays out exactly the payout it created). The money logic itself is covered by
 * tests/integration/settlement-*.test.ts.
 */
const ADMIN_ID = process.env.E2E_ADMIN_ID ?? process.env.SWEEP_ADMIN_ID;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? process.env.SWEEP_ADMIN_PASSWORD;

async function registerDriver(page: Page, mobile: string) {
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill('Statement Driver');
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

test.describe('Analytics, settlements and statement E2E', () => {
  test('rejects unauthenticated access to the new APIs and pages', async ({ request, page }) => {
    for (const url of [
      '/api/admin/analytics',
      '/api/admin/analytics/export',
      '/api/admin/settlements',
      '/api/admin/settlements/payouts',
      '/api/admin/settlements/reconciliation',
      '/api/admin/settlements/export?type=payouts',
      '/api/driver/statement',
      '/api/driver/statement/export',
    ]) {
      expect((await request.get(url)).status(), url).toBe(401);
    }
    await page.goto('/en/admin/analytics');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);
    await page.goto('/en/admin/settlements');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);
  });

  test('driver payouts page shows the statement, empty state and CSV export; admin APIs are 403', async ({
    page,
  }) => {
    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
    await registerDriver(page, mobile);

    await page.goto('/en/driver/payouts');
    const statement = page.getByTestId('driver-statement');
    await expect(statement.getByRole('heading', { name: 'Earnings statement' })).toBeVisible();
    await expect(statement.getByText('No earnings recorded in this period.')).toBeVisible();
    await expect(statement.getByText('Pending settlement', { exact: true })).toBeVisible();
    await expect(statement.getByText('Cash commission due', { exact: true })).toBeVisible();
    // existing payout history keeps working
    await expect(page.getByText('No payout settlements recorded yet.')).toBeVisible();

    const exportLink = page.getByTestId('statement-export');
    await expect(exportLink).toHaveAttribute(
      'href',
      /\/api\/driver\/statement\/export\?period=this_month/
    );
    const csv = await page.request.get((await exportLink.getAttribute('href'))!);
    expect(csv.status()).toBe(200);
    expect(csv.headers()['content-type']).toContain('text/csv');
    expect(csv.headers()['content-disposition']).toContain('attachment');
    const text = await csv.text();
    expect(text).toContain('Driver statement');
    expect(text).toContain('pending_settlement,0');

    const json = await page.request.get('/api/driver/statement?period=last_month');
    expect(json.status()).toBe(200);
    const body = (await json.json()) as {
      statement: { totals: { grossPaise: number }; entries: unknown[] };
    };
    expect(body.statement.totals.grossPaise).toBe(0);
    expect(body.statement.entries).toEqual([]);

    // invalid custom range is reported, not a crash
    await page.goto('/en/driver/payouts?period=custom&from=2026-12-10&to=2026-12-01');
    await expect(page.getByTestId('driver-statement').getByRole('alert')).toBeVisible();
    expect(
      (await page.request.get('/api/driver/statement?period=custom&from=bad&to=bad')).status()
    ).toBe(400);

    expect((await page.request.get('/api/admin/analytics')).status()).toBe(403);
    expect((await page.request.get('/api/admin/settlements')).status()).toBe(403);
    expect((await page.request.get('/api/admin/settlements/export?type=payouts')).status()).toBe(
      403
    );

    await page.goto('/ur/driver/payouts');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  });

  test('customer cannot reach admin analytics/settlement or driver statement APIs', async ({
    page,
  }) => {
    const mobile = `+9196${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Analytics Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/);

    expect((await page.request.get('/api/admin/analytics')).status()).toBe(403);
    expect((await page.request.get('/api/admin/analytics/export')).status()).toBe(403);
    expect((await page.request.get('/api/admin/settlements/reconciliation')).status()).toBe(403);
    expect((await page.request.get('/api/driver/statement')).status()).toBe(403);
  });

  test.describe('admin', () => {
    test.skip(!ADMIN_ID || !ADMIN_PASSWORD, 'SKIPPED: set E2E_ADMIN_ID and E2E_ADMIN_PASSWORD');

    test('analytics page renders KPIs, switches period and downloads the CSV', async ({ page }) => {
      await loginAdmin(page);
      await page.goto('/en/admin/analytics');
      await expect(
        page.getByRole('heading', { name: 'Business & revenue analytics' })
      ).toBeVisible();
      await expect(page.getByTestId('kpi-requested')).toBeVisible();
      await expect(page.getByTestId('kpi-gmv')).toBeVisible();
      await expect(page.getByTestId('kpi-commission')).toBeVisible();
      await expect(
        page.getByRole('img', { name: /Bar chart of gross booking value/ })
      ).toBeVisible();
      await expect(page.getByRole('table', { name: 'Daily trend' })).toBeVisible();

      await page.locator('#an-preset').selectOption('7d');
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(page).toHaveURL(/preset=7d/);
      await expect(page.getByTestId('kpi-gmv')).toBeVisible();

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('analytics-export').click(),
      ]);
      expect(download.suggestedFilename()).toMatch(
        /^analytics-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/
      );
      const csv = fs.readFileSync((await download.path())!, 'utf8');
      expect(csv).toContain('metric,current,previous,delta_percent');
      expect(csv).toContain('date,bookings,completed,gmv_paise,commission_paise');

      // an over-long custom range is rejected by the API
      const bad = await page.request.get(
        '/api/admin/analytics?preset=custom&from=2020-01-01&to=2026-01-01'
      );
      expect(bad.status()).toBe(400);
    });

    test('settlements page lists drivers, reconciliation, and completes create + mark paid when data exists', async ({
      page,
    }) => {
      await loginAdmin(page);
      await page.goto('/en/admin/settlements');
      await expect(
        page.getByRole('heading', { name: 'Settlements & reconciliation' })
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Drivers and pending settlements' })
      ).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Payouts', exact: true })).toBeVisible();
      await expect(page.getByTestId('recon-status')).toBeVisible();

      const csv = await page.request.get(
        '/api/admin/settlements/export?type=discrepancies&preset=30d'
      );
      expect(csv.status()).toBe(200);
      expect(csv.headers()['content-type']).toContain('text/csv');

      const createButton = page.locator('[data-testid^="create-payout-"]:enabled').first();
      if ((await createButton.count()) === 0) {
        test.info().annotations.push({
          type: 'note',
          description:
            'No driver with a pending balance: create + mark paid flow not exercised in e2e.',
        });
        return;
      }

      const row = page.locator('[data-testid="settlement-drivers"] tbody tr', {
        has: createButton,
      });
      await createButton.click();
      await expect(page.getByRole('status')).toContainText('Payout created');
      const ref = /PO-\d{8}-[A-Z0-9]{5}/.exec(await row.innerText())?.[0];
      expect(ref).toBeTruthy();

      const payout = page.locator('[data-testid="settlement-payouts"] li', { hasText: ref! });
      await payout.getByRole('button', { name: 'Mark as paid' }).click();
      await payout
        .getByLabel(/Bank transfer reference/)
        .fill(`E2EUTR${Date.now().toString().slice(-8)}`);
      await payout.getByRole('button', { name: 'Confirm' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'marked as paid' })).toBeVisible();
      await expect(payout.getByText('Paid', { exact: true })).toBeVisible();
    });
  });
});
