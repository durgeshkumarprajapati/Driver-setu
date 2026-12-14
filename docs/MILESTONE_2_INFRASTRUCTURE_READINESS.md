# DriverSetu — Milestone 2A Infrastructure Readiness Matrix

**Audit Date:** 2026-12-01  
**Selected Stack:** Vercel Hobby (Free, personal/non-commercial demo only) + Supabase Free Tier (PostgreSQL 16) + Upstash Redis REST Free Tier + Object Storage **DEFERRED**  
**Status Legend:** `Repository ready` | `Account available` | `Configuration prepared` | `External resource provisioned` | `Deployed` | `End-to-end verified` | `Blocked`

---

| Component | Repository Ready | Account Available | Configuration Prepared | External Resource Provisioned | Deployed | End-to-End Verified | Blocked / Remaining |
|---|---|---|---|---|---|---|---|
| **Supabase PostgreSQL 16 (Free Tier)** | Yes (`@prisma/adapter-pg` + `pg` Pool `max: 10`; 13 migrations validated; no `node:fs` or destructive SQL) | Pending user | Yes (Transaction Pooler `:6543?pgbouncer=true&sslmode=require` for Vercel runtime; Session Pooler `:5432?sslmode=require` for `prisma migrate deploy`) | No | No | Local Postgres only | **Blocked** (awaiting Supabase project creation & `DATABASE_URL`) |
| **Upstash Redis REST (Free Tier)** | Yes (`RedisRateLimiter` in `rate-limiter.ts` using `UPSTASH_REDIS_REST_URL` & `TOKEN`; fails closed with `503`; note: no `AbortSignal.timeout` on `fetchImpl`) | Pending user | Yes (`RATE_LIMIT_PROVIDER=redis`, `ds:rl:*` counters, zero PII/OTP secrets) | No | No | Mocked unit test only | **Blocked** (awaiting Upstash DB & REST credentials) |
| **Vercel Hobby Hosting (Free Tier)** | Yes (Next.js 16 serverless; zero `node:fs` writes; zero `setInterval` workers; CSP + HSTS + `X-Frame-Options: DENY`) | Pending user | Yes (`NODE_ENV=production`, `APP_ENVIRONMENT=demo`, `npx prisma generate && npm run build`) | No | No | Local `next start` only | **Blocked** (awaiting Vercel project creation & deployment approval) |
| **Object Storage (S3 / R2)** | Yes (`createS3PresignedUrl` SigV4 implemented in `src/shared/storage/index.ts`; note: `local-private` has no `/api/storage/local-private` route on Vercel) | **Deferred** | **Deferred** (do NOT set `s3-private` or expose public storage) | **Deferred** | No | No | **Blocked / Deferred**: KYC binary `PUT` upload & private `GET` preview blocked until S3/R2 is provisioned |
| **Google OAuth 2.0** | Yes (PKCE, state, nonce, `OAUTH_BINDING_COOKIE_NAME`, safe conflict handling; callback `/api/auth/google/callback`) | Pending user | Yes (Authorized Origin `https://<vercel-app>.vercel.app`, Redirect URI `https://<vercel-app>.vercel.app/api/auth/google/callback`) | No | No | Local OAuth tests only | **Blocked** (awaiting Vercel staging domain & Google Cloud Console registration) |
| **Razorpay (Test Mode)** | Yes (`TestPaymentProvider` / `RazorpayProvider`, HMAC-SHA256 webhook `/api/webhooks/razorpay`, idempotency, test refunds; live keys unsupported in this milestone) | Pending user | Yes (`RAZORPAY_MODE=test`, `PAYMENT_PROVIDER=test` or `razorpay` test keys + staging webhook URL) | No | No | Local test mode only | **Blocked** (awaiting staging domain for webhook registration) |
| **Web Push (VAPID)** | Yes (`web-push`, `PushSubscription` migration, `/api/push/*`) | Optional | Yes (optional `VAPID_*` keys) | No | No | Local Playwright tests | Optional for demo |
