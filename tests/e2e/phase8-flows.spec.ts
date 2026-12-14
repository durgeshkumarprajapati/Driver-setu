import { expect, test } from '@playwright/test';
import { tinyPng } from '../helpers/kyc-files';

test.describe('Phase 8 Vehicles, KYC & Admin Flows E2E', () => {
  test('rejects unauthenticated access to Phase 8 APIs and admin routes', async ({
    request,
    page,
  }) => {
    const vehRes = await request.get('/api/customer/vehicles');
    expect(vehRes.status()).toBe(401);

    const kycRes = await request.get('/api/driver/kyc');
    expect(kycRes.status()).toBe(401);

    const adminKycRes = await request.get('/api/admin/kyc');
    expect(adminKycRes.status()).toBe(401);

    const adminPricingRes = await request.get('/api/admin/pricing');
    expect(adminPricingRes.status()).toBe(401);

    await page.goto('/en/admin/kyc');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);

    await page.goto('/en/admin/pricing');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);
  });

  test('blocks customer from driver KYC and admin APIs (403) and manages vehicles + Urdu RTL', async ({
    page,
  }) => {
    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Phase8 Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/customer$/);

    // Cross-role 403 checks
    expect((await page.request.get('/api/driver/kyc')).status()).toBe(403);
    expect((await page.request.get('/api/admin/kyc')).status()).toBe(403);
    expect((await page.request.get('/api/admin/pricing')).status()).toBe(403);

    // Navigate to My Vehicles
    await page.getByRole('link', { name: 'My Vehicles' }).click();
    await expect(page).toHaveURL(/\/en\/customer\/vehicles$/);

    await page.locator('#veh-nickname').fill('Family SUV');
    await page.locator('#veh-makemodel').fill('Hyundai Creta');
    await page.locator('#veh-reg').fill('MH 01 XY 9876');
    await page.getByRole('button', { name: 'Save Vehicle' }).click();

    await expect(page.getByText('Vehicle saved successfully.')).toBeVisible();
    await expect(page.getByText('MH 01 XY 9876')).toBeVisible();

    // Urdu RTL check
    await page.goto('/ur/customer/vehicles');
    const dir = await page.locator('html').getAttribute('dir');
    expect(dir).toBe('rtl');
    await expect(page.getByText('MH 01 XY 9876')).toBeVisible();
  });

  test('driver submits private KYC document and sees masked reference', async ({ page }) => {
    const mobile = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Phase8 Driver');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('DriverPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/driver$/);

    // Cross-role 403 checks
    expect((await page.request.get('/api/customer/vehicles')).status()).toBe(403);
    expect((await page.request.get('/api/admin/kyc')).status()).toBe(403);

    await page.getByRole('link', { name: 'KYC & Verification' }).click();
    await expect(page).toHaveURL(/\/en\/driver\/kyc$/);

    await page.locator('#kyc-number').fill('MH1420200099887');
    await page.locator('#kyc-expiry').fill('2040-01-01'); // licence expiry is mandatory
    await page.locator('#kyc-file').setInputFiles({
      name: 'licence.png',
      mimeType: 'image/png',
      buffer: Buffer.from(tinyPng()),
    });
    await page.getByRole('button', { name: 'Submit for Review' }).click();

    await expect(page.getByText('KYC document submitted for review.')).toBeVisible();
    await expect(page.getByText(/X+-9887/)).toBeVisible();
  });
});
