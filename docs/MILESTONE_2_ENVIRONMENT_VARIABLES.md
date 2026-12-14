# DriverSetu — Milestone 2A Staging Environment Variables (Vercel + Supabase + Upstash)

**Audit Date:** 2026-12-01  
**Stack:** Vercel Hobby (Preview/Production demo) + Supabase Free Tier + Upstash Redis REST Free Tier (Object Storage Deferred)

---

## 1. Vercel Environment Variables Mapping

| Variable | Value / Format for Staging | Scope in Vercel | Required | Notes & Validation |
|---|---|---|---|---|
| `NODE_ENV` | `production` | Server (Preview & Prod) | Yes | Enables `Secure` cookies, HSTS, strict CSP |
| `APP_ENVIRONMENT` | `demo` | Server | Yes | Separates non-commercial demo from `production` |
| `NEXT_PUBLIC_APP_NAME` | `DriverSetu` | Public (Client + Server) | Yes | Brand display |
| `NEXT_PUBLIC_APP_URL` | `https://<your-staging>.vercel.app` | Public (Client + Server) | Yes | Canonical HTTPS origin & CSRF checks |
| `DATABASE_URL` | `postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require` | **Server-only Secret** | Yes | **Supabase Transaction Pooler** for Vercel serverless runtime; override with Session Pooler (`:5432`) only when running `prisma migrate deploy` |
| `SESSION_SECRET` | `<32+ char random base64>` (`openssl rand -base64 32`) | **Server-only Secret** | Yes | Independent staging secret; never reuse local/prod |
| `SESSION_TTL_DAYS` | `7` | Server | Optional | Integer `1..30` |
| `LOG_LEVEL` | `info` | Server | Optional | `debug \| info \| warn \| error` |
| `OTP_PROVIDER` | `test` | Server | Yes | Keep `test` (no SMS gateway in free demo) |
| `OTP_TTL_SECONDS` | `300` | Server | Optional | Integer `60..900` |
| `EMAIL_PROVIDER` | `test` | Server | Yes | Keep `test` (no SMTP in free demo) |
| `RATE_LIMIT_PROVIDER` | `redis` | Server | Yes | Uses `RedisRateLimiter` in `rate-limiter.ts` |
| `UPSTASH_REDIS_REST_URL` | `https://<db>.upstash.io` | **Server-only Secret** | Yes | Exact env var read by `getEnv()` (not `REDIS_URL`) |
| `UPSTASH_REDIS_REST_TOKEN` | `<upstash-rest-token>` | **Server-only Secret** | Yes | Exact env var read by `getEnv()` |
| `STORAGE_PROVIDER` | *(Unconfigured / `local-private` default — DEFERRED)* | Server | Deferred | **Do not set `s3-private`** until S3/R2 is provisioned; KYC binary upload/download remains blocked |
| `PAYMENT_PROVIDER` | `test` *(or `razorpay` with test keys)* | Server | Yes | Keep in test mode only |
| `RAZORPAY_MODE` | `test` | Server | Yes | Never `live` in Milestone 2A |
| `RAZORPAY_KEY_ID` | `rzp_test_...` *(if testing Razorpay checkout)* | Server | Optional | Test-mode only |
| `RAZORPAY_KEY_SECRET` | `<test-secret>` | **Server-only Secret** | Optional | Test-mode only |
| `RAZORPAY_WEBHOOK_SECRET` | `<staging-webhook-secret>` | **Server-only Secret** | Optional | Used by `POST /api/webhooks/razorpay` |
| `GOOGLE_OAUTH_PROVIDER` | `google` | Server | Yes | Google OAuth 2.0 PKCE |
| `GOOGLE_CLIENT_ID` | `<staging-client-id>` | **Server-only Secret** | Yes (OAuth) | Separate staging OAuth client recommended |
| `GOOGLE_CLIENT_SECRET` | `<staging-client-secret>` | **Server-only Secret** | Yes (OAuth) | Server-only |
| `GOOGLE_REDIRECT_URI` | `https://<your-staging>.vercel.app/api/auth/google/callback` | Server | Yes (OAuth) | Must match Google Cloud Console exactly |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | *(Optional)* | Server | Optional | Only if demonstrating Web Push |
