import { expect, test } from '@playwright/test';

test.describe('Phase 2 Authentication & RBAC E2E', () => {
  test('redirects unauthenticated users from protected portals to login', async ({ page }) => {
    await page.goto('/en/customer');
    await expect(page).toHaveURL(/\/en\/login$/);

    await page.goto('/en/driver');
    await expect(page).toHaveURL(/\/en\/driver\/login$/);

    await page.goto('/en/admin');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);
  });

  test('returns 401 JSON for unauthenticated API requests (no HTML redirect)', async ({
    request,
  }) => {
    const res = await request.get('/api/auth/me');
    expect(res.status()).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  test('registers customer, blocks admin portal & admin API, and logs out', async ({ page }) => {
    const uniqueMobile = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();

    await page.locator('#reg-fullname').fill('E2E Customer');
    await page.locator('#reg-mobile').fill(uniqueMobile);
    await page.locator('#reg-password').fill('E2ePass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/customer$/, { timeout: 15_000 });
    await expect(page.getByText('E2E Customer').first()).toBeVisible();

    // Vertical privilege escalation attempt: customer visiting /en/admin
    await page.goto('/en/admin');
    await expect(page.getByText('Access Restricted')).toBeVisible();

    // API privilege escalation attempt
    const adminApiRes = await page.request.post('/api/admin/users/provision', {
      data: {
        fullName: 'Hacker',
        email: 'hacker@example.com',
        mobileNumber: '+919999999999',
        password: 'Password123',
      },
    });
    expect(adminApiRes.status()).toBe(403);

    // Logout
    await page.goto('/en/customer');
    await page.getByRole('button', { name: 'Sign Out', exact: true }).click();
    await expect(page).toHaveURL(/\/en\/login$/);

    await page.goto('/en/customer');
    await expect(page).toHaveURL(/\/en\/login$/);
  });

  test('renders Urdu RTL authentication screen (/ur/login)', async ({ page }) => {
    await page.goto('/ur/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('سائن ان کریں').first()).toBeVisible();
  });
});
