import 'dotenv/config';
import { expect, test, type Page } from '@playwright/test';

const DRIVER_MOBILE = '+919902020031';
const CUSTOMER_MOBILE = '+919902020032';
const STRANGER_MOBILE = '+919902020033';
const H = 60 * 60 * 1000;
const XSS = '<img src=x onerror=alert(1)>';

function slot(daysAhead: number) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(10, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}

async function register(page: Page, kind: 'driver' | 'customer', mobile: string, name: string) {
  const prefix = kind === 'driver' ? '#driver-reg' : '#reg';
  await page.goto(kind === 'driver' ? '/en/driver/login' : '/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator(kind === 'driver' ? '#driver-reg-name' : '#reg-fullname').fill(name);
  await page.locator(`${prefix}-mobile`).fill(mobile);
  await page.locator(`${prefix}-password`).fill('ChatPass12345');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(kind === 'driver' ? /\/en\/driver$/ : /\/en\/customer$/, {
    timeout: 15_000,
  });
}

test.describe('Booking chat', () => {
  test('customer and driver chat, XSS renders as text, strangers get 404, REQUESTED is closed', async ({
    browser,
  }) => {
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

    const driverPage = await (await browser.newContext()).newPage();
    const customerPage = await (await browser.newContext()).newPage();
    const strangerPage = await (await browser.newContext()).newPage();

    try {
      await register(driverPage, 'driver', DRIVER_MOBILE, 'Chat E2E Driver');
      const driverUser = await prisma.user.findUniqueOrThrow({
        where: { normalizedMobile: DRIVER_MOBILE },
      });
      const profile = await prisma.driverProfile.update({
        where: { userId: driverUser.id },
        data: {
          displayName: 'Chat E2E Driver',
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

      await register(customerPage, 'customer', CUSTOMER_MOBILE, 'Chat Customer');
      await customerPage.goto(`/en/customer/book?driverId=${profile.id}`);
      await customerPage.locator('#bk-pickup-addr').fill('15 Napier Town');
      await customerPage.getByTestId('pay-pref-cash').check();
      await customerPage.locator('#bk-start').fill(slot(3));
      await customerPage.getByTestId('review-booking-btn').click();
      await customerPage.getByTestId('submit-booking-btn').click();
      await expect(customerPage.getByTestId('booking-confirmed')).toBeVisible({ timeout: 15_000 });

      const booking = await prisma.booking.findFirstOrThrow({
        where: { customer: { normalizedMobile: CUSTOMER_MOBILE } },
      });

      // REQUESTED: closed (UI banner, API 409 on send)
      await customerPage.goto(`/en/customer/bookings/${booking.id}`);
      await expect(customerPage.getByTestId('chat-closed-banner')).toBeVisible({ timeout: 15_000 });
      await expect(customerPage.getByTestId('chat-input')).toHaveCount(0);
      const closedSend = await customerPage.request.post(`/api/bookings/${booking.id}/messages`, {
        data: { body: 'too early' },
      });
      expect(closedSend.status()).toBe(409);

      // Driver accepts
      await driverPage.goto('/en/driver');
      const card = driverPage.getByTestId(`driver-booking-${booking.bookingRef}`);
      await expect(card).toBeVisible({ timeout: 15_000 });
      await card.getByRole('button', { name: 'Accept Request' }).click();
      await driverPage.getByRole('button', { name: 'Confirm Accept' }).click();
      await expect(card).toBeHidden({ timeout: 15_000 });

      // Customer sends through the UI
      await customerPage.goto(`/en/customer/bookings/${booking.id}`);
      await expect(customerPage.getByTestId('chat-input')).toBeVisible({ timeout: 15_000 });
      await customerPage.getByTestId('chat-input').fill('I will wait at the main gate');
      await customerPage.getByTestId('chat-input').press('Enter');
      await expect(
        customerPage.getByTestId('chat-message').filter({ hasText: 'I will wait at the main gate' })
      ).toBeVisible();

      // Driver sees it in the collapsible chat and replies with the XSS payload
      await driverPage.goto('/en/driver');
      await driverPage.getByTestId('driver-chat-toggle').first().click();
      await expect(
        driverPage.getByTestId('chat-message').filter({ hasText: 'I will wait at the main gate' })
      ).toBeVisible({ timeout: 15_000 });
      await driverPage.getByTestId('chat-input').fill(XSS);
      await driverPage.getByTestId('chat-send').click();
      await expect(driverPage.getByTestId('chat-message').filter({ hasText: XSS })).toBeVisible();

      // The payload is plain text for the customer too: no <img> element is created
      await customerPage.reload();
      await expect(customerPage.getByTestId('chat-message').filter({ hasText: XSS })).toBeVisible({
        timeout: 15_000,
      });
      await expect(customerPage.getByTestId('chat-log').locator('img')).toHaveCount(0);

      // API exchange
      const apiSend = await customerPage.request.post(`/api/bookings/${booking.id}/messages`, {
        data: { body: 'sent via API' },
      });
      expect(apiSend.status()).toBe(201);
      const list = await driverPage.request.get(`/api/bookings/${booking.id}/messages`);
      expect(list.status()).toBe(200);
      const json = (await list.json()) as {
        messages: { body: string }[];
        chatState: string;
        otherPartyName: string;
      };
      expect(json.chatState).toBe('OPEN');
      expect(json.messages.map((m) => m.body)).toContain('sent via API');
      expect(json.otherPartyName).toBe('Chat Customer');
      const unread = await customerPage.request.get('/api/chat/unread');
      expect(unread.status()).toBe(200);

      // Stranger: 404, not 403
      await register(strangerPage, 'customer', STRANGER_MOBILE, 'Chat Stranger');
      expect(
        (await strangerPage.request.get(`/api/bookings/${booking.id}/messages`)).status()
      ).toBe(404);
      expect(
        (
          await strangerPage.request.post(`/api/bookings/${booking.id}/messages`, {
            data: { body: 'hi' },
          })
        ).status()
      ).toBe(404);

      // Unauthenticated
      const anon = await browser.newContext();
      expect((await anon.request.get(`/api/bookings/${booking.id}/messages`)).status()).toBe(401);
      await anon.close();

      // Clean up: cancel the booking so the slot is freed
      await customerPage.request.post(`/api/bookings/${booking.id}/cancel`, { data: {} });
    } finally {
      await wipe();
      await prisma.$disconnect();
    }
  });
});
