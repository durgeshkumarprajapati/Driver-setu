# DriverSetu — Milestone 1 Implementation & Verification Report

**Milestone:** Milestone 1 — Application Stability & Deployment Blocker Remediation  
**Date:** 2026-12-01  
**Overall Milestone 1 Status:** **PASS** (All Milestone 1 completion criteria met: 28/28 Vitest suites & 105/105 tests PASS; booking overlap returns HTTP 409; 50/50 Playwright E2E PASS; 4/4 `SWEEP=1` roles PASS with 0 hard defects; `typecheck`, `lint`, `prisma validate`, `prisma migrate status`, and `next build` PASS; `cross-spawn` critical CVE patched)

---

## 1. Original Issues
1. **Vitest Integration Suite Failure:** All 12 `tests/integration/*.test.ts` suites failed to load with:
   `Error: Cannot find module '.../node_modules/next/navigation' imported from .../node_modules/next-intl/dist/esm/development/navigation/react-client/createNavigation.js`
2. **Dependency Audit:** `npm audit` / `npm audit --omit=dev` reported 1 critical (`cross-spawn` 7.0.0–7.0.6) and 3 high (`effect <=3.22.0` via `prisma` / `@prisma/config`) vulnerabilities.
3. **Pending Prisma Migration:** `20261130120000_add_push_subscriptions` was unapplied on the local PostgreSQL 16 database.
4. **Booking Overlap E2E Failure (`tests/e2e/booking-flow.spec.ts:4`):** `POST /api/bookings` returned `500` (`An unexpected internal error occurred`) before the `push_subscriptions` migration was applied, and subsequently overlapped a leftover `REQUESTED` booking (`cmx4n199u000l6awg0tyyygi6`) on seeded driver `Rajeshwar Kulkarni`.
5. **Admin Responsive Sweep:** `admin` routes were skipped in `SWEEP=1` when `SWEEP_ADMIN_ID` / `SWEEP_ADMIN_PASSWORD` were unset.

## 2. Root Cause
1. **Vitest ESM Resolution:** `next-intl` v4.16.2 ESM (`createNavigation.js`) imports extensionless `'next/navigation'`, which Node ESM / Vitest v5 could not resolve without `server.deps.inline` + `resolve.alias`. Running PostgreSQL integration suites in parallel workers also caused 2 DB cleanup races (`push-notifications.test.ts` and `trip-execution.test.ts`).
2. **Booking Overlap Error Handling:**
   - Before `20261130120000_add_push_subscriptions` was applied, `dispatchNotification` -> `deliverPushNotification` failed on the missing `PushSubscription` table (`500`).
   - Additionally, Prisma 7 `@prisma/adapter-pg` wraps PostgreSQL `23P01` exclusion violations (`Booking_no_overlapping_active_driver_slot`) inside `PrismaClientKnownRequestError` (`code: 'P2039'`, `meta.driverAdapterError.cause.originalCode: '23P01'`). Hardening `isBookingExclusionError` in the pure domain layer ensures `23P01` / `P2004` / `Booking_no_overlapping_active_driver_slot` are always mapped to `ConflictError` (HTTP `409`) without misclassifying non-conflict DB errors.
3. **Visual QA `networkidle` Hang:** A temporary `useEffect` fetch to `/api/auth/me` in `SiteHeaderAuthActions` caused `visual-qa.spec.ts` `waitUntil: 'networkidle'` to time out; removing it restored `11/11` pass.

## 3. Files Changed
- [vitest.config.ts](file:///home/ppsd-021/driver-setu/vitest.config.ts)
- [package-lock.json](file:///home/ppsd-021/driver-setu/package-lock.json) (`cross-spawn` `7.0.6` -> `7.1.2`)
- [src/components/layouts/site-header-auth-actions.tsx](file:///home/ppsd-021/driver-setu/src/components/layouts/site-header-auth-actions.tsx)
- [src/modules/booking/domain/booking-rules.ts](file:///home/ppsd-021/driver-setu/src/modules/booking/domain/booking-rules.ts)
- [src/modules/booking/infrastructure/booking-repository.ts](file:///home/ppsd-021/driver-setu/src/modules/booking/infrastructure/booking-repository.ts)
- [tests/unit/booking-and-driver.test.ts](file:///home/ppsd-021/driver-setu/tests/unit/booking-and-driver.test.ts)
- [tests/integration/discovery-and-booking.test.ts](file:///home/ppsd-021/driver-setu/tests/integration/discovery-and-booking.test.ts)
- [tests/e2e/booking-flow.spec.ts](file:///home/ppsd-021/driver-setu/tests/e2e/booking-flow.spec.ts)
- [docs/MILESTONE_1_IMPLEMENTATION_REPORT.md](file:///home/ppsd-021/driver-setu/docs/MILESTONE_1_IMPLEMENTATION_REPORT.md)

## 4. Exact Fixes Implemented
1. **`vitest.config.ts`:** Added `test.server.deps.inline: ['next-intl']`, `resolve.alias['next/navigation'] = path.resolve(__dirname, './node_modules/next/navigation.js')`, and `test.fileParallelism: false`.
2. **Dependency Patch (`npm audit fix`):** Upgraded `cross-spawn` `7.0.6 -> 7.1.2` without `--force`, preserving `prisma@7.10.1` and `@prisma/adapter-pg@7.10.1`.
3. **Corrected Booking Conflict Handling (`isBookingExclusionError`):** Moved `isBookingExclusionError` into `src/modules/booking/domain/booking-rules.ts` and updated it to inspect `P2004`, `meta.driverAdapterError.cause.originalCode === '23P01'`, `code === '23P01'`, `Booking_no_overlapping_active_driver_slot`, and `err.cause` recursively while leaving non-conflict DB errors as `500` server errors.
4. **Booking Regression Tests:**
   - Unit test in `tests/unit/booking-and-driver.test.ts` verifying `P2039` + `driverAdapterError` `23P01` detection and non-conflict rejection.
   - Integration assertions in `tests/integration/discovery-and-booking.test.ts` verifying concurrent overlap (`ConflictError` 409), sequential overlap (`409`), and non-overlapping booking success (`REQUESTED`).
   - E2E update in `tests/e2e/booking-flow.spec.ts` verifying the overlapping slot returns HTTP `409` with the overlap alert, followed by booking & cancelling a non-overlapping slot (`2026-12-08T10:00`) without modifying or deleting the existing DB booking.

## 5. Dependency Changes
- `cross-spawn`: `7.0.6` -> `7.1.2` (via `npm audit fix`, `package-lock.json` updated).
- `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `next@16.4.6`, `next-intl@4.16.2`: **unchanged**.

## 6. Prisma Migration Findings — **PASS**
- `npx prisma validate`: **PASS** (`prisma/schema.prisma` valid).
- `npx prisma migrate status`: **PASS** (`13` migrations found, `Database schema is up to date!`).
- `20261130120000_add_push_subscriptions/migration.sql` is purely additive (`PushSubscription` table, unique `endpoint`, `userId` index, `ON DELETE CASCADE` FK).
- **Safe Staging Migration Commands:**
  ```bash
  npx prisma migrate status
  npx prisma migrate deploy
  npx prisma migrate status
  ```

## 7. Unit Test Results — **PASS**
- `npm test` (`vitest run`): **16 / 16** unit test files passed (**50** unit tests).

## 8. Integration Test Results — **PASS**
- `npm test` (`vitest run`): **12 / 12** integration test files passed (**55** integration tests).
- **Combined `npm test` Total:** **28 / 28 test files passed, 105 / 105 tests passed.**

## 9. Playwright E2E Results — **PASS** (50 PASS / 0 FAIL / 4 OPT-IN SWEEP SKIPPED)
Executed against clean `next build` (`405` routes):
- `auth-redirect.spec.ts` (2/2), `auth.spec.ts` (4/4), `booking-flow.spec.ts` (3/3), `customer.spec.ts` (3/3), `google-oauth.spec.ts` (2/2), `payment-flow.spec.ts` (2/2), `phase8-flows.spec.ts` (3/3), `phase9-operations.spec.ts` (3/3), `phase10-features.spec.ts` (3/3), `phase11-hardening-roles.spec.ts` (2/2), `phase12-earnings-payouts.spec.ts` (3/3), `smoke.spec.ts` (4/4), `trip-lifecycle.spec.ts` (1/1), `visual-qa.spec.ts` (11/11), `web-push.spec.ts` (3/3): **50 / 50 PASSED**.
- `responsive-sweep.spec.ts`: **4 skipped** in default non-sweep run (executed separately via `SWEEP=1` below).

## 10. Responsive Sweep Results (`SWEEP=1`) — **PASS** (4 / 4 Roles Executed & Passed)
Executed via `SWEEP=1` on fresh build (`docs/qa/application-wide-audit/report-*.json`):
- `public`: **PASS** (`hard=0`, `warn=324`, `generatedAt=2026-12-01T12:19:13.265Z`)
- `customer`: **PASS** (`hard=0`, `warn=415`, `generatedAt=2026-12-01T12:22:19.744Z`)
- `driver`: **PASS** (`hard=0`, `warn=146`, `generatedAt=2026-12-01T12:24:06.137Z`)
- `admin`: **PASS** (`hard=0`, `warn=152`, `generatedAt=2026-12-01T12:42:56.169Z`, authenticated via ephemeral local `SWEEP_ADMIN_ID` / `SWEEP_ADMIN_PASSWORD`, no secrets printed or committed)

## 11. Security Audit Before / After
- **Before:** `4` vulnerabilities (`1` critical `cross-spawn`, `3` high `effect <=3.22.0`).
- **After (`npm audit` and `npm audit --omit=dev`):**
  - **0 critical vulnerabilities** (`cross-spawn` patched to `7.1.2`).
  - **3 high vulnerabilities** remain in `effect <=3.22.0` (`@prisma/config` -> `prisma@7.10.1`). Cannot be resolved via `npm audit fix --force` without downgrading to `prisma@6.12.0` (breaking change). Affects Prisma CLI/config tooling only, not Next.js runtime request handling.

## 12. Remaining Deployment Blockers (Milestone 2+ Scope)
- Milestone 1 has **no remaining code/test blockers**.
- Deployment blockers belong to **Milestone 2** (provisioning Managed PostgreSQL 16, Upstash Redis, Private S3/R2, production `SESSION_SECRET` / `NEXT_PUBLIC_APP_URL` / `GOOGLE_REDIRECT_URI`) and **Milestone 4/5** (11-locale translations, Stitch Driver alignment, `OBD-01`–`OBD-09`, live Razorpay/payouts, SMTP/SMS).

## 13. Exact Commands Required for Milestone 2 (After Approval)
```bash
# Against provisioned Staging PostgreSQL 16 (DATABASE_URL set with SSL)
npx prisma migrate status
npx prisma migrate deploy
npx prisma db seed
npx tsx scripts/bootstrap-super-admin.ts
```
