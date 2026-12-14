import { expect, test } from '@playwright/test';

test.describe('Phase 11 Security Hardening & Admin Roles E2E', () => {
  test('enforces CSP headers, no-store on auth/admin APIs, and CSRF origin checks', async ({
    request,
    page,
  }) => {
    const homeRes = await page.goto('/en');
    expect(homeRes?.headers()['content-security-policy']).toContain("default-src 'self'");
    expect(homeRes?.headers()['x-frame-options']).toBe('DENY');

    const meRes = await request.get('/api/auth/me');
    expect(meRes.status()).toBe(401);
    expect(meRes.headers()['cache-control']).toContain('no-store');

    const usersRes = await request.get('/api/admin/users');
    expect(usersRes.status()).toBe(401);
    expect(usersRes.headers()['cache-control']).toContain('no-store');

    // Cross-origin CSRF rejection
    const csrfRes = await request.post('/api/auth/login/password', {
      headers: { origin: 'https://attacker.example' },
      data: { identifier: 'test@example.com', password: 'Password123' },
    });
    expect(csrfRes.status()).toBe(403);

    await page.goto('/en/admin/roles');
    await expect(page).toHaveURL(/\/en\/admin\/login$/);
  });

  test('enforces RBAC on /api/admin/users and signed KYC upload/download URL endpoints', async ({
    page,
  }) => {
    const mobile = `+9190${Math.floor(10000000 + Math.random() * 89999999)}`;

    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Phase11 Driver');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('DriverPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();

    await expect(page).toHaveURL(/\/en\/driver$/);

    // Driver cannot access admin users or admin KYC download URL
    expect((await page.request.get('/api/admin/users')).status()).toBe(403);
    expect((await page.request.get('/api/admin/kyc/fake-doc-id/url')).status()).toBe(403);

    // Driver can request a short-lived signed upload URL
    const uploadUrlRes = await page.request.post('/api/driver/kyc/upload-url', {
      data: {
        documentType: 'DRIVING_LICENSE',
        mimeType: 'application/pdf',
        sizeBytes: 250_000,
        fileExtension: 'pdf',
      },
    });
    expect(uploadUrlRes.status()).toBe(200);
    const json = (await uploadUrlRes.json()) as {
      storageKey: string;
      uploadUrl: string;
      expiresInSeconds: number;
    };
    expect(json.storageKey).toContain('private/driving_license/');
    expect(json.expiresInSeconds).toBe(120);
  });
});
