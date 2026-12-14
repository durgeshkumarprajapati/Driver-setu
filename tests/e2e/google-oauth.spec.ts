import { expect, test } from '@playwright/test';

test.describe('Phase 7 Google OAuth UI & Security E2E', () => {
  test('rejects unauthenticated Google account link APIs and handles OAuth cancellation safely', async ({
    page,
    request,
  }) => {
    const linkStatus = await request.get('/api/auth/google/link');
    expect(linkStatus.status()).toBe(401);

    await page.goto('/api/auth/google/callback?error=access_denied');
    await expect(page).toHaveURL(/\/en\/login\?oauthError=cancelled$/);
    await expect(page.getByText('Google sign-in was cancelled.')).toBeVisible();
  });

  test('renders Stitch Continue with Google button on English & Urdu RTL login and link card on customer portal', async ({
    page,
  }) => {
    await page.goto('/en/login');
    await expect(page.getByTestId('google-signin-btn')).toBeVisible();

    await page.goto('/ur/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTestId('google-signin-btn')).toContainText('Google');

    // Register customer & verify Google Account Linking card is visible
    const mobile = `+9190${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('OAuth UI Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('OauthPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
    await expect(page.getByTestId('link-google-btn')).toBeVisible();
  });
});
