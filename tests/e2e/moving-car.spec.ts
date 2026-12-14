import { expect, test, type Page } from '@playwright/test';

const carAnimation = (page: Page) =>
  page
    .getByTestId('road-car')
    .first()
    .locator('.road-scene__car')
    .evaluate((el) => getComputedStyle(el).animationName);

async function register(page: Page, portal: 'customer' | 'driver') {
  const isCustomer = portal === 'customer';
  const mobile = `+${isCustomer ? '9195' : '9194'}${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto(isCustomer ? '/en/login' : '/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator(isCustomer ? '#reg-fullname' : '#driver-reg-name').fill(`Car ${portal}`);
  await page.locator(isCustomer ? '#reg-mobile' : '#driver-reg-mobile').fill(mobile);
  await page.locator(isCustomer ? '#reg-password' : '#driver-reg-password').fill('CarPass12345');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(new RegExp(`/en/${portal}$`), { timeout: 15_000 });
}

test.describe('Moving car animation', () => {
  test('drives on the home page, and parks when the user prefers reduced motion', async ({
    page,
  }) => {
    await page.goto('/en');
    await expect(page.getByTestId('road-car').first()).toBeVisible();
    expect(await carAnimation(page)).toBe('road-drive');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await carAnimation(page)).toBe('none');
  });

  test('is decorative: hidden from assistive technology and never blocks clicks', async ({
    page,
  }) => {
    await page.goto('/en');
    const scene = page.getByTestId('road-car').first();
    await expect(scene).toHaveAttribute('aria-hidden', 'true');
    expect(await scene.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  });

  test('also appears on the customer and driver dashboards', async ({ page }) => {
    await register(page, 'customer');
    await expect(page.getByTestId('road-car').first()).toBeVisible();
    await page.context().clearCookies();
    await register(page, 'driver');
    await expect(page.getByTestId('road-car').first()).toBeVisible();
  });

  test('drives the other way in Urdu (right-to-left)', async ({ page }) => {
    await page.goto('/ur');
    expect(await carAnimation(page)).toBe('road-drive-rtl');
  });
});
