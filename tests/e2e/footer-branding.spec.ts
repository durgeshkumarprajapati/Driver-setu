import { expect, test } from '@playwright/test';

test.describe('Branded footer', () => {
  for (const path of ['/en', '/en/drivers', '/en/calculator']) {
    test(`public page ${path} shows the branded footer card`, async ({ page }) => {
      await page.goto(path);
      const footer = page.getByRole('contentinfo');
      await expect(footer).toBeVisible();
      await expect(footer.getByText('DriverSetu', { exact: true })).toBeVisible();
      await expect(footer.getByText('Your Car. Your Driver. Your Journey.')).toBeVisible();
      await expect(footer.locator('img').first()).toBeVisible();
    });
  }

  test('customer portal pages show the footer with role-specific links', async ({ page }) => {
    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Footer Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('FooterPass12345');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });

    const footer = page.getByRole('contentinfo');
    await expect(footer).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Help & Support' })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Driver Portal' })).toHaveCount(0);
  });
});
