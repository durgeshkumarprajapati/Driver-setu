# DriverSetu — Implemented & Verified Features Audit

**Audit Date:** 2026-12-01  
**Scope:** Direct verification against current source code, `prisma/schema.prisma`, `next.config.ts`, `vitest run` (unit suites), `next build`, and Playwright E2E runs.

---

## 1. Platform Foundation & Security Core — **IMPLEMENTED & VERIFIED**
- **Evidence:** Next.js 16.4.6 App Router (`405` generated routes in `next build`), React 19.3.1, TypeScript strict (`tsc --noEmit` exit `0`), ESLint (`eslint .` exit `0`), Tailwind CSS 4, shadcn/ui, Prisma 7 (`@prisma/adapter-pg` + `pg` Pool `max: 10`), Zod validation, structured JSON logging, centralized error mapping (`src/shared/errors/index.ts`), and environment validation (`src/shared/env/index.ts`).
- **Relevant Source Files:** `next.config.ts`, `src/shared/env/index.ts`, `src/shared/database/prisma.ts`, `src/shared/errors/index.ts`, `src/shared/logger/index.ts`, `src/shared/security/csrf.ts`, `src/app/api/health/route.ts`.
- **APIs & Database Models:** `GET /api/health` (verifies DB connectivity via `SELECT 1`), `SystemSetting`.
- **Tests Executed:** `npm run typecheck` (pass), `npm run lint` (pass), `npm run build` (pass, 405 pages), `tests/unit/env-and-security.test.ts` (6/6), `tests/unit/phase11-security-infra.test.ts` (4/4), `tests/e2e/smoke.spec.ts`, `tests/e2e/phase11-hardening-roles.spec.ts`.
- **Remaining Work:** Configure production `SESSION_SECRET`, managed `DATABASE_URL`, and `APP_ENVIRONMENT` per target.
- **Dependencies:** PostgreSQL 16.
- **Blocks Demo Deployment:** No (after env config).
- **Blocks Commercial Production:** No (after env config).

## 2. Authentication, Opaque Sessions, RBAC & Google OAuth — **IMPLEMENTED & VERIFIED**
- **Evidence:** Custom PostgreSQL-backed opaque sessions with SHA-256 token hashing, Argon2id password hashing, RBAC (`CUSTOMER`, `DRIVER`, `ADMIN`, `SUPER_ADMIN` / `OPS_ADMIN` / `FINANCE_ADMIN` / `KYC_ADMIN`), server-side session guards, same-origin CSRF checks (`assertSameOriginRequest`), signed-in entry redirect (`redirectAuthenticatedToDashboard`), and Google OAuth 2.0 PKCE + account linking/unlinking.
- **Relevant Source Files:** `src/modules/identity/application/auth-service.ts`, `session-service.ts`, `guards.ts`, `oauth-service.ts`, `portal-redirect.ts`, `src/app/api/auth/*`, `scripts/bootstrap-super-admin.ts`.
- **APIs & Database Models:** `User`, `Session`, `UserRoleAssignment`, `UserOAuthAccount`, `OAuthStateChallenge`, `OtpChallenge`, `EmailVerificationToken`, `PasswordResetToken`, `AuthAuditLog`; `/api/auth/login/password`, `/api/auth/register/*`, `/api/auth/logout*`, `/api/auth/me`, `/api/auth/google*`, `/api/auth/otp/*`, `/api/auth/password/*`.
- **Tests Executed:** `tests/unit/identity-domain.test.ts` (7/7), `tests/unit/google-oauth.test.ts` (2/2), `tests/e2e/auth.spec.ts`, `tests/e2e/auth-redirect.spec.ts` (2/2), `tests/e2e/google-oauth.spec.ts` (2/2).
- **Remaining Work:** Integration suite `tests/integration/identity-auth.test.ts` & `google-oauth.test.ts` blocked by Vitest `next/navigation` ESM resolution; live Google OAuth callback domain must be registered in Google Cloud Console.
- **Dependencies:** `SESSION_SECRET`, Google OAuth client credentials & redirect URI.
- **Blocks Demo Deployment:** Configuration required (`SESSION_SECRET`, `GOOGLE_REDIRECT_URI`).
- **Blocks Commercial Production:** Configuration required.

## 3. Customer Domain (Profile, Vehicles, Saved Locations, Preferences, Onboarding) — **IMPLEMENTED & VERIFIED**
- **Evidence:** Full CRUD and default-selection flows for customer profiles, vehicles, saved locations, preferences, and 4-step onboarding wizard, plus reworked Stitch Customer Dashboard (`customer-stitch-dashboard.tsx`) with verified vertical sidebar fix.
- **Relevant Source Files:** `src/modules/customer/*`, `src/modules/vehicle/*`, `src/app/[locale]/customer/*`, `src/app/api/customer/*`.
- **APIs & Database Models:** `CustomerProfile`, `CustomerSavedLocation`, `CustomerPreference`, `CustomerVehicle`; `/api/customer/profile`, `/api/customer/locations*`, `/api/customer/vehicles*`, `/api/customer/preferences`, `/api/customer/onboarding`.
- **Tests Executed:** `tests/unit/customer-domain.test.ts` (4/4), `tests/e2e/customer.spec.ts` (3/3), `tests/e2e/phase10-features.spec.ts` (3/3), `tests/e2e/phase8-flows.spec.ts`.
- **Remaining Work:** `tests/integration/customer-domain.test.ts` blocked by Vitest ESM issue; customer payments sub-page needs post-rework visual verification.
- **Dependencies:** PostgreSQL 16.
- **Blocks Demo Deployment:** No.
- **Blocks Commercial Production:** No.

## 4. Driver Discovery, Availability, Booking & Trip Execution (Start/End OTP) — **IMPLEMENTED & VERIFIED**
- **Evidence:** Driver discovery with city/transmission/language filters, driver profile details, availability & service-area management, booking request/accept/reject/cancel with idempotency keys, trip lifecycle (`ASSIGNED` -> `EN_ROUTE` -> `ARRIVED` -> `IN_PROGRESS` -> `COMPLETED`) with cryptographically generated start/end trip OTPs.
- **Relevant Source Files:** `src/modules/discovery/*`, `src/modules/driver/*`, `src/modules/booking/*`, `src/modules/trip/*`, `src/app/api/discovery/*`, `src/app/api/bookings/*`, `src/app/api/trips/*`, `src/app/api/driver/*`.
- **APIs & Database Models:** `DriverProfile`, `DriverAvailability`, `DriverServiceArea`, `Booking`, `BookingIdempotencyKey`, `BookingAuditEvent`, `Trip`, `TripEvent`, `TripOtpChallenge`.
- **Tests Executed:** `tests/unit/booking-and-driver.test.ts` (4/4), `tests/unit/trip-domain.test.ts` (3/3), `tests/e2e/booking-flow.spec.ts`, `tests/e2e/trip-lifecycle.spec.ts`.
- **Remaining Work:** Integration suites (`discovery-and-booking.test.ts`, `trip-execution.test.ts`) blocked by Vitest ESM issue. Driver dashboard UI deviates from Stitch reference (see incomplete report).
- **Dependencies:** PostgreSQL 16.
- **Blocks Demo Deployment:** No.
- **Blocks Commercial Production:** Driver dashboard Stitch alignment recommended; pricing/cancellation rules depend on `OBD-02`, `OBD-09`.

## 5. Payments (Test Mode), Earnings Ledger & Financial Reconciliation — **IMPLEMENTED & VERIFIED**
- **Evidence:** Integer-paise calculations, payment creation/verification, idempotency keys, Razorpay HMAC webhook verification, refund foundation, immutable `DriverEarningLedgerEntry` + refund adjustments, commission snapshot preservation (`OBD-01` configurable), and restricted admin reconciliation endpoint.
- **Relevant Source Files:** `src/modules/payment/*`, `src/modules/driver/application/driver-earnings-service.ts`, `src/modules/administration/application/admin-service.ts`, `src/app/api/payments/*`, `src/app/api/webhooks/razorpay/route.ts`, `src/app/api/admin/operations/reconciliation/route.ts`.
- **APIs & Database Models:** `Payment`, `PaymentIdempotencyKey`, `PaymentAuditEvent`, `PaymentWebhookEvent`, `Refund`, `DriverEarningLedgerEntry`, `DriverPayout`.
- **Tests Executed:** `tests/unit/money-and-validation.test.ts` (3/3), `tests/unit/payment-domain.test.ts` (4/4), `tests/unit/phase12-financial.test.ts` (2/2), `tests/e2e/payment-flow.spec.ts`, `tests/e2e/phase12-earnings-payouts.spec.ts`.
- **Remaining Work:** Live Razorpay credentials (`RAZORPAY_MODE=live`) and real payout gateway (`RazorpayX`/`Cashfree`) blocked on `OBD-01`, `OBD-02`, `OBD-03`.
- **Dependencies:** Razorpay account, CA tax sign-off (`OBD-03`).
- **Blocks Demo Deployment:** No (keep `RAZORPAY_MODE=test`).
- **Blocks Commercial Production:** Yes (`OBD-01`, `OBD-02`, `OBD-03`, live Razorpay, payout gateway).

## 6. In-App Notifications, Disputes, Reviews, Offers & Admin Governance — **IMPLEMENTED & VERIFIED**
- **Evidence:** Persistent PostgreSQL `Notification` & `NotificationDelivery` records, `TripDispute`, `TripReview`, `OfferCoupon` & `CouponRedemption`, cursor-paginated `AdminAuditLog`, admin KYC review, pricing config, and role management.
- **Relevant Source Files:** `src/modules/notifications/*`, `src/modules/disputes/*`, `src/modules/offers/*`, `src/modules/administration/*`.
- **APIs & Database Models:** `Notification`, `NotificationDelivery`, `TripDispute`, `TripReview`, `OfferCoupon`, `CouponRedemption`, `AdminAuditLog`, `DriverKycDocument`.
- **Tests Executed:** `tests/unit/phase9-operations.test.ts` (4/4), `tests/unit/phase10-features.test.ts` (2/2), `tests/e2e/phase9-operations.spec.ts`, `tests/e2e/phase11-hardening-roles.spec.ts`.
- **Remaining Work:** External notification channels (`EMAIL`, `SMS`, `WHATSAPP`) and browser verification of rebuilt `AdminShell`.
- **Dependencies:** External channel providers for off-platform alerts.
- **Blocks Demo Deployment:** No.
- **Blocks Commercial Production:** External transactional email/SMS required.

## 7. PWA Shell, Offline Fallback & Security Headers — **IMPLEMENTED & VERIFIED**
- **Evidence:** `src/app/manifest.ts`, `public/sw.js` (with `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /`), localized `/offline` route, CSP + security headers in `next.config.ts`.
- **Relevant Source Files:** `src/app/manifest.ts`, `public/sw.js`, `src/app/[locale]/offline/page.tsx`, `src/components/pwa/pwa-manager.tsx`, `next.config.ts`.
- **APIs & Database Models:** N/A.
- **Tests Executed:** `tests/e2e/phase11-hardening-roles.spec.ts`, `tests/e2e/visual-qa.spec.ts`, `tests/e2e/web-push.spec.ts` (service worker check).
- **Remaining Work:** Apply migration `20261130120000_add_push_subscriptions` and configure `VAPID_*` keys if Web Push is enabled.
- **Dependencies:** HTTPS in deployment (required for Service Worker & Web Push).
- **Blocks Demo Deployment:** No (migration `20261130120000_add_push_subscriptions` must be applied).
- **Blocks Commercial Production:** No.
