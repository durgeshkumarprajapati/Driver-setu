import 'dotenv/config';
import { expect, test, type Page } from '@playwright/test';

const DRIVER_MOBILE = '+919902010031';
const CUSTOMER_MOBILE = '+919902010032';
const STRANGER_MOBILE = '+919902010033';
const H = 60 * 60 * 1000;

function slot(daysAhead: number) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}

async function register(page: Page, kind: 'driver' | 'customer', mobile: string, name: string) {
  const prefix = kind === 'driver' ? '#driver-reg' : '#reg';
  await page.goto(kind === 'driver' ? '/en/driver/login' : '/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator(kind === 'driver' ? '#driver-reg-name' : '#reg-fullname').fill(name);
  await page.locator(`${prefix}-mobile`).fill(mobile);
  await page.locator(`${prefix}-password`).fill('TrackPass12345');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(kind === 'driver' ? /\/en\/driver$/ : /\/en\/customer$/, {
    timeout: 15_000,
  });
}

test.describe('Live driver tracking', () => {
  test('customer pins pickup, driver shares location, customer sees map + approximate ETA', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const { prisma } = await import('./helpers/db');
    const mobiles = [DRIVER_MOBILE, CUSTOMER_MOBILE, STRANGER_MOBILE];
    const wipe = async () => {
      await prisma.booking.deleteMany({
        where: {
          OR: [
            { customer: { normalizedMobile: { in: mobiles } } },
            { driverProfile: { user: { normalizedMobile: { in: mobiles } } } },
          ],
        },
      });
      await prisma.user.deleteMany({ where: { normalizedMobile: { in: mobiles } } });
    };
    await wipe();

    const driverContext = await browser.newContext({
      geolocation: { latitude: 23.2, longitude: 79.97 },
      permissions: ['geolocation'],
    });
    const driverPage = await driverContext.newPage();
    const customerPage = await (await browser.newContext()).newPage();
    const strangerPage = await (await browser.newContext()).newPage();

    try {
      await register(driverPage, 'driver', DRIVER_MOBILE, 'Tracking E2E Driver');
      const driverUser = await prisma.user.findUniqueOrThrow({
        where: { normalizedMobile: DRIVER_MOBILE },
      });
      const profile = await prisma.driverProfile.update({
        where: { userId: driverUser.id },
        data: {
          displayName: 'Tracking E2E Driver',
          experienceYears: 6,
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

      // Customer books (cash) with a pinned pickup
      await register(customerPage, 'customer', CUSTOMER_MOBILE, 'Tracking E2E Customer');
      await customerPage.goto(`/en/customer/book?driverId=${profile.id}`);
      await customerPage.locator('#bk-pickup-addr').fill('21 Wright Town');
      const picker = customerPage.getByTestId('pickup-pin-picker');
      await expect(picker).toBeVisible();
      await expect(picker.getByText('OpenStreetMap contributors')).toBeVisible();
      await picker.getByRole('application').click();
      await expect(customerPage.getByTestId('pickup-pin-status')).toContainText('Pickup pinned at');
      await customerPage.getByTestId('pay-pref-cash').check();
      await customerPage.locator('#bk-start').fill(slot(3));
      await customerPage.getByTestId('review-booking-btn').click();
      await customerPage.getByTestId('submit-booking-btn').click();
      await expect(customerPage.getByTestId('booking-confirmed')).toBeVisible({ timeout: 15_000 });

      const booking = await prisma.booking.findFirstOrThrow({
        where: { customer: { normalizedMobile: CUSTOMER_MOBILE } },
      });
      expect(booking.pickupLat).not.toBeNull();
      expect(booking.pickupLng).not.toBeNull();

      // Driver accepts and starts heading to pickup
      await driverPage.goto('/en/driver');
      const card = driverPage.getByTestId(`driver-booking-${booking.bookingRef}`);
      await expect(card).toBeVisible({ timeout: 15_000 });
      await card.getByRole('button', { name: 'Accept Request' }).click();
      await driverPage.getByRole('button', { name: 'Confirm Accept' }).click();
      await expect(card).toBeHidden({ timeout: 15_000 });

      const trip = await prisma.trip.findUniqueOrThrow({ where: { bookingId: booking.id } });
      await driverPage.goto(`/en/driver/trips/${trip.id}`);
      await driverPage.getByTestId('mark-en-route-btn').click();
      await expect
        .poll(
          async () => (await prisma.trip.findUniqueOrThrow({ where: { id: trip.id } })).status,
          {
            timeout: 15_000,
          }
        )
        .toBe('DRIVER_EN_ROUTE');

      // Customer view before any position arrives
      await customerPage.goto(`/en/customer/trips/${trip.id}`);
      await expect(customerPage.getByTestId('track-driver-card')).toBeVisible({ timeout: 15_000 });

      // Driver panel shares the browser's (mocked) GPS position
      await driverPage.reload();
      await expect(driverPage.getByTestId('driver-location-panel')).toBeVisible();
      await expect(driverPage.getByTestId('driver-location-status')).toHaveAttribute(
        'data-state',
        'sharing',
        { timeout: 20_000 }
      );
      // The pause toggle stops sharing
      await driverPage.getByTestId('driver-location-toggle').click();
      await expect(driverPage.getByTestId('driver-location-status')).toHaveAttribute(
        'data-state',
        'paused'
      );
      await driverPage.getByTestId('driver-location-toggle').click();

      // A ping posted directly via the API (retry past the 3 s per-driver rate limit)
      let status = 0;
      for (let i = 0; i < 6 && status !== 200; i++) {
        const res = await driverPage.request.post(`/api/driver/trips/${trip.id}/location`, {
          data: { lat: 23.2215, lng: 79.9864, accuracyM: 10 },
        });
        status = res.status();
        if (status === 429) await driverPage.waitForTimeout(3200);
      }
      expect(status).toBe(200);

      // Out-of-area ping is rejected with 422
      await driverPage.waitForTimeout(3200);
      const spoof = await driverPage.request.post(`/api/driver/trips/${trip.id}/location`, {
        data: { lat: 28.6, lng: 77.2 },
      });
      expect([422, 429]).toContain(spoof.status());

      // Customer sees ETA (polling every 8 s)
      await expect(customerPage.getByTestId('track-eta')).toContainText('Driver is about', {
        timeout: 40_000,
      });
      await expect(customerPage.getByTestId('track-eta')).toContainText('(approximate)');
      await expect(customerPage.getByTestId('track-updated')).toBeVisible();
      await expect(customerPage.getByTestId('map-marker-driver')).toBeVisible();
      await expect(customerPage.getByTestId('map-marker-pickup')).toBeVisible();

      // No horizontal overflow at 390px
      await customerPage.setViewportSize({ width: 390, height: 800 });
      const overflow = await customerPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(1);

      // API shape: no phone number, other customers get 404, unauthenticated 401
      const api = await customerPage.request.get(`/api/customer/trips/${trip.id}/tracking`);
      expect(api.status()).toBe(200);
      const raw = await api.text();
      expect(raw).not.toContain(DRIVER_MOBILE);
      expect(JSON.parse(raw).tracking.eta.etaApproximate).toBe(true);

      await register(strangerPage, 'customer', STRANGER_MOBILE, 'Tracking Stranger');
      expect(
        (await strangerPage.request.get(`/api/customer/trips/${trip.id}/tracking`)).status()
      ).toBe(404);
      const anon = await browser.newContext();
      expect((await anon.request.get(`/api/customer/trips/${trip.id}/tracking`)).status()).toBe(
        401
      );
      await anon.close();

      // A customer cannot post driver locations
      const forbidden = await customerPage.request.post(`/api/driver/trips/${trip.id}/location`, {
        data: { lat: 23.2, lng: 79.9 },
      });
      expect([401, 403]).toContain(forbidden.status());

      await customerPage.request.post(`/api/bookings/${booking.id}/cancel`, { data: {} });
    } finally {
      await wipe();
      await prisma.$disconnect();
    }
  });
});
