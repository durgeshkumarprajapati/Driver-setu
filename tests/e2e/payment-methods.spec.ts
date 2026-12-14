import { expect, test, type Page } from '@playwright/test';

async function registerCustomer(page: Page) {
  const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#reg-fullname').fill('Payment Methods Customer');
  await page.locator('#reg-mobile').fill(mobile);
  await page.locator('#reg-password').fill('CustomerPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
}

async function registerDriver(page: Page) {
  const mobile = `+9196${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill('Payment Methods Driver');
  await page.locator('#driver-reg-mobile').fill(mobile);
  await page.locator('#driver-reg-password').fill('DriverPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
}

const FAKE = 'cmxxxxxxxxxxxxxxxxxxxxxxx';

test.describe('Payment method endpoints (cash + online checkout)', () => {
  test('require a signed-in user', async ({ request }) => {
    expect((await request.post(`/api/payments/${FAKE}/cash`)).status()).toBe(401);
    expect((await request.post(`/api/payments/${FAKE}/checkout`)).status()).toBe(401);
    expect((await request.post(`/api/driver/trips/${FAKE}/cash-received`)).status()).toBe(401);
  });

  test('customers: unknown payments are 404, drivers are refused, cross-site is blocked, and responses are no-store', async ({
    page,
  }) => {
    await registerCustomer(page);

    for (const path of ['cash', 'checkout']) {
      const res = await page.request.post(`/api/payments/${FAKE}/${path}`);
      expect(res.status()).toBe(404);
      expect(res.headers()['cache-control']).toContain('no-store');
      const cross = await page.request.post(`/api/payments/${FAKE}/${path}`, {
        headers: { Origin: 'https://evil.example' },
      });
      expect(cross.status()).toBe(403);
    }
    // a customer can never confirm cash as a driver
    expect((await page.request.post(`/api/driver/trips/${FAKE}/cash-received`)).status()).toBe(403);
  });

  test('drivers cannot choose a payment method or start checkout, and unknown trips are 404', async ({
    page,
  }) => {
    await registerDriver(page);
    expect((await page.request.post(`/api/payments/${FAKE}/cash`)).status()).toBe(403);
    expect((await page.request.post(`/api/payments/${FAKE}/checkout`)).status()).toBe(403);
    expect((await page.request.post(`/api/driver/trips/${FAKE}/cash-received`)).status()).toBe(404);
    const cross = await page.request.post(`/api/driver/trips/${FAKE}/cash-received`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(cross.status()).toBe(403);
  });
});
