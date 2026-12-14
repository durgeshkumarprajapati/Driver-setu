# DriverSetu — Environment Configuration Checklist

**Audit Date:** 2026-12-01  
**Source of Truth:** `src/shared/env/index.ts`, `.env.example`, and safe inspection of local `.env` (no secret values printed).

---

## 1. Current Local `.env` Audit (Safe Status Only)

| Variable | Local `.env` Status | Demo/Staging Requirement | Commercial Production Requirement |
|---|---|---|---|
| `NODE_ENV` | Present (`development` / `production` on build) | `production` | `production` |
| `APP_ENVIRONMENT` | Configured for demo (`demo`) | `demo` | `production` |
| `NEXT_PUBLIC_APP_NAME` | Present (`DriverSetu`) | `DriverSetu` | `DriverSetu` |
| `NEXT_PUBLIC_APP_URL` | Wrong env (`localhost:3000`) | `https://<staging-domain>` | `https://<prod-domain>` |
| `DATABASE_URL` | Wrong env (`localhost:5434`) | Managed Postgres SSL URI | Managed Postgres SSL URI (PITR) |
| `SESSION_SECRET` | Placeholder (dev value) | `openssl rand -base64 32` (32+ chars) | Independent `openssl rand -base64 32` |
| `SESSION_TTL_DAYS` | Default (`7`) | `7` (1–30) | `7` (1–30) |
| `LOG_LEVEL` | Present (`info`) | `info` | `info` or `warn` |
| `OTP_PROVIDER` | Default (`test`) | `test` | `sms` (requires DLT SMS adapter) |
| `OTP_TTL_SECONDS` | Default (`300`) | `300` | `300` |
| `EMAIL_PROVIDER` | Default (`test`) | `test` | `smtp` (requires SMTP adapter) |
| `RATE_LIMIT_PROVIDER` | Wrong env (`memory`) | `redis` (recommended/serverless) | `redis` (enforced by `getEnv()`) |
| `UPSTASH_REDIS_REST_URL` | Missing | Upstash REST URL | Upstash REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | Missing | Upstash REST Token | Upstash REST Token |
| `STORAGE_PROVIDER` | Wrong env (`local-private`) | `s3-private` (for serverless) | `s3-private` |
| `STORAGE_BUCKET` | Placeholder/dev name | Private S3/R2 bucket | Private S3/R2 bucket |
| `STORAGE_REGION` | Present (`ap-south-1`) | `ap-south-1` (or `auto` for R2) | `ap-south-1` (or `auto` for R2) |
| `STORAGE_ENDPOINT` | Missing | R2/S3 endpoint URL | R2/S3 endpoint URL |
| `STORAGE_ACCESS_KEY_ID` | Missing | IAM/R2 Access Key | IAM/R2 Access Key |
| `STORAGE_SECRET_ACCESS_KEY` | Missing | IAM/R2 Secret Key | IAM/R2 Secret Key |
| `PAYMENT_PROVIDER` | Default (`test`) | `test` (or `razorpay` test mode) | `razorpay` |
| `RAZORPAY_MODE` | Test (`test`) | `test` | `live` |
| `RAZORPAY_KEY_ID` | Test/Present | Test key (if testing checkout) | Live Razorpay Key ID |
| `RAZORPAY_KEY_SECRET` | Present | Test secret | Live Razorpay Key Secret |
| `RAZORPAY_WEBHOOK_SECRET` | Present | Staging webhook secret | Live webhook secret |
| `GOOGLE_OAUTH_PROVIDER` | Default (`google`) | `google` | `google` |
| `GOOGLE_CLIENT_ID` | Present | Staging/Prod OAuth Client ID | Prod OAuth Client ID |
| `GOOGLE_CLIENT_SECRET` | Present | Staging/Prod OAuth Secret | Prod OAuth Secret |
| `GOOGLE_REDIRECT_URI` | Wrong env (`localhost:3000`) | `https://<staging>/api/auth/google/callback` | `https://<prod>/api/auth/google/callback` |
| `VAPID_PUBLIC_KEY` | Missing | Optional (for Web Push demo) | Required if Web Push enabled |
| `VAPID_PRIVATE_KEY` | Missing | Optional (for Web Push demo) | Required if Web Push enabled |
| `VAPID_SUBJECT` | Missing | Optional (`mailto:...`) | Required if Web Push enabled |
| `SMTP_URL` / `SMS_API_KEY` / `WHATSAPP_API_KEY` | Missing (checked in `channel-adapter.ts`, not in `envSchema`) | Not needed for demo | Required + add to `envSchema` |

## 2. Fail-Closed Guarantees Verified in `src/shared/env/index.ts`
- `NODE_ENV === 'production'` requires `SESSION_SECRET` (min 32 chars).
- `NODE_ENV === 'production' && APP_ENVIRONMENT === 'production'` rejects `RATE_LIMIT_PROVIDER=memory`.
- `RATE_LIMIT_PROVIDER === 'redis'` requires `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
- `STORAGE_PROVIDER === 's3-private'` requires `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`.
