import { expect, test, type Page } from '@playwright/test';
import { tinyPng } from '../helpers/kyc-files';

const randomMobile = () => `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;
const dateInDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function registerDriver(page: Page) {
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill('Expiry Prefs Driver');
  await page.locator('#driver-reg-mobile').fill(randomMobile());
  await page.locator('#driver-reg-password').fill('DriverPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
}

async function registerCustomer(page: Page) {
  await page.goto('/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#reg-fullname').fill('Expiry Prefs Customer');
  await page.locator('#reg-mobile').fill(randomMobile());
  await page.locator('#reg-password').fill('CustomerPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
}

const toggle = (page: Page, id: string) => page.locator(`label[for="${id}"]`).click();

test.describe('Document expiry (driver KYC UI)', () => {
  test('driver uploads a licence with an expiry date and sees it on the document card', async ({
    page,
  }) => {
    await registerDriver(page);
    await page.goto('/en/driver/kyc');

    await page.locator('#kyc-number').fill('MH1420200077001');
    // The expiry field is mandatory for a driving licence
    await expect(page.locator('#kyc-expiry')).toHaveAttribute('required', '');
    await page.locator('#kyc-expiry').fill(dateInDays(400));
    await page.locator('#kyc-file').setInputFiles({
      name: 'licence.png',
      mimeType: 'image/png',
      buffer: Buffer.from(tinyPng()),
    });
    await page.getByRole('button', { name: 'Submit for Review' }).click();
    await expect(page.getByText('KYC document submitted for review.')).toBeVisible();

    const card = page.getByTestId('kyc-doc-DRIVING_LICENSE');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('kyc-expiry-DRIVING_LICENSE')).toContainText(/Expires on/);

    // Persisted (not just local state): survives a reload via the API
    await page.reload();
    await expect(page.getByTestId('kyc-expiry-DRIVING_LICENSE')).toContainText(/Expires on/);
  });

  test('rejects a past or too-distant expiry date at the API and leaves identity expiry optional', async ({
    page,
  }) => {
    await registerDriver(page);
    const origin = new URL(page.url()).origin;
    // The file is required and sent as multipart/form-data
    const post = (data: Record<string, string>) =>
      page.request.post('/api/driver/kyc', {
        multipart: {
          ...data,
          file: { name: 'doc.png', mimeType: 'image/png', buffer: Buffer.from(tinyPng()) },
        },
        headers: { origin },
      });
    const base = {
      documentNumber: 'MH1420200077002',
    };

    expect((await post({ ...base, documentType: 'DRIVING_LICENSE' })).status()).toBe(400);
    expect(
      (await post({ ...base, documentType: 'DRIVING_LICENSE', expiresAt: dateInDays(-2) })).status()
    ).toBe(400);
    expect(
      (
        await post({ ...base, documentType: 'DRIVING_LICENSE', expiresAt: dateInDays(365 * 25) })
      ).status()
    ).toBe(400);
    expect((await post({ ...base, documentType: 'IDENTITY_PROOF' })).status()).toBe(201);
    expect(
      (await post({ ...base, documentType: 'DRIVING_LICENSE', expiresAt: dateInDays(30) })).status()
    ).toBe(201);

    // A pending document raises no expiry alert on the dashboard card
    await page.goto('/en/driver');
    await expect(page.getByTestId('driver-visibility')).toBeVisible();
    await expect(page.getByTestId('driver-expiry-alerts')).toHaveCount(0);
  });

  test('cron endpoint refuses unauthenticated calls', async ({ request }) => {
    const res = await request.get('/api/cron/document-expiry');
    expect([401, 503]).toContain(res.status());
  });
});

test.describe('Notification preferences', () => {
  test('driver toggles a category, saves, and it persists; locked categories stay on', async ({
    page,
  }) => {
    await registerDriver(page);
    await page.goto('/en/driver/notification-settings');

    await expect(page.getByTestId('notification-preferences')).toBeVisible();
    await expect(page.locator('[data-testid^="pref-row-"]')).toHaveCount(7);

    // Locked for a driver: SECURITY and KYC, push and email
    for (const id of [
      'pref-SECURITY-push',
      'pref-SECURITY-email',
      'pref-KYC-push',
      'pref-KYC-email',
    ]) {
      await expect(page.locator(`#${id}`)).toBeDisabled();
      await expect(page.locator(`#${id}`)).toBeChecked();
    }
    // Defaults: OFFER off, BOOKING on
    await expect(page.locator('#pref-OFFER-push')).not.toBeChecked();
    await expect(page.locator('#pref-BOOKING-push')).toBeChecked();

    await toggle(page, 'pref-BOOKING-push');
    await toggle(page, 'pref-OFFER-email');
    await page.getByTestId('pref-save').click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Notification settings saved.' })
    ).toBeVisible();

    await page.reload();
    await expect(page.locator('#pref-BOOKING-push')).not.toBeChecked();
    await expect(page.locator('#pref-BOOKING-email')).toBeChecked();
    await expect(page.locator('#pref-OFFER-email')).toBeChecked();
    await expect(page.locator('#pref-OFFER-push')).not.toBeChecked();
  });

  test('the server refuses to switch off a locked category even if the UI is bypassed', async ({
    page,
  }) => {
    await registerDriver(page);
    const origin = new URL(page.url()).origin;
    const put = (preferences: unknown[]) =>
      page.request.put('/api/notifications/preferences', {
        data: { preferences },
        headers: { origin },
      });

    expect((await put([{ category: 'SECURITY', pushEnabled: false }])).status()).toBe(400);
    expect((await put([{ category: 'KYC', emailEnabled: false }])).status()).toBe(400);
    expect((await put([{ category: 'NOPE', emailEnabled: false }])).status()).toBe(400);
    expect((await put([{ category: 'TRIP', pushEnabled: false }])).status()).toBe(200);

    const get = await page.request.get('/api/notifications/preferences');
    expect(get.status()).toBe(200);
    const json = (await get.json()) as {
      preferences: Array<{ category: string; pushEnabled: boolean; locked: boolean }>;
    };
    expect(json.preferences.find((p) => p.category === 'TRIP')?.pushEnabled).toBe(false);
    expect(json.preferences.find((p) => p.category === 'SECURITY')).toMatchObject({
      pushEnabled: true,
      locked: true,
    });
  });

  test('customer preferences page shows the matrix and saves changes', async ({ page }) => {
    await registerCustomer(page);
    await page.goto('/en/customer/preferences');

    await expect(page.getByTestId('notification-preferences')).toBeVisible();
    await expect(page.locator('[data-testid^="pref-row-"]')).toHaveCount(7);
    // Only SECURITY is locked for customers; KYC is adjustable
    await expect(page.locator('#pref-SECURITY-email')).toBeDisabled();
    await expect(page.locator('#pref-KYC-email')).toBeEnabled();

    await toggle(page, 'pref-PAYMENT-email');
    await page.getByTestId('pref-save').click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Notification settings saved.' })
    ).toBeVisible();

    await page.reload();
    await expect(page.locator('#pref-PAYMENT-email')).not.toBeChecked();
    await expect(page.locator('#pref-PAYMENT-push')).toBeChecked();
  });

  test('requires sign-in', async ({ request }) => {
    expect((await request.get('/api/notifications/preferences')).status()).toBe(401);
  });
});
