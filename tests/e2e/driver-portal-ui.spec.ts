import { expect, test, type Page } from '@playwright/test';

async function registerDriver(page: Page) {
  const mobile = `+9197${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill('Rajeshwar Kulkarni');
  await page.locator('#driver-reg-mobile').fill(mobile);
  await page.locator('#driver-reg-password').fill('DriverPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
}

const noHorizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.describe('Driver portal (Stitch mobile design)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('dashboard shows the Stitch header, greeting, earnings tiles, requests and bottom navigation', async ({
    page,
  }) => {
    await registerDriver(page);

    // Navy top bar with short name + role, and an availability-derived status pill
    await expect(page.getByText('Rajeshwar K.')).toBeVisible();
    await expect(page.getByRole('banner').getByText('Driver Partner')).toBeVisible();
    await expect(page.getByRole('link', { name: /^(Online|Offline)$/ })).toBeVisible();

    // A new driver is told they are not yet visible to customers, and which steps remain
    const visibility = page.getByTestId('driver-visibility');
    await expect(visibility).toHaveAttribute('data-visible', 'false');
    await expect(visibility.getByText('Not visible to customers yet')).toBeVisible();
    await expect(visibility.getByText('Driving Licence approved')).toBeVisible();
    await expect(visibility.getByText('Published in customer search')).toBeVisible();

    // Greeting card with real KYC state (a new driver has not submitted KYC)
    await expect(page.getByRole('heading', { name: 'Namaste, Rajeshwar' })).toBeVisible();
    await expect(page.getByText('Complete your KYC')).toBeVisible();

    // Earnings tiles (zero for a brand-new driver, never invented)
    for (const label of ['Today', 'This Week', 'This Month']) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }

    // Requests / upcoming sections with honest empty states
    await expect(page.getByRole('heading', { name: 'New booking request' })).toBeVisible();
    await expect(page.getByText('No booking requests yet')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Upcoming trip' })).toBeVisible();

    // Availability management is still on the dashboard
    await expect(page.getByTestId('save-availability-btn')).toBeVisible();

    // Bottom navigation: four tabs; Active is unavailable without an active trip
    const nav = page.getByRole('navigation', { name: 'Driver Navigation' });
    await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Earnings' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'KYC & Verification' })).toBeVisible();
    await expect(nav.getByText('Active')).toBeVisible();
    await expect(nav.locator('[aria-disabled="true"]')).toHaveCount(1);

    expect(await noHorizontalOverflow(page)).toBe(true);
  });

  test('earnings and KYC are linked sections with the Stitch month card', async ({ page }) => {
    await registerDriver(page);

    await page
      .getByRole('navigation', { name: 'Driver Navigation' })
      .getByRole('link', { name: 'Earnings' })
      .click();
    await expect(page).toHaveURL(/\/en\/driver\/earnings$/);
    await expect(page.getByText('Net Earnings (This Month)')).toBeVisible();
    await expect(page.getByText('Gross Fare')).toBeVisible();
    await expect(page.getByText('Pending Payout')).toBeVisible();
    await expect(page.getByText('No captured trip earnings recorded yet.')).toBeVisible();
    await expect(page.getByText(/OBD-03/)).toBeVisible();
    await expect(page.getByText(/^DRV-[A-Z0-9]{6}$/)).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);

    await page
      .getByRole('navigation', { name: 'Earnings and KYC sections' })
      .getByRole('link', { name: 'KYC Documents' })
      .click();
    await expect(page).toHaveURL(/\/en\/driver\/kyc$/);
    await expect(page.getByRole('button', { name: 'Submit for Review' })).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
  });

  test('renders right-to-left in Urdu on the dashboard and earnings pages', async ({ page }) => {
    await registerDriver(page);
    for (const path of ['/ur/driver', '/ur/driver/earnings', '/ur/driver/kyc']) {
      await page.goto(path);
      expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
      expect(await noHorizontalOverflow(page)).toBe(true);
    }
    await page.goto('/ur/driver');
    await expect(page.getByRole('banner').getByText('ڈرائیور پارٹنر')).toBeVisible();
  });

  test('keeps secondary pages reachable from the dashboard and inside the driver shell', async ({
    page,
  }) => {
    await registerDriver(page);
    await page.getByRole('link', { name: 'Notifications', exact: true }).click();
    await expect(page).toHaveURL(/\/en\/driver\/notifications$/);
    await expect(page.getByRole('navigation', { name: 'Driver Navigation' })).toBeVisible();
    await expect(page.getByTestId('push-notification-toggle')).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
  });
});

test.describe('Driver portal on desktop (sidebar instead of bottom tabs)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('shows a left sidebar with every section, highlights the current page, and hides the phone tab bar', async ({
    page,
  }) => {
    await registerDriver(page);

    // Exactly one driver navigation is visible: the sidebar, pinned to the left edge
    const nav = page.getByRole('navigation', { name: 'Driver Navigation' });
    await expect(nav).toHaveCount(1);
    const box = await nav.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeLessThan(8);
    expect(box!.width).toBeGreaterThan(200);
    expect(box!.width).toBeLessThan(300);
    expect(box!.height).toBeGreaterThan(300); // a sidebar, not a 64px bottom bar

    for (const name of [
      'Home',
      'Earnings',
      'Payouts',
      'Performance & Ratings',
      'Notifications',
      'KYC & Verification',
    ]) {
      await expect(nav.getByRole('link', { name })).toBeVisible();
    }
    await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('[aria-disabled="true"]')).toHaveCount(1); // Active (no trip)

    // Desktop shows sign-out in the sidebar; the phone-only "More" card is not rendered
    await expect(page.getByRole('button', { name: 'Sign Out', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'More' })).toBeHidden();

    // Dashboard content uses the width (two columns), without horizontal overflow
    expect(await noHorizontalOverflow(page)).toBe(true);
    const requests = await page.getByRole('heading', { name: 'New booking request' }).boundingBox();
    const toggle = await page.getByTestId('push-notification-toggle').boundingBox();
    expect(requests && toggle && toggle.x > requests.x + 300).toBe(true);

    // Navigating via the sidebar keeps the shell and moves the highlight
    await nav.getByRole('link', { name: 'Payouts' }).click();
    await expect(page).toHaveURL(/\/en\/driver\/payouts$/);
    await expect(nav.getByRole('link', { name: 'Payouts' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(await noHorizontalOverflow(page)).toBe(true);

    await nav.getByRole('link', { name: 'Earnings' }).click();
    await expect(page).toHaveURL(/\/en\/driver\/earnings$/);
    await expect(page.getByText('Net Earnings (This Month)')).toBeVisible();
  });

  test('works right-to-left in Urdu with the sidebar on the right', async ({ page }) => {
    await registerDriver(page);
    await page.goto('/ur/driver');
    expect(await page.locator('html').getAttribute('dir')).toBe('rtl');
    const box = await page.getByRole('navigation', { name: 'ڈرائیور نیویگیشن' }).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x + box!.width).toBeGreaterThan(1440 - 8); // flush with the right edge
    expect(await noHorizontalOverflow(page)).toBe(true);
  });
});
