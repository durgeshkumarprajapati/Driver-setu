import { expect, test } from '@playwright/test';

test.describe('Legal pages and sign-up consent', () => {
  const pages: Array<[string, string]> = [
    ['terms', 'Terms & Conditions'],
    ['privacy', 'Privacy Policy'],
    ['cancellation', 'Cancellation & Refund Policy'],
  ];

  for (const [slug, title] of pages) {
    test(`/${slug} renders as a clearly marked draft`, async ({ page }) => {
      await page.goto(`/en/legal/${slug}`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page.getByRole('note')).toContainText('Draft');
      await expect(page.getByText(/to be confirmed/i).first()).toBeVisible();
    });
  }

  test('Hindi version is served and unknown documents are 404', async ({ page }) => {
    await page.goto('/hi/legal/terms');
    await expect(page.getByRole('heading', { level: 1, name: 'नियम और शर्तें' })).toBeVisible();
    const res = await page.goto('/en/legal/not-a-document');
    expect(res?.status()).toBe(404);
  });

  test('footer links reach the pages', async ({ page }) => {
    await page.goto('/en');
    const footer = page.getByRole('contentinfo');
    await footer.getByRole('link', { name: 'Privacy Policy' }).click();
    await expect(page).toHaveURL(/\/en\/legal\/privacy$/);
  });

  test('customer sign-up needs the consent box', async ({ page }) => {
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Consent Check');
    await page
      .locator('#reg-mobile')
      .fill(`+9195${Math.floor(10000000 + Math.random() * 89999999)}`);
    await page.locator('#reg-password').fill('ConsentPass12345');
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page.getByRole('alert').filter({ hasText: 'Terms & Conditions' })).toBeVisible();
    await expect(page).toHaveURL(/\/en\/login/);
  });
});
