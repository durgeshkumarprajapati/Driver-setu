import 'dotenv/config';
import { expect, test, type Page } from '@playwright/test';

const ADMIN_MOBILE = '+919901010090';
const ADMIN_PASSWORD = 'SupportAdmin12345';

async function registerCustomer(page: Page, name = 'Support Customer') {
  const mobile = `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#reg-fullname').fill(name);
  await page.locator('#reg-mobile').fill(mobile);
  await page.locator('#reg-password').fill('SupportPass12345');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
  return mobile;
}

async function registerDriver(page: Page, name = 'Support Driver') {
  const mobile = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
  await page.goto('/en/driver/login');
  await page.getByRole('button', { name: 'Create Account' }).first().click();
  await page.locator('#driver-reg-name').fill(name);
  await page.locator('#driver-reg-mobile').fill(mobile);
  await page.locator('#driver-reg-password').fill('SupportPass12345');
  await page.locator('#reg-terms').check();
  await page.getByRole('button', { name: 'Create Account' }).last().click();
  await expect(page).toHaveURL(/\/en\/driver$/, { timeout: 15_000 });
  return mobile;
}

async function createTicket(page: Page, base: string, subject: string, message: string) {
  await page.goto(`/en/${base}/support`);
  await page.getByRole('link', { name: 'New ticket' }).first().click();
  await expect(page).toHaveURL(new RegExp(`/en/${base}/support/new$`));
  await page.getByLabel('Category').selectOption('APP_ISSUE');
  await page.getByLabel('Subject').fill(subject);
  await page.getByLabel('Describe the issue').fill(message);
  await page.getByRole('button', { name: 'Submit ticket' }).click();
  await expect(page).toHaveURL(new RegExp(`/en/${base}/support/[a-z0-9]+$`), { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1, name: subject })).toBeVisible();
}

test.describe('Support tickets', () => {
  test('signed-out visitors are redirected; admin API rejects anonymous calls', async ({
    page,
    request,
  }) => {
    await page.goto('/en/customer/support');
    await expect(page).toHaveURL(/\/en\/login/);
    expect((await request.get('/api/support/tickets')).status()).toBe(401);
    expect((await request.get('/api/admin/support/tickets')).status()).toBe(401);
  });

  test('customer creates a ticket, sees it in the list and the thread, replies and closes it', async ({
    page,
  }) => {
    await registerCustomer(page);
    await page.goto('/en/customer/support');
    await expect(page.getByRole('heading', { level: 1, name: 'My support tickets' })).toBeVisible();
    await expect(page.getByText('No tickets yet')).toBeVisible();

    const subject = `Cannot see my receipt ${Date.now()}`;
    await createTicket(page, 'customer', subject, 'The receipt <b>page</b> is blank.');
    // Message is rendered as text, not HTML
    await expect(page.getByText('The receipt <b>page</b> is blank.')).toBeVisible();
    await expect(page.getByText('You', { exact: false }).first()).toBeVisible();

    await page.getByLabel('Your reply').fill('Any update please?');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByText('Any update please?')).toBeVisible();

    await page.goto('/en/customer/support');
    await expect(page.getByText(subject)).toBeVisible();
    await expect(page.getByText(/ST-\d{4}-[A-Z0-9]{5}/).first()).toBeVisible();

    await page.getByText(subject).click();
    await page.getByRole('button', { name: 'Close ticket' }).click();
    await expect(page.getByText(/This ticket is closed/)).toBeVisible();
    await page.goto('/en/customer/support?group=closed');
    await expect(page.getByText(subject)).toBeVisible();
  });

  test('driver creates a ticket and sees it in the list and the thread', async ({ page }) => {
    await registerDriver(page);
    const subject = `Payout question ${Date.now()}`;
    await createTicket(page, 'driver', subject, 'Where is my payout?');
    await expect(page.getByText('Where is my payout?')).toBeVisible();
    await page.goto('/en/driver/support');
    await expect(page.getByText(subject)).toBeVisible();
    // Customers cannot open driver support pages with a driver ticket id (separate portal)
    expect((await page.request.get('/api/admin/support/tickets')).status()).toBe(403);
  });

  test('customer cannot read another customer ticket, and the help center links to support', async ({
    page,
    browser,
  }) => {
    await registerCustomer(page, 'Owner Customer');
    const subject = `Owner ticket ${Date.now()}`;
    await createTicket(page, 'customer', subject, 'Private message.');
    const ticketId = page.url().split('/').pop()!;

    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await registerCustomer(otherPage, 'Other Customer');
    const res = await otherPage.request.get(`/api/support/tickets/${ticketId}`);
    expect(res.status()).toBe(404);
    await otherPage.goto('/en/customer/help');
    await otherPage.getByRole('link', { name: 'Contact support / My tickets' }).click();
    await expect(otherPage).toHaveURL(/\/en\/customer\/support$/);
    await other.close();
  });

  test('admin replies and the customer sees the reply; internal notes stay hidden', async ({
    page,
    browser,
  }) => {
    // Database calls go through a child process, so allow more than the 30s default.
    test.setTimeout(120_000);
    // Provision an admin straight in the database (no public admin sign-up exists).
    let cleanup: (() => Promise<void>) | null = null;
    try {
      const { prisma } = await import('./helpers/db');
      const { hashed } = await import('./helpers/db');
      await prisma.user.deleteMany({ where: { normalizedMobile: ADMIN_MOBILE } });
      await prisma.user.create({
        data: {
          fullName: 'Support E2E Admin',
          normalizedMobile: ADMIN_MOBILE,
          passwordHash: hashed(ADMIN_PASSWORD) as unknown as string,
          status: 'ACTIVE',
          roleAssignments: { create: { role: 'ADMIN' } },
          adminProfile: { create: { department: 'Support', isSuperAdmin: false } },
        },
      });
      cleanup = async () => {
        const u = await prisma.user.findUnique({ where: { normalizedMobile: ADMIN_MOBILE } });
        if (u) {
          await prisma.adminAuditLog.deleteMany({ where: { adminUserId: u.id } });
          await prisma.user.delete({ where: { id: u.id } });
        }
      };
    } catch (err) {
      test.skip(true, `Cannot provision admin via database: ${String(err)}`);
    }

    try {
      const customerMobile = await registerCustomer(page, 'Reply Customer');
      const subject = `Admin reply flow ${Date.now()}`;
      await createTicket(page, 'customer', subject, 'Please help me.');
      const threadUrl = page.url();

      const adminCtx = await browser.newContext();
      const admin = await adminCtx.newPage();
      await admin.goto('/en/admin/login');
      await admin.locator('#admin-identifier').fill(ADMIN_MOBILE);
      await admin.locator('#admin-password').fill(ADMIN_PASSWORD);
      await admin.getByRole('button', { name: /sign in|log in|login/i }).click();
      await expect(admin).toHaveURL(/\/en\/admin$/, { timeout: 15_000 });

      await admin.goto('/en/admin/support');
      await admin.getByLabel('Search by ticket ref, name or mobile').fill(customerMobile);
      await admin.getByRole('button', { name: 'Apply filters' }).click();
      await admin.getByText(subject).click();
      await expect(admin.getByRole('heading', { level: 1, name: subject })).toBeVisible();
      await expect(admin.getByText(customerMobile)).toBeVisible();

      await admin.getByLabel('Internal note', { exact: true }).fill('SECRET internal remark');
      await admin.getByRole('button', { name: 'Add note' }).click();
      await expect(admin.getByText('SECRET internal remark')).toBeVisible();

      await admin.getByLabel('Reply to user').fill('Hello, we are on it.');
      await admin.getByRole('button', { name: 'Send reply' }).click();
      await expect(admin.getByText('Hello, we are on it.')).toBeVisible();

      // The reply is saved before the admin page refreshes, but allow for slow environments:
      // reload the requester's thread until it shows.
      await expect(async () => {
        await page.goto(threadUrl);
        await expect(page.getByText('Hello, we are on it.')).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 25_000 });
      await expect(page.getByText('DriverSetu Support').first()).toBeVisible();
      await expect(page.getByText('SECRET internal remark')).toHaveCount(0);
      await expect(page.getByText('Waiting for you').first()).toBeVisible();
      await adminCtx.close();
    } finally {
      await cleanup?.();
    }
  });
});
