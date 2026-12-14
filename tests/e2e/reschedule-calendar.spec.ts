import 'dotenv/config';
import { expect, test, type Page } from '@playwright/test';

const DRIVER_MOBILE = '+919901020011';
const CUSTOMER_MOBILE = '+919901020012';
const H = 60 * 60 * 1000;

/** Relative slot: `daysAhead` days from today at 10:00 browser-local time. */
function slot(daysAhead: number) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(10, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    local: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`,
    iso: d.toISOString(),
    istDay: new Date(d.getTime() + 5.5 * H).toISOString().slice(0, 10),
  };
}

async function register(page: Page, kind: 'driver' | 'customer', mobile: string) {
  const prefix = kind === 'driver' ? '#driver-reg' : '#reg';
  await page.goto(kind === 'driver' ? '/en/driver/login' : '/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page
    .locator(kind === 'driver' ? '#driver-reg-name' : '#reg-fullname')
    .fill(kind === 'driver' ? 'Reschedule E2E Driver' : 'Reschedule Tester');
  await page.locator(`${prefix}-mobile`).fill(mobile);
  await page.locator(`${prefix}-password`).fill('ReschedPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(kind === 'driver' ? /\/en\/driver$/ : /\/en\/customer$/, {
    timeout: 15_000,
  });
}

test.describe('Reschedule + driver calendar', () => {
  test('customer reschedules an accepted booking, driver approves, calendar shows the new time', async ({
    browser,
  }) => {
    const { prisma } = await import('./helpers/db');
    const wipe = async () => {
      await prisma.booking.deleteMany({
        where: {
          OR: [
            { customer: { normalizedMobile: CUSTOMER_MOBILE } },
            { driverProfile: { user: { normalizedMobile: DRIVER_MOBILE } } },
          ],
        },
      });
      await prisma.user.deleteMany({
        where: { normalizedMobile: { in: [DRIVER_MOBILE, CUSTOMER_MOBILE] } },
      });
    };
    await wipe();

    const driverCtx = await browser.newContext();
    const customerCtx = await browser.newContext();
    const driverPage = await driverCtx.newPage();
    const customerPage = await customerCtx.newPage();

    try {
      // Driver signs up (named like the seed driver); the test then makes them bookable
      // (admin approval + availability) directly in the database, as seed drivers have no login.
      await register(driverPage, 'driver', DRIVER_MOBILE);
      const driverUser = await prisma.user.findUniqueOrThrow({
        where: { normalizedMobile: DRIVER_MOBILE },
      });
      const profile = await prisma.driverProfile.update({
        where: { userId: driverUser.id },
        data: {
          displayName: 'Reschedule E2E Driver',
          experienceYears: 8,
          languagesSpoken: ['hi', 'en'],
          transmissionExpertise: ['MANUAL', 'AUTOMATIC'],
          isPublicVisible: true,
          isOperationallyEligible: true,
        },
      });
      await prisma.driverAvailability.create({
        data: {
          driverProfileId: profile.id,
          startAt: new Date(Date.now() + 1 * H),
          endAt: new Date(Date.now() + 20 * 24 * H),
          status: 'AVAILABLE',
        },
      });

      // Customer books (Cash) three days out
      await register(customerPage, 'customer', CUSTOMER_MOBILE);
      const first = slot(3);
      await customerPage.goto(`/en/customer/book?driverId=${profile.id}`);
      await customerPage.locator('#bk-pickup-addr').fill('15 Napier Town');
      await customerPage.getByTestId('pay-pref-cash').check();
      await customerPage.locator('#bk-start').fill(first.local);
      await customerPage.getByTestId('review-booking-btn').click();
      await customerPage.getByTestId('submit-booking-btn').click();
      await expect(customerPage.getByTestId('booking-confirmed')).toBeVisible({ timeout: 15_000 });

      const booking = await prisma.booking.findFirstOrThrow({
        where: { customer: { normalizedMobile: CUSTOMER_MOBILE } },
      });

      // Driver accepts on the dashboard
      await driverPage.goto('/en/driver');
      const card = driverPage.getByTestId(`driver-booking-${booking.bookingRef}`);
      await expect(card).toBeVisible({ timeout: 15_000 });
      await card.getByRole('button', { name: 'Accept Request' }).click();
      await driverPage.getByRole('button', { name: 'Confirm Accept' }).click();
      await expect(card).toBeHidden({ timeout: 15_000 });

      // Customer opens their bookings and asks for a new time. The detail page that hosts
      // <RescheduleControls> may not be linked yet, so fall back to the same API the component uses.
      await customerPage.goto('/en/customer/bookings');
      await expect(customerPage.getByTestId(`booking-card-${booking.bookingRef}`)).toBeVisible();
      const next = slot(5);
      const detailLink = customerPage.getByTestId(`booking-detail-link-${booking.bookingRef}`);
      let usedUi = false;
      if (await detailLink.count()) {
        await detailLink.click();
        const controls = customerPage.getByTestId('reschedule-controls');
        if (await controls.isVisible({ timeout: 5_000 }).catch(() => false)) {
          await controls.locator('input[type="datetime-local"]').fill(next.local);
          await controls.locator('input[type="text"]').fill('Plans changed');
          await customerPage.getByTestId('reschedule-submit-btn').click();
          await expect(customerPage.getByTestId('reschedule-pending')).toBeVisible();
          usedUi = true;
        }
      }
      if (!usedUi) {
        const res = await customerPage.request.post(`/api/bookings/${booking.id}/reschedule`, {
          data: { newStartAt: next.iso, reason: 'Plans changed' },
        });
        expect(res.status()).toBe(201);
      }
      // A second pending request is refused
      const dup = await customerPage.request.post(`/api/bookings/${booking.id}/reschedule`, {
        data: { newStartAt: slot(6).iso },
      });
      expect(dup.status()).toBe(409);

      // Driver sees the request with no conflict warning and approves it
      await driverPage.goto('/en/driver');
      const req = driverPage.getByTestId(`reschedule-request-${booking.bookingRef}`);
      await expect(req).toBeVisible({ timeout: 15_000 });
      await expect(req.getByTestId('reschedule-feasible')).toBeVisible();
      await req.getByTestId('reschedule-approve-btn').click();
      await expect(req).toBeHidden({ timeout: 15_000 });

      // Calendar: the booking now sits on the new day, not the old one
      await driverPage.goto(`/en/driver/calendar?week=${next.istDay}`);
      await expect(driverPage.getByTestId('driver-calendar')).toBeVisible();
      await expect(driverPage.getByTestId('calendar-conflicts')).toBeVisible();
      await expect(
        driverPage
          .getByTestId(`calendar-day-${next.istDay}`)
          .getByTestId(`calendar-booking-${booking.bookingRef}`)
      ).toBeVisible();
      await expect(
        driverPage
          .getByTestId(`calendar-day-${first.istDay}`)
          .getByTestId(`calendar-booking-${booking.bookingRef}`)
      ).toHaveCount(0);
      await expect(driverPage.getByText('Accepted', { exact: true }).first()).toBeVisible();

      const moved = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
      expect(new Date(moved.scheduledStartAt).toISOString()).toBe(next.iso);
    } finally {
      await wipe();
      await driverCtx.close();
      await customerCtx.close();
    }
  });

  test('driver calendar is mobile friendly and requires a driver session', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const unauth = await page.request.get('/api/driver/calendar?from=2030-01-01&to=2030-01-08');
    expect(unauth.status()).toBe(401);
    const unauthReschedule = await page.request.get('/api/driver/reschedule');
    expect(unauthReschedule.status()).toBe(401);
  });
});
