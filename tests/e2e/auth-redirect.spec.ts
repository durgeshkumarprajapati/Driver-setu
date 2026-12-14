import { expect, test } from '@playwright/test';

test.describe('Signed-in visitors go straight to their dashboard', () => {
  test('customer is redirected from landing and login pages until sign-out', async ({ page }) => {
    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

    // Signed out: landing page is shown (no redirect)
    await page.goto('/en');
    await expect(page).toHaveURL(/\/en$/);

    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Redirect Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('RedirectPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });

    // Signed in: landing and every login screen bounce to the dashboard
    for (const path of ['/en', '/en/login', '/en/driver/login', '/en/admin/login', '/hi']) {
      await page.goto(path);
      await expect(page).toHaveURL(
        new RegExp(`/${path.startsWith('/hi') ? 'hi' : 'en'}/customer$`)
      );
    }

    // Customer-accessible pages stay inside the Customer Dashboard shell without Login button
    await page.goto('/en/drivers');
    await expect(page).toHaveURL(/\/en\/drivers$/);
    await expect(page.getByRole('link', { name: 'Login' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign Out', exact: true })).toBeVisible();

    await page.goto('/en/calculator');
    await expect(page).toHaveURL(/\/en\/calculator$/);
    await expect(page.getByRole('link', { name: 'Login' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign Out', exact: true })).toBeVisible();

    // After sign-out the landing page is shown again
    await page.goto('/en/customer');
    await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
    await expect(page).toHaveURL(/\/en\/login$/);
    await page.goto('/en');
    await expect(page).toHaveURL(/\/en$/);
  });

  test('driver is redirected to the driver dashboard', async ({ page }) => {
    const mobile = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Redirect Driver');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('DriverPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });

    await page.goto('/en');
    await expect(page).toHaveURL(/\/en\/driver$/);
    await page.goto('/en/login');
    await expect(page).toHaveURL(/\/en\/driver$/);
    await page.goto('/en/drivers');
    await expect(page).toHaveURL(/\/en\/driver$/);
    await page.goto('/en/calculator');
    await expect(page).toHaveURL(/\/en\/driver$/);
  });
});
