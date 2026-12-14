import { expect, test } from '@playwright/test';

test.describe('Phase 4 Discovery, Availability & Booking E2E', () => {
  test('customer discovers seeded driver, submits booking request, and cancels it', async ({
    page,
  }) => {
    const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;

    // Earlier failed runs may have left open requests on the shared demo driver; clear them so a
    // fixed time slot can never collide with stale data.
    const { cancelStaleDemoRequests } = await import('./helpers/db');
    await cancelStaleDemoRequests('Vikram Joshi');

    // 1. Register customer
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Vikram Joshi');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('VikramPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });

    // 2. Open driver discovery & search Jabalpur
    await page.goto('/en/drivers');
    // The city is fixed to Jabalpur (read-only), so there is nothing to type.
    await page.getByTestId('search-drivers-btn').click();
    await expect(page.getByText('Rajeshwar Kulkarni')).toBeVisible();

    // 3. Open driver profile & click Request Booking
    await page.getByRole('link', { name: 'View Profile & Book' }).first().click();
    await expect(page).toHaveURL(/\/en\/drivers\//);
    await page.getByTestId('book-this-driver-btn').click();
    await expect(page).toHaveURL(/\/en\/customer\/book\?driverId=/);

    // 4. Book a slot, then try the SAME slot again: the second request must be a clean 409 (not 500)
    //    and the customer can pick another time. Dates are relative so the test never goes stale.
    // Each spec owns a band of days on the shared demo driver (flow 2-5, history 6-8, policy 9-11),
    // so parallel specs can never overlap. All inside the 14-day availability window.
    const baseDay = 2 + Math.floor(Math.random() * 3);
    const hour = 8 + Math.floor(Math.random() * 6);
    const slot = (daysAhead: number) => {
      const d = new Date();
      d.setDate(d.getDate() + baseDay + (daysAhead - 3));
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
    };
    const bookUrl = page.url();

    await page.locator('#bk-pickup-addr').fill('15 Napier Town');
    // Pay-at-booking (Razorpay) is on whenever keys are configured; this test covers the cash path.
    await page.getByTestId('pay-pref-cash').check();
    await page.locator('#bk-start').fill(slot(3));
    await page.getByTestId('review-booking-btn').click();
    await expect(page.getByTestId('fare-estimate')).toBeVisible();
    await page.getByTestId('submit-booking-btn').click();
    await expect(page.getByTestId('booking-confirmed')).toBeVisible({ timeout: 15_000 });

    await page.goto(bookUrl);
    await page.locator('#bk-pickup-addr').fill('15 Napier Town');
    // Pay-at-booking (Razorpay) is on whenever keys are configured; this test covers the cash path.
    await page.getByTestId('pay-pref-cash').check();
    await page.locator('#bk-start').fill(slot(3));
    const overlapResPromise = page.waitForResponse(
      (res) => res.url().includes('/api/bookings') && res.request().method() === 'POST'
    );
    await page.getByTestId('review-booking-btn').click();
    await page.getByTestId('submit-booking-btn').click();
    const overlapRes = await overlapResPromise;
    expect(overlapRes.status()).toBe(409);
    await expect(page.getByText(/Driver already has an active booking overlapping/i)).toBeVisible();

    await page.getByTestId('edit-booking-btn').click();
    await page.locator('#bk-start').fill(slot(4));
    await page.getByTestId('review-booking-btn').click();
    await page.getByTestId('submit-booking-btn').click();

    await expect(page.getByTestId('booking-confirmed')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('link', { name: 'View My Bookings' }).click();
    await expect(page).toHaveURL(/\/en\/customer\/bookings$/, { timeout: 15_000 });
    await expect(page.getByText('Requested').first()).toBeVisible();

    // 5. Cancel both bookings (frees the demo driver's slots so the test can be re-run)
    for (let i = 0; i < 2; i += 1) {
      await page.getByRole('button', { name: 'Cancel Booking' }).first().click();
      await page.getByRole('button', { name: 'Confirm Cancellation' }).click();
      await expect(
        page.locator('[data-testid^="booking-card-"]').filter({ hasText: 'Cancelled' })
      ).toHaveCount(i + 1);
    }
  });

  test('driver manages availability schedule on driver portal', async ({ page }) => {
    const mobile = `+9194${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Suresh Patil');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('SureshPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
    await page.locator('#avail-note').fill('Available for Jabalpur city trips');
    await page.getByTestId('save-availability-btn').click();
    await expect(page.getByText('Available for Jabalpur city trips')).toBeVisible();
  });

  test('renders Urdu RTL discovery screen (/ur/drivers)', async ({ page }) => {
    await page.goto('/ur/drivers');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('تصدیق شدہ پیشہ ور ڈرائیور تلاش کریں')).toBeVisible();
  });
});
