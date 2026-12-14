import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.join(process.cwd(), 'test-results', 'visual-qa');

test.describe('Phase 12 Visual QA & Reconciliation RBAC', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test('unauthenticated caller gets 401 on GET /api/admin/operations/reconciliation', async ({
    request,
  }) => {
    const res = await request.get('/api/admin/operations/reconciliation');
    expect(res.status()).toBe(401);
  });

  const desktopRoutes = [
    { name: 'landing-en', url: '/en' },
    { name: 'calculator-en', url: '/en/calculator' },
    { name: 'drivers-en', url: '/en/drivers' },
    { name: 'login-en', url: '/en/login' },
    { name: 'offline-en', url: '/en/offline' },
    { name: 'landing-ur-rtl', url: '/ur' },
  ];

  for (const route of desktopRoutes) {
    test(`desktop 1440x900 visual check: ${route.name}`, async ({ page }) => {
      const consoleErrors: string[] = [];
      const failedRequests: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('response', (res) => {
        if (res.status() >= 500) failedRequests.push(`${res.status()} ${res.url()}`);
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route.url, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow).toBe(false);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${route.name}-desktop.png`),
        fullPage: false,
      });

      expect(consoleErrors).toEqual([]);
      expect(failedRequests).toEqual([]);
    });
  }

  for (const route of [
    { name: 'landing-en', url: '/en' },
    { name: 'calculator-en', url: '/en/calculator' },
    { name: 'login-en', url: '/en/login' },
    { name: 'landing-ur-rtl', url: '/ur' },
  ]) {
    test(`mobile 390x844 visual check: ${route.name}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(route.url, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow).toBe(false);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `${route.name}-mobile.png`),
        fullPage: false,
      });
    });
  }
});
