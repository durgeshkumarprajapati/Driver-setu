import { expect, test } from '@playwright/test';

test.describe('Phase 10 Onboarding, Calculator & Driver Performance E2E', () => {
  test('renders public fare calculator in LTR & Urdu RTL and exposes /api/calculator/rates', async ({
    request,
    page,
  }) => {
    const ratesRes = await request.get('/api/calculator/rates?hours=4');
    expect(ratesRes.status()).toBe(200);
    const ratesJson = (await ratesRes.json()) as {
      breakdown: { grossFarePaise: number; platformCommissionPaise: number };
    };
    expect(ratesJson.breakdown.grossFarePaise).toBeGreaterThan(0);

    await page.goto('/en/calculator');
    await expect(page.getByText('Trip Fare & Commission Calculator')).toBeVisible();
    await page.locator('#calc-hours').fill('6');
    await expect(page.getByText(/OBD-03/)).toBeVisible();

    await page.goto('/ur/calculator');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  });

  test('rejects unauthenticated access to onboarding & driver performance APIs', async ({
    request,
  }) => {
    expect((await request.get('/api/customer/onboarding')).status()).toBe(401);
    expect((await request.get('/api/driver/performance')).status()).toBe(401);
  });

  test('customer completes 4-step onboarding wizard and Urdu RTL onboarding', async ({ page }) => {
    const mobile = `+9192${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Phase10 Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/customer$/);
    await page.getByRole('link', { name: 'Onboarding' }).click();
    await expect(page).toHaveURL(/\/en\/customer\/onboarding$/);

    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Complete Onboarding' }).click();

    await expect(page.getByText('Onboarding completed! Your profile is ready.')).toBeVisible();
    await expect(page.getByText('Onboarding Completed', { exact: true })).toBeVisible();

    await page.goto('/ur/customer/onboarding');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
  });

  test('driver views performance dashboard and gets 403 on customer onboarding API', async ({
    page,
  }) => {
    const mobile = `+9191${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Phase10 Driver');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('DriverPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/driver$/);
    expect((await page.request.get('/api/customer/onboarding')).status()).toBe(403);

    await page.getByRole('link', { name: 'Performance & Ratings' }).click();
    await expect(page).toHaveURL(/\/en\/driver\/performance$/);
    // Stitch layout: the title lives in the top bar; the hero card labels the rating
    await expect(page.getByText('Customer Rating')).toBeVisible();
    await expect(page.getByText('No customer reviews have been published yet.')).toBeVisible();
  });
});
