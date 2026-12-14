# DriverSetu — Milestone 2A Staging Deployment Runbook (Vercel + Supabase + Upstash)

**Audit Date:** 2026-12-01  
**Mode:** Preparation Only (Do NOT execute external provisioning or deployment without explicit user approval).

---

## 1. Required Provider Dashboard Settings

### A. Supabase (Free Tier — PostgreSQL 16)
1. Create project `driversetu-staging` in nearest India/Asia region (`ap-south-1` Mumbai if available).
2. Copy **two** connection strings (both with `?sslmode=require`):
   - **Runtime (Vercel `DATABASE_URL`):** **Transaction Pooler** (`port 6543`, `?pgbouncer=true&sslmode=require`).
   - **Migrations (Operator CLI only):** **Session Pooler** (`port 5432`, `?sslmode=require`) — `prisma.config.ts` reads `DATABASE_URL`, so pass the Session Pooler URL as `DATABASE_URL` in the migration shell only.
3. Free-tier limitations to expect: 500 MB database storage, project pauses after 7 days of inactivity, shared CPU/connection limits.

### B. Upstash Redis REST (Free Tier)
1. Create Redis database `driversetu-staging-rl` in `ap-south-1` (Mumbai) or nearest region.
2. Copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (REST API tab).
3. Free-tier limitations to expect: 10,000 commands/day, 256 MB storage, max 100 req/s burst.

### C. Vercel (Hobby / Free Tier — Personal, Non-Commercial Demo Only)
1. **Terms Restriction:** Strictly personal/non-commercial evaluation only; commercial marketplace operation is prohibited on Hobby.
2. Create separate project `driversetu-staging`; set Build Command `npx prisma generate && npm run build`.
3. Add all variables from `docs/MILESTONE_2_ENVIRONMENT_VARIABLES.md` (marking secrets as sensitive/server-only).
4. Free-tier limitations to expect: 10s default serverless function timeout (60s max with Fluid Compute), 100 GB bandwidth/month, ephemeral/read-only filesystem (no local file persistence).

### D. Google Cloud Console (OAuth 2.0)
1. Configure OAuth Consent Screen (External, Testing mode or verified demo).
2. Create Web Application OAuth Client with:
   - **Authorized JavaScript Origin:** `https://<your-staging>.vercel.app`
   - **Authorized Redirect URI:** `https://<your-staging>.vercel.app/api/auth/google/callback`
   - *(Note: Account linking also uses `/api/auth/google/callback` with `purpose: 'LINK'`.)*

### E. Razorpay Dashboard (Test Mode Only)
1. Ensure dashboard toggle is strictly **Test Mode** (`rzp_test_*`).
2. Under **Webhooks**, add `https://<your-staging>.vercel.app/api/webhooks/razorpay` with a dedicated staging `RAZORPAY_WEBHOOK_SECRET`.

---

## 2. Commands for Later Provisioning & Verification (After Approval)

### Step 1 — Run Migrations & Demo Seed Against Supabase (Session Pooler `:5432`)
```bash
# Use Supabase Session Pooler (port 5432, ?sslmode=require) in this shell ONLY
export DATABASE_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require"

npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma migrate status
npx prisma db seed

# Bootstrap Staging Super-Admin (never commit credentials)
BOOTSTRAP_ADMIN_NAME="Staging Admin" \
BOOTSTRAP_ADMIN_EMAIL="<staging-admin-email>" \
BOOTSTRAP_ADMIN_MOBILE="<staging-admin-mobile>" \
BOOTSTRAP_ADMIN_PASSWORD="<strong-unique-password>" \
npx tsx scripts/bootstrap-super-admin.ts
```

### Step 2 — Deploy to Vercel (After `vercel login` / `vercel link` & Approval)
```bash
vercel --prod=false   # or deploy to staging preview/project
```

### Step 3 — Safe Upstash Redis & Staging Smoke Verification
```bash
# 1. Health & Supabase connectivity
curl -sS https://<your-staging>.vercel.app/api/health

# 2. Upstash Redis rate-limit & fail-closed verification
# Repeatedly hit OTP request to confirm 429 distributed rate-limiting:
for i in $(seq 1 8); do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST https://<your-staging>.vercel.app/api/auth/otp/request \
    -H "Content-Type: application/json" -d '{"mobileNumber":"+919900000001"}'
done

# 3. Security headers check (CSP, HSTS, X-Frame-Options)
curl -sI https://<your-staging>.vercel.app/en | grep -iE "content-security-policy|strict-transport-security|x-frame-options"
```

### Step 4 — Deferred Storage Notice
- `STORAGE_PROVIDER` is intentionally left unconfigured (not `s3-private`).
- `/api/driver/kyc/upload-url` and `/api/admin/kyc/[documentId]/url` binary file persistence checks remain **BLOCKED** until S3/R2 is provisioned.
