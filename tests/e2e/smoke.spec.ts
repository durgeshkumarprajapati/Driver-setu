import { expect, test } from '@playwright/test';

test.describe('DriverSetu Phase 1 Foundation Smoke Tests', () => {
  test('redirects root / to default locale /en with LTR direction', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/en$/);

    const html = page.locator('html');
    await expect(html).toHaveAttribute('lang', 'en');
    await expect(html).toHaveAttribute('dir', 'ltr');

    await expect(
      page.getByRole('heading', { name: /Your Car\. Your Driver\. Your Journey\./i })
    ).toBeVisible();
  });

  test('renders Urdu (/ur) with proper RTL document direction', async ({ page }) => {
    await page.goto('/ur');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('lang', 'ur');
    await expect(html).toHaveAttribute('dir', 'rtl');

    await expect(page.getByText('ڈرائیور پورٹل').first()).toBeVisible();
  });

  test('switches locale via native-language selector', async ({ page }) => {
    await page.goto('/en');
    await page.getByTestId('locale-switcher').click();
    await page.getByTestId('locale-option-hi').click();

    await expect(page).toHaveURL(/\/hi$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });

  test('health endpoint returns structured status', async ({ request }) => {
    const response = await request.get('/api/health');
    expect([200, 503]).toContain(response.status());

    const body = (await response.json()) as {
      status: string;
      database: { ok: boolean };
    };
    expect(['ok', 'degraded']).toContain(body.status);
    expect(typeof body.database.ok).toBe('boolean');
  });
});
