import { expect, test } from '@playwright/test';

test.describe('Phase 6 Payments & Webhook Security E2E', () => {
  test('rejects unauthenticated payment APIs and invalid webhook signatures', async ({
    request,
  }) => {
    const listRes = await request.get('/api/payments');
    expect(listRes.status()).toBe(401);

    const whRes = await request.post('/api/webhooks/razorpay', {
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'invalid-signature',
      },
      data: '{"id":"evt_bad","event":"payment.captured"}',
    });
    expect(whRes.status()).toBe(401);
  });

  test('renders customer payments empty state and Urdu RTL payments page', async ({ page }) => {
    const mobile = `+9191${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Pay E2E User');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('PayPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });

    await page.goto('/en/customer/payments');
    await expect(page.getByText('No payments yet')).toBeVisible();

    await page.goto('/ur/customer/payments');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('ادائیگیاں اور رسیدیں')).toBeVisible();
  });
});
