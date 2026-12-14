# DriverSetu — Testing & QA Readiness Report

**Audit Date:** 2026-12-01  

---

## 1. Automated Verification Results (Actual Current Run)

| Check | Command | Result | Exact Counts / Notes |
|---|---|---|---|
| **TypeScript** | `npm run typecheck` (`tsc --noEmit`) | **PASS** | 0 errors |
| **ESLint** | `npm run lint` (`eslint .`) | **PASS** | 0 errors |
| **Prisma Schema** | `npx prisma validate` | **PASS** | Schema valid |
| **Production Build** | `npm run build` (`next build`) | **PASS** | 405 generated static/dynamic routes (includes `/api/push/*`) |
| **Unit Tests** | `npm test` (`vitest run`) | **PASS (Unit)** | **16 / 16** unit files, **72 / 72** tests passed |
| **Integration Tests** | `npm test` (`vitest run`) | **FAIL (Blocked)** | **12 / 12** suites failed to load (`Cannot find module '.../node_modules/next/navigation'` imported by `next-intl`) |
| **Playwright E2E (Full Run)** | `npx playwright test` (pre-rebuild) | **45 PASS / 5 FAIL / 4 SKIP** | 5 failures were stale `.next` build (`auth-redirect` 2, `web-push` 3); 4 skipped are opt-in `SWEEP=1` |
| **Playwright E2E (Fresh Build Re-run)** | `npx playwright test tests/e2e/auth-redirect.spec.ts tests/e2e/web-push.spec.ts` | **PASS** | **5 / 5** passed against fresh `.next` build |
| **Playwright Smoke & Visual QA** | `npx playwright test tests/e2e/smoke.spec.ts tests/e2e/visual-qa.spec.ts` | **PASS** | **15 / 15** passed |
| **Dependency Audit** | `npm audit --omit=dev` | **4 VULNERABILITIES** | 1 critical (`cross-spawn` 7.0.0–7.0.6, fixable via `npm audit fix`), 3 high (`effect <=3.22.0` ReDoS via `prisma` / `@prisma/config`) |

## 2. Responsive & Browser Sweep Status
- Last full `SWEEP=1` run (`docs/qa/application-wide-audit/report-*.json`, **2026-11-27**):
  - `public`: `hard=0`, `warn=324`
  - `customer`: `hard=0`, `warn=320`
  - `driver`: `hard=0`, `warn=146`
  - `admin`: `hard=0`, `warn=152`
- **Status:** **IMPLEMENTED BUT NOT FULLY VERIFIED** — `SWEEP=1` has not been re-run since the 2026-11-30 Customer Dashboard rework, AdminShell rebuild, and Web Push UI additions, and 942 mobile touch-target warnings remain.

## 3. Root Cause of Vitest Integration Failure
- `vitest.config.ts` uses `environment: 'node'` and `@vitejs/plugin-react` without resolving extensionless `next/navigation` ESM imports from `next-intl/dist/esm/development/navigation/react-client/createNavigation.js`.
- **Smallest Correct Fix (Milestone 1):** Add `resolve.alias` or `test.server.deps.inline` / Next.js ESM resolution in `vitest.config.ts` so `next/navigation` resolves to `next/navigation.js`, then verify all 28 Vitest suites (16 unit + 12 integration) execute against PostgreSQL 16.
