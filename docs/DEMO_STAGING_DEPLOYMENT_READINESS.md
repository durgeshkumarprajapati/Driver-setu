# DriverSetu — Demo / Staging Deployment Readiness

**Audit Date:** 2026-12-01  
**Target:** Non-Commercial Demo / Staging Evaluation  

---

## 1. Hosting Policy (Vercel Hobby)
- **Vercel Hobby (Free Plan)** is permitted **only for personal, non-commercial evaluation and demonstration**.
- It **must not** be used to operate a commercial marketplace or process real customer/driver transactions.

## 2. Demo/Staging Readiness Checklist

| Component | Current Status | Requirement for Demo/Staging | Blocks Demo? |
|---|---|---|---|
| **Next.js 16 Production Build** | **IMPLEMENTED & VERIFIED** (`next build` 405 routes) | Run `npx prisma generate && npm run build` | No |
| **Database & Migrations** | **CONFIGURATION REQUIRED** (12/13 applied locally; `20261130120000_add_push_subscriptions` pending) | Provision Managed PostgreSQL 16 (Neon/Supabase/RDS with SSL), run `npx prisma migrate deploy` | **Yes** |
| **Vitest Integration Tests** | **BLOCKED** (12/12 integration suites fail on `next/navigation` ESM import) | Fix `vitest.config.ts` resolution and verify 28/28 suites pass | **Yes** |
| **Session & App URLs** | **CONFIGURATION REQUIRED** (`.env` has localhost & dev placeholder) | Generate 32+ char `SESSION_SECRET`; set `NEXT_PUBLIC_APP_URL` to staging HTTPS URL; set `APP_ENVIRONMENT=demo` | **Yes** |
| **Rate Limiting (Redis)** | **CONFIGURATION REQUIRED** (`.env` uses `memory`) | Provision Upstash Redis REST & set `RATE_LIMIT_PROVIDER=redis` (required for multi-instance serverless) | **Yes** |
| **Private Object Storage** | **CONFIGURATION REQUIRED** (`.env` uses `local-private`) | Provision S3 or Cloudflare R2 private bucket & set `STORAGE_PROVIDER=s3-private` (ephemeral FS on Vercel) | **Yes** |
| **Google OAuth 2.0** | **CONFIGURATION REQUIRED** (`GOOGLE_REDIRECT_URI` is localhost) | Register staging callback `https://<domain>/api/auth/google/callback` in Google Cloud Console | **Yes** (for OAuth login) |
| **Payments (Razorpay)** | **IMPLEMENTED & VERIFIED** (Test Mode) | Keep `RAZORPAY_MODE=test` and `PAYMENT_PROVIDER=test` (or Razorpay Test keys + test webhook) | No |
| **Email / SMS / WhatsApp** | **PARTIALLY IMPLEMENTED** (`test` adapters) | Keep `OTP_PROVIDER=test` & `EMAIL_PROVIDER=test` (no fake delivery claims) | No |
| **Web Push (VAPID)** | **IMPLEMENTED BUT NOT FULLY VERIFIED** | Optional for demo; set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` if demonstrating push | No |
| **Demo Seed Data** | **IMPLEMENTED & VERIFIED** (`prisma/seed.ts`) | Run `npx prisma db seed` (creates clearly labeled `(Demo)` drivers & `DEMO` system settings) | No |

## 3. Post-Deployment Demo Verification Plan
1. Verify `GET /api/health` returns `200 OK` with `{ status: "ok", environment: "demo", database: { ok: true } }`.
2. Verify `/en` and `/ur` (`dir="rtl"`) public pages, driver discovery, and fare calculator.
3. Test Customer registration/login, Google OAuth login & account linking, profile/vehicle/location CRUD, and onboarding.
4. Test Driver login, availability schedule, and private KYC upload/download via S3/R2 signed URLs.
5. Test Booking creation -> Driver accept -> Trip start/end OTP -> Test payment & refund -> In-app notifications.
6. Verify Admin login (`scripts/bootstrap-super-admin.ts`), KYC review, pricing config, audit logs, and reconciliation RBAC.
7. Verify `401`/`403` enforcement, CSRF cross-origin rejection, and `Cache-Control: no-store` on sensitive endpoints.
