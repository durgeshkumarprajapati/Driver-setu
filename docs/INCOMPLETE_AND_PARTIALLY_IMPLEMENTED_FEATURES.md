# DriverSetu — Incomplete, Unverified & Partially Implemented Features

**Audit Date:** 2026-12-01  

---

## 1. Vitest Integration Test Suite (12 Suites) — **BLOCKED**
- **Evidence:** Running `npm test` (`vitest run`) passed 16/16 unit suites (72 tests), but all 12 `tests/integration/*.test.ts` suites failed to load with:
  `Error: Cannot find module '.../node_modules/next/navigation' imported from .../node_modules/next-intl/dist/esm/development/navigation/react-client/createNavigation.js`
- **Relevant Source Files:** `vitest.config.ts`, `src/i18n/navigation.ts`, `tests/integration/*.test.ts`.
- **APIs & Database Models:** Covers identity, customer, booking, trip, payment, OAuth, KYC, operations, offers, admin, push, and Phase 12 ledger integration tests.
- **Tests Executed:** `npm test` (2026-12-01): 16 passed, 12 failed to load.
- **Remaining Work:** Configure Vitest (`vitest.config.ts`) to resolve/alias `next/navigation` (or `server.deps.inline` / `next-intl` compatibility) without mocking application logic, then re-run all 28 suites against PostgreSQL 16.
- **Dependencies:** Local/CI PostgreSQL 16.
- **Blocks Demo Deployment:** **Yes** (automated integration regression suite must pass before promotion).
- **Blocks Commercial Production:** **Yes**.

## 2. Web Push Notifications (`web-push`) — **IMPLEMENTED BUT NOT FULLY VERIFIED**
- **Evidence:** Code and tests were added on 2026-11-30 (`push-service.ts`, `push-subscription-repository.ts`, `web-push-sender.ts`, `push-delivery.ts`, `/api/push/config`, `/api/push/subscriptions`, `/api/push/test`, `push-notification-toggle.tsx`). However, `npx prisma migrate status` shows `20261130120000_add_push_subscriptions` is **not yet applied** to the local database, and `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` are not configured in `.env`.
- **Relevant Source Files:** `src/modules/notifications/application/push-service.ts`, `src/app/api/push/*`, `prisma/migrations/20261130120000_add_push_subscriptions/migration.sql`.
- **APIs & Database Models:** `PushSubscription`; `GET /api/push/config`, `GET/POST/DELETE /api/push/subscriptions`, `POST /api/push/test`.
- **Tests Executed:** `tests/e2e/web-push.spec.ts` (3/3 passed after fresh `next build`, testing config/auth/UI toggle); live push delivery with real VAPID keys not executed.
- **Remaining Work:** Run `npx prisma migrate deploy`, configure VAPID keys for staging/prod, and test `POST /api/push/subscriptions` + `POST /api/push/test` end-to-end.
- **Dependencies:** Applied migration `20261130120000_add_push_subscriptions`, HTTPS, VAPID keys.
- **Blocks Demo Deployment:** Migration must be applied; VAPID keys optional for demo.
- **Blocks Commercial Production:** Optional/recommended (requires VAPID keys if enabled).

## 3. 11-Locale Translations — **PARTIALLY IMPLEMENTED**
- **Evidence:** Direct inspection of `messages/*.json` (`812` keys per locale; `0` missing keys):
  - `bn`, `gu`, `kn`, `ml`, `mr`, `or`, `ta`, `te`: **778 / 812 keys (95%) identical to `en.json`**.
  - `hi`, `ur`: **225 / 812 keys (27%) identical to `en.json`** (~73% translated, not native-reviewed).
- **Relevant Source Files:** `messages/{en,hi,bn,mr,te,ta,gu,ur,kn,or,ml}.json`.
- **APIs & Database Models:** N/A (`next-intl`).
- **Tests Executed:** `tests/unit/i18n-key-usage.test.ts`, Python key-parity & English-fallback audit (2026-12-01).
- **Remaining Work:** Complete genuine translations for all 10 non-English locales and schedule native-speaker review (clearly marking machine-assisted translations as unreviewed until signed off).
- **Dependencies:** Approved UI copy.
- **Blocks Demo Deployment:** No (for English/Hindi/Urdu demo; full 11-locale demo requires completing the remaining 8 locales).
- **Blocks Commercial Production:** **Yes** (for multi-locale Indian launch).

## 4. Transactional Email (`EMAIL_PROVIDER=smtp`) — **PARTIALLY IMPLEMENTED**
- **Evidence:** `src/modules/notifications/infrastructure/channel-adapter.ts` returns `UNSUPPORTED` (`email-adapter-pending`) even when `SMTP_URL` is set; `EMAIL_PROVIDER=test` is active for dev/tests.
- **Relevant Source Files:** `src/modules/notifications/infrastructure/channel-adapter.ts`, `src/modules/identity/application/auth-service.ts`.
- **APIs & Database Models:** `NotificationDelivery`, `EmailVerificationToken`, `PasswordResetToken`.
- **Tests Executed:** Unit/E2E with `TestEmailProvider`.
- **Remaining Work:** Implement real SMTP or transactional email HTTP adapter (e.g. Resend/SES/SMTP) with fail-closed env validation.
- **Dependencies:** SMTP / email provider credentials.
- **Blocks Demo Deployment:** No (`EMAIL_PROVIDER=test` acceptable for demo).
- **Blocks Commercial Production:** **Yes** (needed for password resets, verification, receipts).

## 5. SMS & WhatsApp Notification Channels — **PARTIALLY IMPLEMENTED**
- **Evidence:** `channel-adapter.ts` checks `SMS_API_KEY` and `WHATSAPP_API_KEY` and returns `UNSUPPORTED` when missing; even when present, no real vendor HTTP call is implemented (falls through to generic `UNSUPPORTED`). `OTP_PROVIDER=test` is used in dev.
- **Relevant Source Files:** `src/modules/notifications/infrastructure/channel-adapter.ts`, `src/modules/identity/application/auth-service.ts`.
- **APIs & Database Models:** `OtpChallenge`, `NotificationDelivery`.
- **Tests Executed:** `TestOtpProvider` in unit/E2E.
- **Remaining Work:** Integrate Indian DLT-compliant SMS provider + WhatsApp Business API vendor.
- **Dependencies:** DLT registration, Entity ID, Template IDs, vendor API keys.
- **Blocks Demo Deployment:** No (`OTP_PROVIDER=test` for demo).
- **Blocks Commercial Production:** **Yes** (for mobile OTP login & trip alerts).

## 6. Distributed Rate Limiting (Upstash Redis) — **IMPLEMENTED BUT NOT FULLY VERIFIED**
- **Evidence:** `RedisRateLimiter` is implemented and `getEnv()` enforces that `RATE_LIMIT_PROVIDER=memory` throws in `NODE_ENV=production` + `APP_ENVIRONMENT=production`. However, `.env` currently uses `RATE_LIMIT_PROVIDER=memory`, and live Upstash Redis has not been tested against a real Redis instance.
- **Relevant Source Files:** `src/shared/env/index.ts`, `src/modules/identity/infrastructure/http.ts`.
- **APIs & Database Models:** Auth, OTP, booking, and sensitive mutation endpoints.
- **Tests Executed:** Mocked fetch unit tests (`tests/unit/phase11-security-infra.test.ts`).
- **Remaining Work:** Provision Upstash Redis REST credentials and verify against live staging deployment.
- **Dependencies:** Upstash Redis REST URL & Token.
- **Blocks Demo Deployment:** Recommended for multi-instance serverless; required if testing distributed rate limits.
- **Blocks Commercial Production:** **Yes** (enforced by `getEnv()`).

## 7. Private Object Storage (S3 / Cloudflare R2) — **IMPLEMENTED BUT NOT FULLY VERIFIED**
- **Evidence:** AWS SigV4 presigned PUT/GET URL generation (`createS3PresignedUrl`) and MIME/size validation (`5 MB`, `jpeg/png/webp/pdf`) are implemented in `src/shared/storage/index.ts`, but `.env` uses `STORAGE_PROVIDER=local-private` and live S3/R2 bucket upload/download has not been tested.
- **Relevant Source Files:** `src/shared/storage/index.ts`, `src/app/api/driver/kyc/upload-url/route.ts`, `src/app/api/admin/kyc/[documentId]/url/route.ts`.
- **APIs & Database Models:** `DriverKycDocument`.
- **Tests Executed:** Unit & E2E mocked/local-private URL tests (`tests/e2e/phase8-flows.spec.ts`).
- **Remaining Work:** Provision private S3 or Cloudflare R2 bucket, set `STORAGE_PROVIDER=s3-private`, configure CORS for browser PUT, and verify private GET/PUT end-to-end.
- **Dependencies:** S3/R2 bucket & IAM keys.
- **Blocks Demo Deployment:** **Yes** on Vercel serverless (local filesystem is ephemeral; private docs won't persist across serverless invocations).
- **Blocks Commercial Production:** **Yes**.

## 8. Driver & Admin UI Stitch Fidelity & Browser Verification — **PARTIALLY IMPLEMENTED / NOT FULLY VERIFIED**
- **Evidence:** Per `docs/COMPLETE_STITCH_DESIGN_FIDELITY_AUDIT.md`:
  - Driver Dashboard (`/driver`) deviates significantly from Stitch p.9 (missing Online pill header, earnings tiles, booking-request card with timer, bottom tab bar).
  - Rebuilt `AdminShell` (all 7 admin pages) and reworked `CustomerPaymentsPanel` have not been fully browser-verified in responsive sweep after their Nov 27/30 edits.
  - `responsive-sweep.spec.ts` last ran on `2026-11-27` (0 hard defects, 942 touch-target warnings across 4 roles) and has not been re-run since the Nov 30 Customer Dashboard & Web Push updates.
- **Relevant Source Files:** `src/app/[locale]/driver/page.tsx`, `src/modules/administration/presentation/admin-shell.tsx`, `src/modules/payment/presentation/customer-payments-panel.tsx`.
- **Tests Executed:** Partial E2E coverage; `SWEEP=1` not re-run on Nov 30/Dec 1.
- **Remaining Work:** Re-run `SWEEP=1` responsive sweep after fixes; align Driver Dashboard to Stitch p.9 if approved.
- **Dependencies:** Design approval for Driver Dashboard rebuild.
- **Blocks Demo Deployment:** Re-run responsive sweep recommended; Driver UI deviation does not block functional demo.
- **Blocks Commercial Production:** Yes (full visual & responsive sign-off required).

## 9. Unbuilt Stitch Screens (Support Center, Rewards, Live Fleet, Driver Registration Wizard) — **NOT IMPLEMENTED**
- **Evidence:**
  - `customer_portal_help_support_center` (Phase 13): Proposed in `docs/PHASE_13_PROPOSAL.md`, awaiting explicit approval.
  - `customer_portal_referral_loyalty_rewards`: Deferred (requires business rules for points/tiers/credits).
  - `admin_portal_live_fleet_trip_monitor`: Blocked by `OBD-08` (requires driver GPS consent & privacy policy).
- **Blocks Demo Deployment:** No.
- **Blocks Commercial Production:** Support Center (async ticket queue without fake 24×7 claims) strongly recommended; Live Fleet & Rewards depend on business approval.
