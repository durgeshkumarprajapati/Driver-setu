# DriverSetu — Phase 12 Provider Integration Status

| Integration | Mode / Adapter | Local Verification | Production Status |
| :--- | :--- | :--- | :--- |
| **PostgreSQL 16 (Prisma 7)** | `@prisma/adapter-pg` + `pg` | Verified across 11 migrations | Requires managed Postgres (`DATABASE_URL`) |
| **Razorpay Checkout & Webhooks** | `RazorpayProvider` / `TestPaymentProvider` | Verified (`test` mode + HMAC webhooks) | Requires `RAZORPAY_MODE=live` & live keys |
| **Upstash Redis Rate Limiter** | `RedisRateLimiter` (`RATE_LIMIT_PROVIDER=redis`) | Verified fail-closed behavior via mocked fetch | Requires `UPSTASH_REDIS_REST_URL` & `TOKEN` |
| **S3 / Cloudflare R2 Storage** | SigV4 `createS3PresignedUrl` (`STORAGE_PROVIDER=s3-private`) | Verified SigV4 URL generation & API RBAC | Requires live S3/R2 bucket & IAM credentials |
| **Notification Channels** | `IN_APP` (PostgreSQL) + channel adapters | `IN_APP` verified; external channels `UNSUPPORTED` | Requires `SMTP_URL`, DLT `SMS_API_KEY`, `WHATSAPP_API_KEY`, `VAPID_*` |
| **Driver Payout Gateway** | `DriverPayout` DB foundation (`unconfigured`) | Schema & read-only history verified | Blocked on `OBD-03` CA advice & RazorpayX/Cashfree approval |
| **Vercel Hosting** | Serverless-compatible Next.js 16 | `next build` (402 static pages) verified | Vercel Hobby is non-commercial; commercial launch requires Vercel Pro |
