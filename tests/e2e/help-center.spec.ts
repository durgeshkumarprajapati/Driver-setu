import { expect, test } from '@playwright/test';

test.describe('Help & Support', () => {
  test('signed-out visitors are sent to login, customers get the FAQ in their portal', async ({
    page,
  }) => {
    await page.goto('/en/customer/help');
    await expect(page).toHaveURL(/\/en\/login/);

    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Help Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('HelpPass12345');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });

    await page.goto('/en/customer/help');
    await expect(page.getByRole('heading', { level: 1, name: 'Help & Support' })).toBeVisible();

    const q = page.getByText('How do I start a trip?');
    await expect(q).toBeVisible();
    await q.click();
    await expect(page.getByText(/trip PIN is shown on the trip page/)).toBeVisible();

    // No invented helpline or hours
    await expect(page.getByText(/24\s*[x×/]\s*7|toll[- ]free|helpline/i)).toHaveCount(0);
  });
});
