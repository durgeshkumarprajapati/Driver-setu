# DriverSetu — Milestone 2A Implementation & Readiness Report

**Milestone:** Milestone 2A — Staging Account Readiness and Configuration Preparation  
**Date:** 2026-12-01  
**Selected Stack:** Vercel Hobby (Free) + Supabase (Free) + Upstash Redis REST (Free) + Object Storage **Deferred**  
**Overall Status:** **PREPARATION COMPLETE / EXTERNAL PROVISIONING BLOCKED (Awaiting User Approval)**

---

## 1. Repository & Serverless Compatibility Audit Findings
1. **Supabase + Prisma 7 (`prisma.config.ts`, `src/shared/database/prisma.ts`):**
   - `prisma.config.ts` uses `DATABASE_URL` directly (no `DIRECT_URL` field).
   - Runtime uses `pg.Pool` (`max: 10`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 5_000`) + `@prisma/adapter-pg`.
   - For Supabase Free Tier + Vercel Serverless, runtime `DATABASE_URL` must use **Transaction Pooler (`:6543?pgbouncer=true&sslmode=require`)**, while `npx prisma migrate deploy` must use **Session Pooler (`:5432?sslmode=require`)**.
   - Zero destructive migration SQL across all 13 migrations.
2. **Upstash Redis REST (`src/modules/identity/infrastructure/rate-limit/rate-limiter.ts`):**
   - Uses `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` via HTTPS `fetch` (`${restUrl}/pipeline`).
   - Fails closed with HTTP `503` on network failure, non-2xx status, or malformed JSON; never falls back to `InMemoryRateLimiter`.
   - Stores only `ds:rl:*` counters (no PII or OTP secrets). Note: `fetchImpl` does not currently specify `AbortSignal.timeout`, relying on platform defaults.
3. **Vercel Serverless Compatibility:**
   - Zero `node:fs` writes and zero `setInterval` background workers anywhere in `src/`.
   - `next.config.ts` enforces CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, and production HSTS.
   - `InMemoryRateLimiter` is bypassed when `RATE_LIMIT_PROVIDER=redis`.
4. **Object Storage (Deferred):**
   - `src/shared/storage/index.ts` implements AWS SigV4 presigned URLs for `s3-private`, whereas `local-private` generates `/api/storage/local-private?...` URLs that do not have a backing persistent route on Vercel serverless.
   - Because Object Storage is **deferred**, `STORAGE_PROVIDER=s3-private` is not configured and **KYC binary upload (`PUT`) & private document preview (`GET`) remain BLOCKED** on staging.
5. **Google OAuth & Razorpay Test Mode:**
   - Exact OAuth callback path: `/api/auth/google/callback` (handles both `SIGN_IN` and `LINK` with PKCE, state, nonce, and `OAUTH_BINDING_COOKIE_NAME`).
   - Exact Razorpay webhook path: `/api/webhooks/razorpay` (raw body HMAC-SHA256 verification + `PaymentWebhookEvent` idempotency). Live keys remain unsupported in this milestone (`RAZORPAY_MODE=test`).

## 2. Updated Deliverables
- [MILESTONE_2_INFRASTRUCTURE_READINESS.md](file:///home/ppsd-021/driver-setu/docs/MILESTONE_2_INFRASTRUCTURE_READINESS.md)
- [MILESTONE_2_ENVIRONMENT_VARIABLES.md](file:///home/ppsd-021/driver-setu/docs/MILESTONE_2_ENVIRONMENT_VARIABLES.md)
- [MILESTONE_2_STAGING_DEPLOYMENT_RUNBOOK.md](file:///home/ppsd-021/driver-setu/docs/MILESTONE_2_STAGING_DEPLOYMENT_RUNBOOK.md)
- [MILESTONE_2_IMPLEMENTATION_REPORT.md](file:///home/ppsd-021/driver-setu/docs/MILESTONE_2_IMPLEMENTATION_REPORT.md)

## 3. Local Regression Verification
- `npm run typecheck`: **PASS**
- `npm run lint`: **PASS**
- `npx prisma validate`: **PASS**
- `npm test`: **PASS** (28/28 files, 105/105 tests)
- `npm run build`: **PASS** (`405` routes)

## 4. Explicit Approval Requests for External Actions
No external resources were created or modified. Execution of Milestone 2B requires explicit approval for:
1. Creating a free-tier **Supabase** project (`driversetu-staging`) and running `npx prisma migrate deploy` + `npx prisma db seed`.
2. Creating a free-tier **Upstash Redis REST** database (`driversetu-staging-rl`).
3. Creating a **Vercel Hobby** staging project (non-commercial demo only) and deploying the build.
4. Registering the staging domain/callback URI in **Google Cloud Console** and test-mode webhook URL in **Razorpay Test Dashboard**.
