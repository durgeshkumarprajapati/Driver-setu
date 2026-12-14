import { expect, test, type Page } from '@playwright/test';
import { tinyPng } from '../helpers/kyc-files';

/**
 * Private KYC file upload: driver uploads a real (tiny) PNG through the form, previews it, an admin opens it.
 *
 * Needs the app to run with STORAGE_PROVIDER=local-private (the default; writes under .private-uploads/) and in a
 * non-production, non-Vercel environment. Skipped when STORAGE_PROVIDER points elsewhere or the target is not
 * a local server. The admin part needs an admin account (see analytics-settlements.spec.ts):
 *   E2E_ADMIN_ID=<email-or-mobile> E2E_ADMIN_PASSWORD=<pw>
 * Test mobiles: +9199020300(31..99) style, range +919902030031 and up.
 */
const ADMIN_ID = process.env.E2E_ADMIN_ID ?? process.env.SWEEP_ADMIN_ID;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? process.env.SWEEP_ADMIN_PASSWORD;
const baseUrl = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost';
const notLocalStorage =
  (!!process.env.STORAGE_PROVIDER && process.env.STORAGE_PROVIDER !== 'local-private') ||
  !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseUrl);

const mobile = () => `+919902030${String(31 + Math.floor(Math.random() * 960)).padStart(3, '0')}`;
const dateInDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function registerDriver(page: Page) {
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill('Kyc Files Driver');
  await page.locator('#driver-reg-mobile').fill(mobile());
  await page.locator('#driver-reg-password').fill('DriverPass123');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
}

test.describe('KYC private file upload', () => {
  test.skip(
    notLocalStorage,
    'Needs a local server with STORAGE_PROVIDER=local-private (default); skipped for remote targets or other providers.'
  );

  test('driver uploads a PNG, previews it, and the file route is private', async ({
    page,
    browser,
  }) => {
    await registerDriver(page);
    await page.goto('/en/driver/kyc');

    await page.locator('#kyc-number').fill('MH1420200088001');
    await page.locator('#kyc-expiry').fill(dateInDays(400));
    await page.locator('#kyc-file').setInputFiles({
      name: 'licence.png',
      mimeType: 'image/png',
      buffer: Buffer.from(tinyPng()),
    });
    await page.getByRole('button', { name: 'Submit for Review' }).click();
    await expect(page.getByText('KYC document submitted for review.')).toBeVisible();

    const link = page.locator('[data-testid^="kyc-file-link-"]').first();
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('rel', /noopener/);
    const href = await link.getAttribute('href');
    expect(href).toMatch(/^\/api\/driver\/kyc\/documents\/[^/]+\/file$/);

    // The owner can read it back with private, no-store, nosniff headers
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
    expect(res.headers()['cache-control']).toContain('no-store');
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(await res.body()).equals(Buffer.from(tinyPng()))).toBe(true);

    // An anonymous visitor cannot
    const anon = await browser.newContext();
    expect((await anon.request.get(href!)).status()).toBe(401);
    await anon.close();

    // A different driver cannot (404, existence not revealed)
    const otherCtx = await browser.newContext();
    const other = await otherCtx.newPage();
    await registerDriver(other);
    expect((await other.request.get(href!)).status()).toBe(404);
    // and drivers may not use the admin route
    expect((await other.request.get(href!.replace('/driver/', '/admin/'))).status()).toBe(403);
    await otherCtx.close();
  });

  test('an unsupported file type shows an error and nothing is submitted', async ({ page }) => {
    await registerDriver(page);
    await page.goto('/en/driver/kyc');

    await page.locator('#kyc-number').fill('MH1420200088002');
    await page.locator('#kyc-expiry').fill(dateInDays(400));
    await page.locator('#kyc-file').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello'),
    });
    await expect(page.getByTestId('kyc-file-error')).toBeVisible();
    await expect(page.getByTestId('kyc-file-selected')).toHaveCount(0);

    // Server-side: a text file renamed to .png is rejected by its content
    const res = await page.request.post('/api/driver/kyc', {
      multipart: {
        documentType: 'IDENTITY_PROOF',
        documentNumber: 'MH1420200088002',
        file: { name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('<html>hi</html>') },
      },
      headers: { origin: new URL(page.url()).origin },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).error.details.code).toBe('KYC_FILE_TYPE_UNSUPPORTED');
    await expect(page.locator('[data-testid^="kyc-doc-"]')).toHaveCount(0);
  });

  test('admin can open the uploaded document', async ({ page, browser }) => {
    test.skip(!ADMIN_ID || !ADMIN_PASSWORD, 'Set E2E_ADMIN_ID and E2E_ADMIN_PASSWORD to run this.');
    await registerDriver(page);
    await page.goto('/en/driver/kyc');
    await page.locator('#kyc-number').fill('MH1420200088003');
    await page.locator('#kyc-expiry').fill(dateInDays(400));
    await page.locator('#kyc-file').setInputFiles({
      name: 'licence.png',
      mimeType: 'image/png',
      buffer: Buffer.from(tinyPng()),
    });
    await page.getByRole('button', { name: 'Submit for Review' }).click();
    await expect(page.getByText('KYC document submitted for review.')).toBeVisible();
    const href = await page.locator('[data-testid^="kyc-file-link-"]').first().getAttribute('href');
    const docId = /documents\/([^/]+)\/file/.exec(href!)![1]!;

    const adminCtx = await browser.newContext();
    const admin = await adminCtx.newPage();
    await admin.goto('/en/admin/login');
    await admin.locator('#admin-identifier').fill(ADMIN_ID!);
    await admin.locator('#admin-password').fill(ADMIN_PASSWORD!);
    await admin.locator('form button[type=submit]').click();
    await expect(admin).toHaveURL(/\/en\/admin$/);

    await admin.goto('/en/admin/kyc');
    const view = admin.getByTestId(`admin-kyc-view-${docId}`);
    await expect(view).toBeVisible();
    await expect(view).toHaveAttribute('target', '_blank');
    await expect(view).toHaveAttribute('rel', /noopener/);

    const res = await admin.request.get(`/api/admin/kyc/documents/${docId}/file`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
    expect(res.headers()['content-disposition']).toMatch(/^inline; filename="/);
    await adminCtx.close();
  });
});
