import { expect, test, type Page } from '@playwright/test';

const randomMobile = (prefix: string) =>
  `+${prefix}${Math.floor(10000000 + Math.random() * 89999999)}`;

function slot(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}

async function registerCustomer(page: Page, name: string, mobile: string) {
  await page.goto('/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#reg-fullname').fill(name);
  await page.locator('#reg-mobile').fill(mobile);
  await page.locator('#reg-password').fill('HistoryPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
}

test.describe('Booking history, refunds and trip reports', () => {
  test('customer sees history, filters it and opens a booking detail page', async ({ page }) => {
    const { cancelStaleDemoRequests } = await import('./helpers/db');
    await cancelStaleDemoRequests('History Tester');
    await registerCustomer(page, 'History Tester', randomMobile('9193'));

    // Empty history first
    await page.goto('/en/customer/bookings');
    await expect(page.getByTestId('booking-history-filters')).toBeVisible();
    await expect(page.getByTestId('booking-history-total')).toContainText('0');

    // Book Rajeshwar Kulkarni (Cash), relative date
    await page.goto('/en/drivers');
    await page.getByTestId('search-drivers-btn').click();
    await expect(page.getByText('Rajeshwar Kulkarni')).toBeVisible();
    await page.getByRole('link', { name: 'View Profile & Book' }).first().click();
    await page.getByTestId('book-this-driver-btn').click();
    await expect(page).toHaveURL(/\/en\/customer\/book\?driverId=/);
    await page.locator('#bk-pickup-addr').fill('21 Wright Town');
    await page.getByTestId('pay-pref-cash').check();
    await page.locator('#bk-start').fill(slot(6 + Math.floor(Math.random() * 3)));
    await page.getByTestId('review-booking-btn').click();
    await expect(page.getByTestId('fare-estimate')).toBeVisible();
    await page.getByTestId('submit-booking-btn').click();
    await expect(page.getByTestId('booking-confirmed')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('link', { name: 'View My Bookings' }).click();
    await expect(page).toHaveURL(/\/en\/customer\/bookings$/, { timeout: 15_000 });

    // The booking is listed
    const card = page.locator('[data-testid^="booking-card-"]').first();
    await expect(card).toBeVisible();
    const testId = (await card.getAttribute('data-testid')) ?? '';
    const bookingRef = testId.replace('booking-card-', '');
    expect(bookingRef).toMatch(/^DS-\d{6}$/);
    await expect(page.getByTestId('booking-history-total')).toContainText('1');

    // Status filter: Upcoming shows it, Completed does not
    await page.getByTestId('bh-status').selectOption('UPCOMING');
    await page.getByTestId('bh-apply').click();
    await expect(page).toHaveURL(/status=UPCOMING/);
    await expect(page.getByTestId(`booking-card-${bookingRef}`)).toBeVisible();

    await page.getByTestId('bh-status').selectOption('COMPLETED');
    await page.getByTestId('bh-apply').click();
    await expect(page).toHaveURL(/status=COMPLETED/);
    await expect(page.getByText('No bookings match your filters')).toBeVisible();
    await expect(page.getByTestId(`booking-card-${bookingRef}`)).toHaveCount(0);

    // Search by driver name and by booking ref
    await page.goto('/en/customer/bookings');
    await page.getByTestId('bh-q').fill('Rajeshwar');
    await page.getByTestId('bh-apply').click();
    await expect(page.getByTestId(`booking-card-${bookingRef}`)).toBeVisible();
    await page.getByTestId('bh-q').fill('DS-000000');
    await page.getByTestId('bh-apply').click();
    await expect(page.getByTestId(`booking-card-${bookingRef}`)).toHaveCount(0);
    await page.getByTestId('bh-q').fill(bookingRef);
    await page.getByTestId('bh-apply').click();
    await expect(page.getByTestId(`booking-card-${bookingRef}`)).toBeVisible();

    // Open the detail page
    await page.getByTestId(`booking-detail-link-${bookingRef}`).click();
    await expect(page).toHaveURL(/\/en\/customer\/bookings\/[^/]+$/);
    await expect(page.getByTestId('booking-detail')).toBeVisible();
    await expect(page.getByTestId('detail-ref')).toContainText(bookingRef);
    await expect(page.getByTestId('detail-driver')).toContainText('Rajeshwar Kulkarni');
    await expect(page.getByTestId('detail-trip-summary')).toContainText('21 Wright Town');
    await expect(page.getByTestId('detail-status')).toContainText('Requested');
    await expect(page.getByTestId('timeline-BOOKING_REQUESTED')).toBeVisible();
    await expect(page.getByTestId('detail-support-link')).toHaveAttribute(
      'href',
      /\/customer\/support\/new\?bookingId=/
    );
    await expect(page.getByTestId('detail-payment')).toContainText('Cash');

    // Cancel it from the list (frees the demo driver's slot) and see the cancelled state
    await page.goto('/en/customer/bookings');
    await page.getByRole('button', { name: 'Cancel Booking' }).first().click();
    await page.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(page.getByTestId(`booking-card-${bookingRef}`)).toContainText('Cancelled');

    await page.getByTestId(`booking-detail-link-${bookingRef}`).click();
    await expect(page.getByTestId('detail-status')).toContainText('Cancelled');
    await expect(page.getByTestId('timeline-BOOKING_CANCELLED')).toBeVisible();
  });

  test('another customer cannot open a booking detail page (404)', async ({ browser, page }) => {
    await registerCustomer(page, 'Detail Owner', randomMobile('9192'));
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await registerCustomer(otherPage, 'Detail Intruder', randomMobile('9191'));
    const res = await otherPage.goto('/en/customer/bookings/clx_not_my_booking');
    expect(res?.status()).toBe(404);
    const api = await otherPage.request.get('/api/customer/bookings/clx_not_my_booking');
    expect(api.status()).toBe(404);
    await other.close();
  });

  test('payments page shows the refunds section with an empty state', async ({ page }) => {
    await registerCustomer(page, 'Refund Viewer', randomMobile('9190'));
    await page.goto('/en/customer/payments');
    await expect(page.getByTestId('refund-list')).toBeVisible();
    await expect(page.getByText('No refunds yet')).toBeVisible();
    const api = await page.request.get('/api/customer/refunds');
    expect(api.status()).toBe(200);
    const body = (await api.json()) as { refunds: unknown[]; summary: { count: number } };
    expect(body.refunds).toEqual([]);
    expect(body.summary.count).toBe(0);
  });

  test('driver trip history filters, summary and CSV download', async ({ page, request }) => {
    const mobile = randomMobile('9189');
    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Report Driver');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('ReportPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });

    await page.goto('/en/driver/trips');
    await expect(page.getByRole('heading', { name: 'Trip history' })).toBeVisible();
    await expect(page.getByTestId('driver-trip-summary')).toBeVisible();
    await expect(page.getByTestId('sum-trips')).toHaveText('0');
    await expect(page.getByText('No trips found')).toBeVisible();

    // Filters live in the URL and are carried by the CSV link
    await page.getByTestId('dt-status').selectOption('CANCELLED');
    await page.getByTestId('dt-payment').selectOption('CASH');
    await page.getByTestId('dt-apply').click();
    await expect(page).toHaveURL(/status=CANCELLED/);
    await expect(page).toHaveURL(/payment=CASH/);
    const href = await page.getByTestId('dt-download-csv').getAttribute('href');
    expect(href).toContain('/api/driver/trips/export');
    expect(href).toContain('status=CANCELLED');
    expect(href).toContain('payment=CASH');

    // Invalid range falls back with a message
    await page.goto('/en/driver/trips?from=2026-12-31&to=2026-12-01');
    await expect(page.getByText('Those filters are not valid')).toBeVisible();

    // CSV download (same session cookies)
    const res = await page.request.get('/api/driver/trips/export?from=2026-01-01&to=2026-12-31');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    expect(res.headers()['content-disposition']).toContain('attachment');
    expect(res.headers()['content-disposition']).toContain(
      'driversetu-trips_2026-01-01_2026-12-31.csv'
    );
    expect(res.headers()['cache-control']).toContain('no-store');
    const bytes = await res.body();
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.toString('utf8').replace(/^﻿/, '')).toContain(
      'date_ist,booking_ref,status,duration_hours,pickup_city,payment_method,gross_inr,commission_inr,driver_net_inr,earning_status'
    );

    // Bad filters are rejected, JSON report works
    const bad = await page.request.get('/api/driver/trips/export?from=2020-01-01&to=2026-01-01');
    expect(bad.status()).toBe(400);
    const json = await page.request.get('/api/driver/trips/report?status=COMPLETED&pageSize=5');
    expect(json.status()).toBe(200);
    const report = (await json.json()) as { total: number; summary: { trips: number } };
    expect(report.total).toBe(0);
    expect(report.summary.trips).toBe(0);

    // Anonymous callers are refused
    const anon = await request.get('/api/driver/trips/export');
    expect([401, 403]).toContain(anon.status());
  });
});
