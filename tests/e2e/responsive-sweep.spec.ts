/**
 * Application-wide responsive / localization / visual sweep.
 *
 * Opt-in (heavy):   SWEEP=1 npx playwright test responsive-sweep --workers=1
 * Optional admin:   SWEEP_ADMIN_ID=<email-or-mobile> SWEEP_ADMIN_PASSWORD=<pw>
 *                   (create one with scripts/bootstrap-super-admin.ts; admin routes are
 *                   reported as SKIPPED when these are not set)
 * Narrow the run:   SWEEP_LOCALES=en,ur  SWEEP_ROLES=public,customer
 *
 * Output: docs/qa/application-wide-audit/<role>/<route>/<locale>-<WxH>.png
 *         docs/qa/application-wide-audit/report-<role>.json
 * The spec records findings and fails at the end of each role if any hard defect
 * (horizontal overflow, off-screen element, 5xx, MISSING_MESSAGE, wrong dir) was found.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import en from '../../messages/en.json';

const OUT = path.join(process.cwd(), 'docs', 'qa', 'application-wide-audit');
const ALL_LOCALES = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'ur', 'kn', 'or', 'ml'];
const LOCALES = (process.env.SWEEP_LOCALES?.split(',') ?? ALL_LOCALES).map((s) => s.trim());
const ROLES = (
  process.env.SWEEP_ROLES?.split(',') ?? ['public', 'customer', 'driver', 'admin']
).map((s) => s.trim());

type Viewport = { name: string; width: number; height: number };
const FULL_MATRIX: Viewport[] = [
  { name: 'mobile-375', width: 375, height: 812 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
];
// extra scenarios (English + Urdu only)
const EXTRA: Viewport[] = [
  { name: 'mobile-landscape', width: 812, height: 375 },
  { name: 'tablet-landscape', width: 1024, height: 768 },
  // 200% browser zoom on a 1440x900 desktop == 720x450 CSS px viewport
  { name: 'zoom200-desktop', width: 720, height: 450 },
];
// non-core locales: smoke-sized matrix to keep the run tractable
const LIGHT_MATRIX: Viewport[] = [FULL_MATRIX[1]!, FULL_MATRIX[4]!];

function viewportsFor(locale: string): Viewport[] {
  return locale === 'en' || locale === 'ur' ? [...FULL_MATRIX, ...EXTRA] : LIGHT_MATRIX;
}

const ROUTES: Record<string, string[]> = {
  public: [
    '',
    '/calculator',
    '/drivers',
    '/login',
    '/forgot-password',
    '/reset-password',
    '/offline',
    '/driver/login',
    '/admin/login',
    '/this-route-does-not-exist', // not-found behaviour
  ],
  customer: [
    '/customer',
    '/customer/onboarding',
    '/customer/book',
    '/customer/bookings',
    '/customer/trips',
    '/customer/vehicles',
    '/customer/locations',
    '/customer/preferences',
    '/customer/notifications',
    '/customer/payments',
  ],
  driver: [
    '/driver',
    '/driver/kyc',
    '/driver/performance',
    '/driver/notifications',
    '/driver/earnings',
    '/driver/payouts',
  ],
  admin: [
    '/admin',
    '/admin/kyc',
    '/admin/pricing',
    '/admin/offers',
    '/admin/disputes',
    '/admin/audit',
    '/admin/roles',
  ],
};

// English UI strings used to flag untranslated text in non-English locales (heuristic).
function collectStrings(node: unknown, out: Set<string>) {
  if (typeof node === 'string') {
    if (node.length >= 6 && /^[A-Za-z][A-Za-z ,.'&-]+$/.test(node)) out.add(node);
  } else if (node && typeof node === 'object') {
    for (const v of Object.values(node)) collectStrings(v, out);
  }
}
const EN_STRINGS = new Set<string>();
collectStrings(en, EN_STRINGS);
const BRAND_ALLOW = new Set(['DriverSetu', 'Google', 'Razorpay', 'Midnight Navy']);

type Finding = {
  role: string;
  route: string;
  locale: string;
  viewport: string;
  severity: 'hard' | 'warn';
  kind: string;
  detail: string;
};

async function inspect(page: Page, locale: string) {
  return page.evaluate(
    ({ locale: loc, enStrings, brand }) => {
      const vw = window.innerWidth;
      const result = {
        docOverflow: document.documentElement.scrollWidth > vw + 1,
        scrollWidth: document.documentElement.scrollWidth,
        dir: document.documentElement.getAttribute('dir'),
        offscreen: [] as string[],
        smallTargets: [] as string[],
        untranslated: [] as string[],
        missingMessage: document.body.innerText.includes('MISSING_MESSAGE'),
        // body has a themed background; transparent means the stylesheet did not load
        unstyled: getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)',
        title: document.title,
      };

      const clipped = (el: Element) => {
        let p = el.parentElement;
        while (p && p !== document.body) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
          p = p.parentElement;
        }
        return false;
      };
      const label = (el: Element) =>
        `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${
          typeof el.className === 'string' && el.className
            ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.')
            : ''
        }`;

      const all = Array.from(document.body.querySelectorAll('*'));
      for (const el of all) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden' || st.display === 'none') continue;
        if ((r.right > vw + 1 || r.left < -1) && !clipped(el) && st.position !== 'fixed') {
          if (result.offscreen.length < 6) result.offscreen.push(label(el));
        }
      }
      if (vw <= 820) {
        for (const el of Array.from(
          document.querySelectorAll('a[href], button, input, select, textarea, [role=button]')
        )) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.height < 32 || r.width < 32) {
            if (result.smallTargets.length < 6)
              result.smallTargets.push(
                `${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`
              );
          }
        }
      }
      if (loc !== 'en') {
        const set = new Set(enStrings as string[]);
        const allow = new Set(brand as string[]);
        for (const el of Array.from(document.querySelectorAll('h1,h2,h3,button,a,label,th'))) {
          const t = (el.textContent ?? '').trim();
          if (set.has(t) && !allow.has(t) && result.untranslated.length < 8)
            result.untranslated.push(t);
        }
      }
      return result;
    },
    { locale, enStrings: Array.from(EN_STRINGS), brand: Array.from(BRAND_ALLOW) }
  );
}

function slug(route: string) {
  return route === '' ? 'home' : route.replace(/^\//, '').replace(/\//g, '_');
}

async function sweepRoutes(page: Page, role: string, routes: string[], findings: Finding[]) {
  const consoleErrors: string[] = [];
  const bad5xx: string[] = [];
  const failedReqs: string[] = [];
  page.on('requestfailed', (r) => {
    const err = r.failure()?.errorText ?? '';
    if (!/ERR_ABORTED/.test(err)) failedReqs.push(`${err} ${r.url()}`);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 500) bad5xx.push(`${r.status()} ${r.url()}`);
  });

  for (const locale of LOCALES) {
    for (const vp of viewportsFor(locale)) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of routes) {
        consoleErrors.length = 0;
        bad5xx.length = 0;
        failedReqs.length = 0;
        const url = `/${locale}${route}`;
        const add = (severity: Finding['severity'], kind: string, detail: string) =>
          findings.push({ role, route, locale, viewport: vp.name, severity, kind, detail });

        try {
          const resp = await page.goto(url, { waitUntil: 'load' });
          await page.waitForTimeout(350);
          const finalPath = new URL(page.url()).pathname;
          if (finalPath !== url) add('warn', 'redirected', `-> ${finalPath}`);
          if (route.includes('does-not-exist') && resp && resp.status() !== 404)
            add('hard', 'not-found-status', `status ${resp.status()}`);

          const info = await inspect(page, locale);
          if (info.docOverflow)
            add('hard', 'horizontal-overflow', `scrollWidth ${info.scrollWidth} > ${vp.width}`);
          if (info.offscreen.length) add('hard', 'element-offscreen', info.offscreen.join(' | '));
          if (info.missingMessage) add('hard', 'missing-translation', 'MISSING_MESSAGE visible');
          const wantDir = locale === 'ur' ? 'rtl' : 'ltr';
          if (info.dir !== wantDir)
            add('hard', 'wrong-dir', `dir=${info.dir}, expected ${wantDir}`);
          if (info.smallTargets.length)
            add('warn', 'small-touch-target', info.smallTargets.join(' | '));
          if (info.untranslated.length)
            add('warn', 'possibly-untranslated', info.untranslated.join(' | '));
          if (bad5xx.length) add('hard', 'http-5xx', bad5xx.join(' | '));
          // INVALID-RUN markers: layout findings on this page are not trustworthy
          if (info.unstyled) add('hard', 'invalid-run-unstyled', 'stylesheet did not apply');
          if (failedReqs.length)
            add(
              'hard',
              'invalid-run-request-failed',
              failedReqs.slice(0, 3).join(' | ').slice(0, 300)
            );
          const errs = consoleErrors.filter(
            (e) =>
              !/favicon|Failed to load resource: the server responded with a status of 40[134]/.test(
                e
              )
          );
          if (errs.length) add('warn', 'console-error', errs.slice(0, 2).join(' | ').slice(0, 300));

          const dir = path.join(OUT, role, slug(route));
          fs.mkdirSync(dir, { recursive: true });
          await page.screenshot({
            path: path.join(dir, `${locale}-${vp.width}x${vp.height}-${vp.name}.png`),
            fullPage: true,
          });
        } catch (e) {
          add('hard', 'navigation-error', String(e).slice(0, 300));
        }
      }
    }
  }
}

// Open the mobile navigation (if any) once per role, to capture the drawer/menu state.
async function captureMobileNav(page: Page, role: string, entry: string, findings: Finding[]) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en${entry}`, { waitUntil: 'load' });
  const toggle = page.getByRole('button', { name: /menu|navigation|open/i }).first();
  const dir = path.join(OUT, role, '_mobile-nav');
  fs.mkdirSync(dir, { recursive: true });
  if (await toggle.count()) {
    await toggle.click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(dir, 'en-390x844-open.png'), fullPage: false });
  } else {
    findings.push({
      role,
      route: entry,
      locale: 'en',
      viewport: 'mobile-390',
      severity: 'warn',
      kind: 'no-mobile-menu-toggle',
      detail: 'no button matching /menu|navigation|open/ found',
    });
  }
}

function writeReport(role: string, findings: Finding[]) {
  fs.mkdirSync(OUT, { recursive: true });
  const hard = findings.filter((f) => f.severity === 'hard');
  fs.writeFileSync(
    path.join(OUT, `report-${role}.json`),
    JSON.stringify(
      {
        role,
        generatedAt: new Date().toISOString(),
        hard: hard.length,
        warn: findings.length - hard.length,
        findings,
      },
      null,
      2
    )
  );
  return hard;
}

test.describe('application-wide sweep', () => {
  test.skip(!process.env.SWEEP, 'Set SWEEP=1 to run the heavy application-wide sweep');
  test.describe.configure({ mode: 'default' });

  test('public routes', async ({ page }) => {
    test.skip(!ROLES.includes('public'));
    test.setTimeout(60 * 60_000);
    const findings: Finding[] = [];
    await sweepRoutes(page, 'public', ROUTES.public!, findings);
    await captureMobileNav(page, 'public', '', findings);
    expect(writeReport('public', findings), 'hard defects: see report-public.json').toEqual([]);
  });

  test('customer routes', async ({ page }) => {
    test.skip(!ROLES.includes('customer'));
    test.setTimeout(60 * 60_000);
    const mobile = `+9193${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#reg-fullname').fill('Sweep Customer');
    await page.locator('#reg-mobile').fill(mobile);
    await page.locator('#reg-password').fill('CustomerPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/customer$/);

    const findings: Finding[] = [];
    await sweepRoutes(page, 'customer', ROUTES.customer!, findings);
    await captureMobileNav(page, 'customer', '/customer', findings);
    expect(writeReport('customer', findings), 'hard defects: see report-customer.json').toEqual([]);
  });

  test('driver routes', async ({ page }) => {
    test.skip(!ROLES.includes('driver'));
    test.setTimeout(60 * 60_000);
    const mobile = `+9191${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto('/en/driver/login');
    await page.getByRole('button', { name: 'Create Account' }).first().click();
    await page.locator('#driver-reg-name').fill('Sweep Driver');
    await page.locator('#driver-reg-mobile').fill(mobile);
    await page.locator('#driver-reg-password').fill('DriverPass123');
    await page.locator('#reg-terms').check();
    await page.getByRole('button', { name: 'Create Account' }).last().click();
    await expect(page).toHaveURL(/\/en\/driver$/);

    const findings: Finding[] = [];
    await sweepRoutes(page, 'driver', ROUTES.driver!, findings);
    await captureMobileNav(page, 'driver', '/driver', findings);
    expect(writeReport('driver', findings), 'hard defects: see report-driver.json').toEqual([]);
  });

  test('admin routes', async ({ page }) => {
    test.skip(!ROLES.includes('admin'));
    test.skip(
      !process.env.SWEEP_ADMIN_ID || !process.env.SWEEP_ADMIN_PASSWORD,
      'SKIPPED: set SWEEP_ADMIN_ID and SWEEP_ADMIN_PASSWORD to sweep admin routes'
    );
    test.setTimeout(60 * 60_000);
    await page.goto('/en/admin/login');
    await page.locator('#admin-identifier').fill(process.env.SWEEP_ADMIN_ID!);
    await page.locator('#admin-password').fill(process.env.SWEEP_ADMIN_PASSWORD!);
    await page.locator('form button[type=submit]').click();
    await expect(page).toHaveURL(/\/en\/admin$/);

    const findings: Finding[] = [];
    await sweepRoutes(page, 'admin', ROUTES.admin!, findings);
    await captureMobileNav(page, 'admin', '/admin', findings);
    expect(writeReport('admin', findings), 'hard defects: see report-admin.json').toEqual([]);
  });
});
