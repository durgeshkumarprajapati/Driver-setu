import { expect, test, type Page } from '@playwright/test';

async function registerCustomer(page: Page) {
  const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#reg-fullname').fill('Trip Pin Customer');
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
  await page.locator('#driver-reg-name').fill('Trip Pin Driver');
  await page.locator('#driver-reg-mobile').fill(mobile);
  await page.locator('#driver-reg-password').fill('DriverPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
}

const FAKE = 'cmxxxxxxxxxxxxxxxxxxxxxxx';

test.describe('Fixed trip PIN and code-free completion', () => {
  test('PIN endpoints require a signed-in customer', async ({ request }) => {
    expect((await request.get('/api/customer/trip-pin')).status()).toBe(401);
    expect((await request.post('/api/customer/trip-pin')).status()).toBe(401);
    expect((await request.post(`/api/driver/trips/${FAKE}/complete`)).status()).toBe(401);
    expect(
      (
        await request.post(`/api/trips/${FAKE}/start-otp/verify`, { data: { code: '1234' } })
      ).status()
    ).toBe(401);
  });

  test('the customer PIN is fixed, never cached, and changeable (and only by that customer)', async ({
    page,
  }) => {
    await registerCustomer(page);

    const first = await page.request.get('/api/customer/trip-pin');
    expect(first.status()).toBe(200);
    expect(first.headers()['cache-control']).toContain('no-store');
    const { pin } = (await first.json()) as { pin: string };
    expect(pin).toMatch(/^\d{4}$/);

    // Fixed: asking again returns the same PIN
    expect(
      ((await (await page.request.get('/api/customer/trip-pin')).json()) as { pin: string }).pin
    ).toBe(pin);

    // Cross-site change is blocked; a real change gives a new fixed value
    expect(
      (
        await page.request.post('/api/customer/trip-pin', {
          headers: { Origin: 'https://evil.example' },
        })
      ).status()
    ).toBe(403);
    const changed = (await (await page.request.post('/api/customer/trip-pin')).json()) as {
      pin: string;
    };
    expect(changed.pin).toMatch(/^\d{4}$/);
    expect(changed.pin).not.toBe(pin);
    expect(
      ((await (await page.request.get('/api/customer/trip-pin')).json()) as { pin: string }).pin
    ).toBe(changed.pin);

    // A customer can neither start nor complete a trip as a driver
    expect((await page.request.post(`/api/driver/trips/${FAKE}/complete`)).status()).toBe(403);
    expect(
      (
        await page.request.post(`/api/trips/${FAKE}/start-otp/verify`, { data: { code: '1234' } })
      ).status()
    ).toBe(403);
  });

  test('drivers cannot read or change a customer PIN; completing an unknown trip is 404', async ({
    page,
  }) => {
    await registerDriver(page);
    expect((await page.request.get('/api/customer/trip-pin')).status()).toBe(403);
    expect((await page.request.post('/api/customer/trip-pin')).status()).toBe(403);
    expect((await page.request.post(`/api/driver/trips/${FAKE}/complete`)).status()).toBe(404);
    expect(
      (
        await page.request.post(`/api/trips/${FAKE}/start-otp/verify`, { data: { code: 'abcd' } })
      ).status()
    ).toBe(400);
  });

  test('the per-trip OTP request endpoints are retired (410 Gone)', async ({ request }) => {
    for (const path of ['start-otp/request', 'end-otp/request', 'end-otp/verify']) {
      const res = await request.post(`/api/trips/${FAKE}/${path}`);
      expect(res.status()).toBe(410);
    }
  });
});
