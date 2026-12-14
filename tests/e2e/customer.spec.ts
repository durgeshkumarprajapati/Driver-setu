import { expect, test } from '@playwright/test';

test.describe('Phase 3 Customer Domain E2E', () => {
  test('rejects unauthenticated access to customer APIs', async ({ request }) => {
    const profileRes = await request.get('/api/customer/profile');
    expect(profileRes.status()).toBe(401);

    const locRes = await request.get('/api/customer/locations');
    expect(locRes.status()).toBe(401);
  });

  test('blocks driver from accessing customer-only APIs (403)', async ({ page }) => {
    const mobile = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Driver Only');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('DriverPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/driver$/);

    const res = await page.request.get('/api/customer/profile');
    expect(res.status()).toBe(403);
  });

  test('customer manages profile, saved locations, preferences, and Urdu RTL', async ({ page }) => {
    const mobile = `+9196${Math.floor(10000000 + Math.random() * 89999999)}`;

    // 1. Register customer
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Rohan Deshmukh');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/customer$/);

    // 2. Update profile
    await page.getByRole('button', { name: 'Save Profile' }).click();
    await expect(page.getByText('Profile updated successfully.')).toBeVisible();

    // 3. Navigate to Saved Addresses, add a location, and delete it
    await page.getByRole('link', { name: 'Saved Addresses' }).click();
    await expect(page).toHaveURL(/\/en\/customer\/locations$/);

    await page.getByTestId('add-location-btn').click();
    await page.locator('#loc-line1').fill('21 Carter Road');
    await page.locator('#loc-pin').fill('482002');
    await page.getByRole('button', { name: 'Save Address' }).click();

    await expect(page.getByText('21 Carter Road')).toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).first().click();
    await page.getByRole('button', { name: 'Delete Address' }).click();
    await expect(page.getByText('No saved addresses yet')).toBeVisible();

    // 4. Navigate to Preferences and verify Urdu RTL on customer portal
    await page.goto('/ur/customer/preferences');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('زبان اور مواصلاتی ترجیحات')).toBeVisible();

    // 5. Logout (in Urdu locale)
    await page.getByRole('button', { name: 'سائن آؤٹ', exact: true }).click();
    await expect(page).toHaveURL(/\/ur\/login$/);
  });
});
